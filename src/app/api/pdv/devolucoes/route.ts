export const dynamic = "force-dynamic";
// PDV › Devolução de cliente: aceita venda paga ou não. Usa a devolução do ERP
// (estoque, títulos, crédito e contábil); aqui só entra o material quebrado, que
// volta ao estoque e sai na hora como perda.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { r3 } from "@/lib/pdv/expedir";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { recalcularSaldos } from "@/lib/estoque-saldos";
import { contabilizarLoteMovimentacao } from "@/lib/contabilidade";
import { documentosDosPedidos } from "@/lib/pdv/expedir";
import { POST as devolver } from "@/app/api/comercial/devolucoes/route";

/** ?q= acha pedidos com material entregue; ?pedidoId= traz os itens para devolver. */
export async function GET(req: NextRequest) {
  return rotaPdv(["vende", "caixa", "gerente"], async (a): Promise<unknown> => {
    const sp = req.nextUrl.searchParams, id = sp.get("pedidoId"), q = (sp.get("q") ?? "").trim().slice(0, 80), clienteId = sp.get("clienteId");
    const base = { empresaId: a.empresaId, pdvChave: { not: null }, status: { not: "CANCELADO" as const }, estoqueOrigemEmpresaId: null };
    if (!id) {
      const ci = { contains: q, mode: "insensitive" as const };
      const ps = await db.pedidoVenda.findMany({
        where: { ...base, statusEntrega: { in: ["ENTREGUE", "PARCIAL"] }, ...(clienteId ? { clienteId } : {}), ...(q ? { OR: [{ numero: ci }, { pdvNumero: ci }, { cliente: { OR: [{ razaoSocial: ci }, { nomeFantasia: ci }] } }] } : {}) },
        orderBy: { createdAt: "desc" }, take: 20, select: { id: true, numero: true, pdvNumero: true, dataEmissao: true, valorTotal: true, condicaoPagamento: true, cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true } } },
      });
      return ps.map((p) => ({ id: p.id, numero: p.numero, codigo: p.pdvNumero, data: p.dataEmissao.toISOString().slice(0, 10), total: n(p.valorTotal), condicao: p.condicaoPagamento, cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial }));
    }
    const p = await db.pedidoVenda.findFirst({
      where: { ...base, id }, select: {
        id: true, numero: true, dataEmissao: true, valorTotal: true, condicaoPagamento: true, clienteId: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } },
        contasReceber: { where: { status: { not: "CANCELADA" } }, select: { valorOriginal: true, valorPago: true } },
        itens: { select: { id: true, quantidade: true, valorTotal: true, item: { select: { descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } }, minutaItens: { where: { minuta: { status: "ENTREGUE" } }, select: { quantidade: true } } } },
      },
    });
    if (!p) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
    const [dev, deve, docs] = await Promise.all([
      db.devolucaoItem.groupBy({ by: ["pedidoVendaItemId"], where: { pedidoVendaItemId: { in: p.itens.map((i) => i.id) }, devolucao: { status: "CONCLUIDA" } }, _sum: { quantidade: true } }),
      db.contaReceber.aggregate({ where: { empresaId: a.empresaId, clienteId: p.clienteId, status: { in: ["ABERTA", "PARCIAL", "VENCIDA"] } }, _sum: { valorOriginal: true, valorPago: true } }),
      documentosDosPedidos([p.id]),
    ]);
    return {
      id: p.id, numero: p.numero, clienteId: p.clienteId, cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial, data: p.dataEmissao.toISOString().slice(0, 10), total: n(p.valorTotal), condicao: p.condicaoPagamento, documento: docs.get(p.id),
      aberto: round2(p.contasReceber.reduce((s, c) => s + n(c.valorOriginal) - n(c.valorPago), 0)), pago: round2(p.contasReceber.reduce((s, c) => s + n(c.valorPago), 0)), clienteDeve: round2(n(deve._sum.valorOriginal) - n(deve._sum.valorPago)),
      itens: p.itens.map((i) => {
        const q = n(i.quantidade), foi = i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0) - n(dev.find((d) => d.pedidoVendaItemId === i.id)?._sum.quantidade);
        return { id: i.id, descricao: i.item.descricao, un: i.item.unidade?.sigla ?? i.item.unidadeMedida, recebeu: r3(Math.max(0, foi)), unitario: q > 0 ? n(i.valorTotal) / q : 0 };
      }).filter((i) => i.recebeu > 0),
    };
  });
}

const schema = z.object({
  pedidoId: z.string().min(1), resolucao: z.enum(["ABATER", "CREDITO", "DINHEIRO"]), contaId: z.string().min(1).nullable().optional(), obs: z.string().trim().max(300).nullable().optional(),
  itens: z.array(z.object({ id: z.string().min(1), quantidade: z.number().positive(), quebrado: z.boolean() })).min(1, "Diga o que voltou."),
});

export async function POST(req: NextRequest) {
  return rotaPdv(["caixa", "gerente"], async (a) => {
    const d = await corpo(req, schema);
    const p = await db.pedidoVenda.findFirst({ where: { id: d.pedidoId, empresaId: a.empresaId, pdvChave: { not: null } }, select: { id: true, itens: { select: { id: true, itemId: true } } } });
    if (!p) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
    const r = await devolver(new NextRequest(new URL("/api/comercial/devolucoes", req.url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pedidoVendaId: p.id, tipoResolucao: d.resolucao === "CREDITO" ? "CREDITO" : "ESTORNO", contaBancariaId: d.contaId || null, observacoes: [`Devolução no PDV por ${a.nome}.`, d.obs].filter(Boolean).join(" "), itens: d.itens.map((i) => ({ pedidoVendaItemId: i.id, quantidade: i.quantidade })) }),
    }));
    if (!r.ok) return r;
    const j = (await r.json()).data as { id: string; numero: string; aviso?: string };
    const quebrados = d.itens.filter((i) => i.quebrado);
    if (quebrados.length) {
      const numero = `MOV-${new Date().getFullYear()}-${String(await proximaSequenciaDaEmpresa(a.empresaId, "MOV")).padStart(4, "0")}`;
      const loteId = await db.$transaction(async (tx) => {
        const obs = `Material quebrado na devolução ${j.numero}`;
        const lote = await tx.loteMovimentacao.create({ data: { empresaId: a.empresaId, numero, tipo: "SAIDA", documento: `PERDA-${j.numero}`, observacoes: obs } });
        for (const q of quebrados) {
          const ent = await tx.movimentacaoEstoque.findFirst({ where: { devolucaoId: j.id, pedidoVendaItemId: q.id }, select: { itemId: true, localEstoqueId: true } });
          if (!ent?.localEstoqueId) continue;
          await tx.estoqueItem.updateMany({ where: { empresaId: a.empresaId, itemId: ent.itemId, localEstoqueId: ent.localEstoqueId, clienteDonoId: null }, data: { quantidadeAtual: { decrement: q.quantidade } } });
          await tx.movimentacaoEstoque.create({ data: { empresaId: a.empresaId, itemId: ent.itemId, localEstoqueId: ent.localEstoqueId, loteId: lote.id, tipo: "SAIDA", quantidade: q.quantidade, saldoAntes: 0, saldoDepois: 0, documento: `PERDA-${j.numero}`, observacoes: obs } });
          await recalcularSaldos(tx, ent.itemId, ent.localEstoqueId, null);
        }
        return lote.id;
      });
      await contabilizarLoteMovimentacao(loteId).catch(() => {});
    }
    return { numero: j.numero, aviso: j.aviso ?? null };
  });
}
