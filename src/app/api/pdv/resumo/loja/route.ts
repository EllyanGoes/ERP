export const dynamic = "force-dynamic";
// Resumo da loja num período (?de&ate&loja): só vendas do PDV (emitidas no
// balcão ou recebidas num caixa do PDV). O resultado contábil é do ERP.
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { erro, periodoDaUrl } from "@/lib/pdv/servidor";

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.fechamentos.ver");
  if (!auth.ok) return auth.response;
  const p = periodoDaUrl(req, auth.session);
  if (!p) return erro("Período inválido.", 400);
  const empresaId = { in: p.lojas };
  const dia = { gte: p.de, lte: p.ate };
  const doPdv: Prisma.PedidoVendaWhereInput = { empresaId, status: { not: "CANCELADO" }, OR: [{ pdvChave: { not: null } }, { pdvTurnoId: { not: null } }] };

  const [pedidos, formas, depositos, usos, itens, empresas] = await Promise.all([
    db.pedidoVenda.findMany({ where: { ...doPdv, dataEmissao: dia }, select: { empresaId: true, valorTotal: true, statusFinanceiro: true, criadoPor: true } }),
    // contaBancariaId preenchido = o caixa confirmou o recebimento desta forma.
    db.pedidoVendaPagamento.groupBy({
      by: ["forma"], _sum: { valor: true }, orderBy: { forma: "asc" },
      where: { contaBancariaId: { not: null }, pedidoVenda: { ...doPdv, contasReceber: { some: { status: "PAGA", dataPagamento: dia } } } },
    }),
    db.lancamentoFinanceiro.aggregate({ where: { empresaId, creditoClienteId: { not: null }, tipo: "RECEITA", dataLancamento: dia }, _sum: { valor: true } }),
    db.creditoClienteUso.aggregate({ where: { empresaId, createdAt: { gte: p.inicio, lt: p.fim }, pedidoVenda: doPdv }, _sum: { valor: true } }),
    db.pedidoVendaItem.groupBy({ by: ["itemId"], where: { pedidoVenda: { ...doPdv, dataEmissao: dia } }, _sum: { valorTotal: true, quantidade: true }, orderBy: { _sum: { valorTotal: "desc" } }, take: 10 }),
    db.empresa.findMany({ where: { id: { in: p.todas } }, select: { id: true, razaoSocial: true, nomeFantasia: true } }),
  ]);
  const nomes = await db.item.findMany({ where: { id: { in: itens.map((i) => i.itemId) } }, select: { id: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } });
  const itemDe = new Map(nomes.map((i) => [i.id, i]));
  const agrupar = (chave: (x: (typeof pedidos)[number]) => string) => {
    const m = new Map<string, { pedidos: number; total: number }>();
    for (const x of pedidos) { const a = m.get(chave(x)) ?? { pedidos: 0, total: 0 }; m.set(chave(x), { pedidos: a.pedidos + 1, total: round2(a.total + n(x.valorTotal)) }); }
    return Array.from(m, ([nome, v]) => ({ nome, ...v })).sort((a, b) => b.total - a.total);
  };
  const lojaDe = new Map(empresas.map((e) => [e.id, e.nomeFantasia || e.razaoSocial]));
  const soma = (xs: typeof pedidos) => round2(xs.reduce((s, x) => s + n(x.valorTotal), 0));
  const recebido = formas.map((f) => ({ forma: f.forma, valor: n(f._sum.valor) }));
  const deposito = n(depositos._sum.valor ?? 0);
  if (deposito > 0) recebido.push({ forma: "Crédito de clientes (entrada)", valor: deposito });
  return NextResponse.json({
    data: {
      lojas: empresas.map((e) => ({ id: e.id, nome: lojaDe.get(e.id)! })).sort((a, b) => a.nome.localeCompare(b.nome)),
      pedidos: pedidos.length, vendido: soma(pedidos), aReceber: soma(pedidos.filter((x) => x.statusFinanceiro !== "RECEBIDO")),
      recebido, totalRecebido: round2(recebido.reduce((s, f) => s + f.valor, 0)), creditoUsado: n(usos._sum.valor ?? 0),
      porLoja: agrupar((x) => lojaDe.get(x.empresaId) ?? ""), porVendedor: agrupar((x) => x.criadoPor ?? "Sem nome"),
      produtos: itens.map((i) => ({ id: i.itemId, descricao: itemDe.get(i.itemId)?.descricao ?? "", un: itemDe.get(i.itemId)?.unidade?.sigla || itemDe.get(i.itemId)?.unidadeMedida || "", quantidade: n(i._sum.quantidade), total: n(i._sum.valorTotal) })),
    },
  });
}
