export const dynamic = "force-dynamic";
// Últimos 31 dias da loja, para Pedidos, Clientes e Resumo abrirem sem internet.
// Cada um recebe só o que já pode ver no ERP.
import { statusPedidoPdv } from "@/lib/pdv/status";
import { NextRequest, NextResponse } from "next/server";
import { temPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { diaSP, FORMA_CREDITO, round2 } from "@/lib/pdv/calculo";
import { requireUmaDe, terminalDaSessao, USA_O_APARELHO } from "@/lib/pdv/servidor";
import type { PdvHistorico } from "@/lib/pdv/tipos";

const DIAS = 31, MAXIMO = 3000;

export async function GET(req: NextRequest) {
  const auth = await requireUmaDe(USA_O_APARELHO);
  if (!auth.ok) return auth.response;
  const t = await terminalDaSessao(auth.session, new URL(req.url).searchParams.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  const pode = async (chave: string) => auth.session.perfil === "ADMIN" || temPermissao(auth.session.sub, chave);
  const [veCaixa, veConfig, veClientes] = await Promise.all([pode("pdv.caixa.ver"), pode("pdv.configuracao.ver"), pode("pdv.clientes.ver")]);
  const todos = veCaixa || veConfig || veClientes;
  const desde = diaSP(new Date(Date.now() - DIAS * 86_400_000));
  const hoje = new Date(`${diaSP(new Date())}T00:00:00.000Z`);
  const abertas = { empresaId, status: { in: ["ABERTA", "PARCIAL", "VENCIDA"] as ("ABERTA" | "PARCIAL" | "VENCIDA")[] } };

  const [pedidos, compras, aberto, vencido] = await Promise.all([
    db.pedidoVenda.findMany({
      where: { empresaId, dataEmissao: { gte: new Date(`${desde}T00:00:00.000Z`) }, ...(todos ? {} : { pdvChave: { not: null }, criadoPor: auth.session.nome }) },
      orderBy: [{ dataEmissao: "desc" }, { createdAt: "desc" }], take: MAXIMO,
      select: {
        id: true, numero: true, pdvNumero: true, pdvChave: true, pdvTurnoId: true, pdvRecebimento: true, waConversaId: true, createdAt: true, dataEmissao: true,
        valorTotal: true, clienteId: true, formaPagamento: true, criadoPor: true, status: true, statusFinanceiro: true, statusEntrega: true,
        necessidadeEntrega: true, necessidadePagamento: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } },
        pagamentos: { select: { forma: true, valor: true, contaBancariaId: true } }, itens: { select: { itemId: true, quantidade: true, valorTotal: true } },
        contasReceber: { where: { status: "PAGA" }, select: { dataPagamento: true }, take: 1 }, creditosUsados: { select: { createdAt: true }, take: 1 },
      },
    }),
    veClientes ? db.pedidoVenda.groupBy({ by: ["clienteId"], where: { empresaId, status: { not: "CANCELADO" } }, _count: true, _sum: { valorTotal: true }, _max: { dataEmissao: true } }) : [],
    veClientes ? db.contaReceber.groupBy({ by: ["clienteId"], where: abertas, _sum: { valorOriginal: true, valorPago: true } }) : [],
    veClientes ? db.contaReceber.groupBy({ by: ["clienteId"], where: { ...abertas, dataVencimento: { lt: hoje } }, _sum: { valorOriginal: true, valorPago: true } }) : [],
  ]);

  const clientes: PdvHistorico["clientes"] = {};
  const de = (id: string) => (clientes[id] ??= { compras: 0, total: 0, ultima: null, aberto: 0, vencido: 0 });
  for (const c of compras) Object.assign(de(c.clienteId), { compras: c._count, total: n(c._sum.valorTotal), ultima: c._max.dataEmissao?.toISOString() ?? null });
  for (const c of aberto) if (c.clienteId) de(c.clienteId).aberto = round2(n(c._sum.valorOriginal ?? 0) - n(c._sum.valorPago ?? 0));
  for (const c of vencido) if (c.clienteId) de(c.clienteId).vencido = round2(n(c._sum.valorOriginal ?? 0) - n(c._sum.valorPago ?? 0));

  const data: PdvHistorico = {
    geradoEm: new Date().toISOString(),
    // Cortou no limite: o período guardado começa no dia seguinte ao último lido.
    desde: pedidos.length < MAXIMO ? desde : new Date(pedidos[pedidos.length - 1].dataEmissao.getTime() + 86_400_000).toISOString().slice(0, 10),
    clientes,
    pedidos: pedidos.map((p) => {
      const pago = p.statusFinanceiro === "RECEBIDO";
      const pagoEm = p.contasReceber[0]?.dataPagamento?.toISOString().slice(0, 10) ?? (p.creditosUsados[0] ? diaSP(p.creditosUsados[0].createdAt) : null);
      return {
        id: p.id, numero: p.numero, pdvNumero: p.pdvNumero, dia: p.dataEmissao.toISOString().slice(0, 10), hora: p.createdAt.toISOString(), total: n(p.valorTotal),
        clienteId: p.clienteId, cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial, forma: p.formaPagamento, vendedor: p.criadoPor,
        entrega: p.necessidadeEntrega === "RETIRADA" ? "Retirada" : p.statusEntrega === "ENTREGUE" ? "Entregue" : "Entregar", entregue: p.statusEntrega === "ENTREGUE",
        situacao: p.status === "CANCELADO" ? "CANCELADO" : pago ? "RECEBIDO" : p.pdvRecebimento ? "CONFERIR" : p.necessidadePagamento === "A_PRAZO" ? "A_PRAZO" : "A_RECEBER",
        whatsapp: !!p.waConversaId, balcao: !!p.pdvChave, pdv: !!p.pdvChave || !!p.pdvTurnoId, pagoDia: pagoEm,
        pagos: pagoEm ? p.pagamentos.filter((x) => x.contaBancariaId || x.forma === FORMA_CREDITO).map((x) => [x.forma, n(x.valor)]) : [],
        itens: p.itens.map((i) => [i.itemId, n(i.quantidade), n(i.valorTotal)]),
        status: statusPedidoPdv(p),
      };
    }),
  };
  return NextResponse.json({ data });
}
