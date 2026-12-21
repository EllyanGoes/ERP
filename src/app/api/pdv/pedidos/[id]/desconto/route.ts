export const dynamic = "force-dynamic";
// Desconto do Caixa num pedido ainda não recebido: no pedido inteiro ou, com
// itemId, só naquele produto. Define o valor (0 tira), então repetir a chamada
// não acumula, e mexer num não apaga o outro. Só em ORCAMENTO: depois de
// confirmado já há conta a receber e contabilidade pelo valor antigo.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { recalcPedidoValorTotal } from "@/lib/pedido-totais";
import { decimalToNumber as n, formatBRL } from "@/lib/utils";
import { descontarItem, descontoMaximo, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2 } from "@/lib/pdv/calculo";
import { empresaDaSessao, erro, limiteDesconto } from "@/lib/pdv/servidor";

const schema = z.object({ desconto: z.number().min(0).max(99_999_999), itemId: z.string().min(1).optional() });

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao("comercial", "pdv.caixa.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("Informe um desconto válido.", 400);
  const desconto = round2(parsed.data.desconto);
  const permitidas = auth.session.empresaIds ?? [empresaDaSessao(auth.session)];

  return db.$transaction(async (tx) => {
    // Trava a linha: o recebimento (mesmo pedido, outra aba) espera ou já passou.
    await tx.$queryRaw`SELECT id FROM "PedidoVenda" WHERE id = ${params.id} FOR UPDATE`;
    const pedido = await tx.pedidoVenda.findUnique({
      where: { id: params.id },
      include: { itens: { orderBy: { id: "asc" } }, pagamentos: { orderBy: { ordem: "asc" } } },
    });
    if (!pedido || !permitidas.includes(pedido.empresaId)) return erro("Pedido não encontrado.", 404);
    if (pedido.status !== "ORCAMENTO") return erro("Este pedido já foi confirmado e não aceita mais desconto.", 409);

    if (pedido.pdvRecebimento) return erro("O balcão já recebeu o pagamento deste pedido. O valor não pode mudar.", 409);

    const { itemId } = parsed.data; // linha do pedido (PedidoVendaItem.id)
    if (itemId && !pedido.itens.some((i) => i.id === itemId)) return erro("Este produto não está mais no pedido.", 404);
    const cheias = pedido.itens.map((i) => ({
      valorDesconto: round2(n(i.valorDesconto) - n(i.descontoPdv) - n(i.descontoPdvItem)),
      valorTotal: round2(n(i.valorTotal) + n(i.descontoPdv) + n(i.descontoPdvItem)),
    }));
    const subtotal = round2(cheias.reduce((s, l) => s + l.valorTotal, 0));
    const noPedidoAntes = round2(pedido.itens.reduce((s, i) => s + n(i.descontoPdv), 0));
    const noPedido = itemId ? noPedidoAntes : desconto;
    const porItem = pedido.itens.map((i, k) => ({ valorTotal: cheias[k].valorTotal, desconto: i.id === itemId ? desconto : n(i.descontoPdvItem) }));
    const soma = round2(noPedido + porItem.reduce((s, x) => s + x.desconto, 0));
    if (porItem.some((x) => x.desconto > 0 && x.desconto >= x.valorTotal)) return erro("O desconto não pode cobrir o produto inteiro.", 422);
    if (soma > 0 && soma >= subtotal) return erro("O desconto não pode cobrir o pedido inteiro.", 422);

    const config = await tx.pdvConfig.findUnique({ where: { empresaId: pedido.empresaId }, select: { descontoMaxPct: true } });
    const limite = await limiteDesconto(auth.session, config);
    const antes = itemId ? n(pedido.itens.find((i) => i.id === itemId)!.descontoPdvItem) : noPedidoAntes;
    const fora = foraDoLimite(porItem, noPedido, limite);
    // Reduzir um desconto já dado é sempre permitido.
    if (fora !== null && desconto > antes) {
      const doItem = itemId && fora !== "pedido" && pedido.itens[fora].id === itemId;
      const maximo = descontoMaximo(doItem ? porItem[fora].valorTotal : subtotal, limite);
      return erro(`O limite de desconto é ${String(limite).replace(".", ",")}% (${formatBRL(maximo)} ${doItem ? "neste produto" : "neste pedido, somando todos os descontos"}). Acima disso, só com a permissão do gerente.`, 403);
    }

    const linhas = ratearDesconto(cheias.map((l, i) => descontarItem(l, porItem[i].desconto)), noPedido);
    for (let i = 0; i < linhas.length; i++) {
      await tx.pedidoVendaItem.update({
        where: { id: pedido.itens[i].id },
        data: { ...linhas[i], descontoPdvItem: porItem[i].desconto, desconto: linhas[i].valorDesconto },
      });
    }
    await recalcPedidoValorTotal(tx, pedido.id);
    const novo = n((await tx.pedidoVenda.update({
      where: { id: pedido.id }, data: { atualizadoPor: auth.session.nome }, select: { valorTotal: true },
    })).valorTotal);

    // Formas previstas acompanham o novo total; divisão em várias formas é
    // refeita pelo caixa.
    const credito = Math.min(novo, round2(pedido.pagamentos.filter((p) => p.forma === FORMA_CREDITO).reduce((s, p) => s + n(p.valor), 0)));
    const outras = pedido.pagamentos.filter((p) => p.forma !== FORMA_CREDITO);
    const resto = round2(novo - credito);
    if (pedido.pagamentos.length > 0) {
      await tx.pedidoVendaPagamento.deleteMany({ where: { pedidoVendaId: pedido.id } });
      await tx.pedidoVendaPagamento.createMany({
        data: [
          ...(credito > 0 ? [{ forma: FORMA_CREDITO, valor: credito }] : []),
          ...(resto > 0 && outras.length === 1 ? [{ forma: outras[0].forma, valor: resto }] : []),
        ].map((p, ordem) => ({ ...p, ordem, pedidoVendaId: pedido.id })),
      });
    }
    return NextResponse.json({ data: { valorTotal: novo, desconto } });
  });
}
