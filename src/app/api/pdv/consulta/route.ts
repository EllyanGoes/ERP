export const dynamic = "force-dynamic";
// Consultas rápidas da tela do pedido (como Shift+F3 e Ctrl+F3 do Horus):
//   ?clienteId=  → em aberto/vencido, títulos e últimos pedidos do cliente
//   ?itemId=     → últimas vendas do produto (deste cliente, se vier clienteId, e da loja)
// Só leitura, na empresa do aparelho. Sem internet a tela usa o que já tem no aparelho.
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { requireUmaDe, terminalDaSessao, USA_O_APARELHO } from "@/lib/pdv/servidor";
import type { PdvConsultaCliente, PdvConsultaProduto } from "@/lib/pdv/tipos";

const ABERTOS = ["ABERTA", "PARCIAL", "VENCIDA"] as ("ABERTA" | "PARCIAL" | "VENCIDA")[];

export async function GET(req: NextRequest) {
  const auth = await requireUmaDe(USA_O_APARELHO);
  if (!auth.ok) return auth.response;
  const q = new URL(req.url).searchParams;
  const t = await terminalDaSessao(auth.session, q.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  const clienteId = q.get("clienteId") || null;
  const itemId = q.get("itemId") || null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);

  let cliente: PdvConsultaCliente | null = null;
  if (clienteId && !itemId) {
    const [titulos, pedidos] = await Promise.all([
      db.contaReceber.findMany({
        where: { empresaId, clienteId, status: { in: ABERTOS } }, orderBy: [{ dataVencimento: "asc" }, { createdAt: "asc" }],
        select: { numero: true, dataVencimento: true, valorOriginal: true, valorPago: true, status: true, pedidoVenda: { select: { numero: true, pdvNumero: true } } },
      }),
      db.pedidoVenda.findMany({
        where: { empresaId, clienteId, status: { not: "CANCELADO" } }, orderBy: [{ dataEmissao: "desc" }, { createdAt: "desc" }], take: 5,
        select: { numero: true, pdvNumero: true, dataEmissao: true, valorTotal: true, formaPagamento: true, _count: { select: { itens: true } } },
      }),
    ]);
    const lista = titulos.map((x) => {
      const saldo = round2(n(x.valorOriginal) - n(x.valorPago));
      const vencido = x.status === "VENCIDA" || (!!x.dataVencimento && x.dataVencimento < hoje);
      return { numero: x.numero, pedido: x.pedidoVenda?.pdvNumero || x.pedidoVenda?.numero || null, vencimento: x.dataVencimento?.toISOString() ?? null, saldo, vencido };
    }).filter((x) => x.saldo > 0.004);
    cliente = {
      aberto: round2(lista.reduce((s, x) => s + x.saldo, 0)),
      vencido: round2(lista.filter((x) => x.vencido).reduce((s, x) => s + x.saldo, 0)),
      titulos: lista.slice(0, 30),
      pedidos: pedidos.map((p) => ({ numero: p.pdvNumero || p.numero, data: p.dataEmissao.toISOString(), total: n(p.valorTotal), forma: p.formaPagamento, itens: p._count.itens })),
    };
  }

  let produto: PdvConsultaProduto | null = null;
  if (itemId) {
    const sel = { quantidade: true, precoUnitario: true, valorTotal: true, pedidoVenda: { select: { numero: true, pdvNumero: true, dataEmissao: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } } } as const;
    const base = { empresaId, itemId, pedidoVenda: { status: { not: "CANCELADO" as const } } };
    const [doCliente, daLoja] = await Promise.all([
      clienteId ? db.pedidoVendaItem.findMany({ where: { ...base, pedidoVenda: { ...base.pedidoVenda, clienteId } }, orderBy: { pedidoVenda: { dataEmissao: "desc" } }, take: 5, select: sel }) : [],
      db.pedidoVendaItem.findMany({ where: base, orderBy: { pedidoVenda: { dataEmissao: "desc" } }, take: 5, select: sel }),
    ]);
    const venda = (x: (typeof daLoja)[number]) => ({
      numero: x.pedidoVenda.pdvNumero || x.pedidoVenda.numero, data: x.pedidoVenda.dataEmissao.toISOString(),
      cliente: x.pedidoVenda.cliente?.nomeFantasia || x.pedidoVenda.cliente?.razaoSocial || "",
      quantidade: n(x.quantidade), preco: n(x.precoUnitario),
      // Preço efetivo (com desconto) por unidade base.
      liquido: n(x.quantidade) > 0 ? round2(n(x.valorTotal) / n(x.quantidade)) : n(x.precoUnitario),
    });
    produto = { doCliente: doCliente.map(venda), daLoja: daLoja.map(venda) };
  }

  return NextResponse.json({ data: { cliente, produto } });
}
