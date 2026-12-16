export const dynamic = "force-dynamic";
// PDV › 4. Fechamento › Estornos: devolve ao cliente, em dinheiro da gaveta, uma
// venda recebida neste caixa (PdvTurno). Usa a devolução do ERP (ESTORNO): o
// estoque volta ao custo, o título é ajustado e a saída de caixa é lançada.
// Só o que já saiu da loja: item ainda no depósito/entrega se cancela no ERP.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { POST as devolver } from "@/app/api/comercial/devolucoes/route";

async function vendasDoTurno(empresaId: string, turnoId: string) {
  const pedidos = await db.pedidoVenda.findMany({
    where: { empresaId, pdvTurnoId: turnoId, status: { not: "CANCELADO" } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, numero: true, pdvNumero: true, valorTotal: true, valorFrete: true, createdAt: true,
      cliente: { select: { razaoSocial: true, nomeFantasia: true } },
      itens: {
        select: {
          id: true, quantidade: true, valorTotal: true, item: { select: { descricao: true } },
          minutaItens: { where: { minuta: { status: "ENTREGUE" } }, select: { quantidade: true } },
        },
      },
    },
  });
  const devolvidos = await db.devolucaoItem.groupBy({
    by: ["pedidoVendaItemId"],
    where: { pedidoVendaItemId: { in: pedidos.flatMap((p) => p.itens.map((i) => i.id)) }, devolucao: { status: "CONCLUIDA" } },
    _sum: { quantidade: true },
  });
  const devolvidoDe = new Map(devolvidos.map((d) => [d.pedidoVendaItemId, n(d._sum.quantidade)]));
  return pedidos.map((p) => {
    const itens = p.itens.map((i) => {
      const q = n(i.quantidade);
      const saiu = i.minutaItens.reduce((s, x) => s + n(x.quantidade), 0);
      const devolvido = devolvidoDe.get(i.id) ?? 0;
      const disponivel = Math.max(0, Math.round((saiu - devolvido) * 1000) / 1000);
      return { id: i.id, descricao: i.item.descricao, quantidade: q, disponivel, pendente: Math.max(0, q - saiu), valor: q > 0 ? round2((n(i.valorTotal) / q) * disponivel) : 0 };
    });
    return {
      id: p.id, numero: p.numero, codigo: p.pdvNumero, total: n(p.valorTotal), criadoEm: p.createdAt,
      cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial,
      itens, estornavel: round2(itens.reduce((s, i) => s + i.valor, 0)),
      temPendente: itens.some((i) => i.pendente > 0),
    };
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.estorno.inserir");
  if (!auth.ok) return auth.response;
  const turno = new URL(req.url).searchParams.get("turno") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(turno)) return NextResponse.json({ data: [] });
  return NextResponse.json({ data: await vendasDoTurno(empresaDaSessao(auth.session), turno) });
}

const schema = z.object({ pedidoVendaId: z.string().min(1), turnoId: z.string().uuid(), contaId: z.string().min(1), motivo: z.string().trim().min(3).max(300) });

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.estorno.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Informe o motivo do estorno." }, { status: 400 });
  const { pedidoVendaId, turnoId, contaId, motivo } = parsed.data;
  const empresaId = empresaDaSessao(auth.session);
  const conta = await db.contaBancaria.findFirst({ where: { id: contaId, empresaId, tipo: "CAIXA" }, select: { id: true } });
  if (!conta) return NextResponse.json({ error: "A gaveta deste caixa não é uma conta de dinheiro desta loja." }, { status: 422 });
  const venda = (await vendasDoTurno(empresaId, turnoId)).find((v) => v.id === pedidoVendaId);
  if (!venda) return NextResponse.json({ error: "Esta venda não foi recebida neste caixa." }, { status: 404 });
  const itens = venda.itens.filter((i) => i.disponivel > 0).map((i) => ({ pedidoVendaItemId: i.id, quantidade: i.disponivel }));
  if (itens.length === 0) return NextResponse.json({ error: venda.temPendente ? "Nada saiu da loja ainda. Cancele a retirada ou a entrega pelo Faturamento." : "Esta venda já foi estornada." }, { status: 422 });

  const r = await devolver(new NextRequest(new URL("/api/comercial/devolucoes", req.url), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pedidoVendaId, tipoResolucao: "ESTORNO", contaBancariaId: conta.id, observacoes: `Estorno no PDV (caixa ${turnoId.slice(0, 8)}): ${motivo}`, itens }),
  }));
  if (!r.ok) return r;
  const j = await r.json();
  const saida = await db.lancamentoFinanceiro.aggregate({ where: { devolucaoId: j.data.id, tipo: "DESPESA" }, _sum: { valor: true } });
  return NextResponse.json({ data: { numero: j.data.numero, dinheiro: round2(n(saida._sum.valor)), aviso: j.data.aviso ?? null } }, { status: 201 });
}
