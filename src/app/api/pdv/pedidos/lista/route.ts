export const dynamic = "force-dynamic";
// PDV › Pedidos › Da loja: todos os pedidos do PDV, de todos os aparelhos e
// vendedores, com busca, período, situação e páginas.
import { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { statusPedidoPdv } from "@/lib/pdv/status";

const POR_PAGINA = 25;
const SITUACOES: Record<string, Prisma.PedidoVendaWhereInput> = {
  CAIXA: { status: "ORCAMENTO" },
  A_ENTREGAR: { status: { in: ["CONFIRMADO", "EM_AGENDAMENTO"] }, statusEntrega: "PENDENTE" },
  PARTE: { status: { in: ["CONFIRMADO", "EM_AGENDAMENTO"] }, statusEntrega: "PARCIAL" },
  ENTREGUE: { status: { not: "CANCELADO" }, statusEntrega: "ENTREGUE" },
  CANCELADO: { status: "CANCELADO" },
};

export async function GET(req: NextRequest) {
  return rotaPdv(["vende", "caixa", "gerente", "expedicao"], async (a) => {
    const q = req.nextUrl.searchParams, data = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(q.get(k) ?? "") ? new Date(`${q.get(k)}T00:00:00.000Z`) : null);
    const de = data("de"), ate = data("ate"), texto = (q.get("q") ?? "").trim().slice(0, 80), pagina = Math.max(1, Number(q.get("pagina")) || 1);
    const ci = (contains: string) => ({ contains, mode: "insensitive" as const });
    const where: Prisma.PedidoVendaWhereInput = {
      empresaId: a.empresaId, pdvChave: { not: null },
      ...(de || ate ? { dataEmissao: { ...(de ? { gte: de } : {}), ...(ate ? { lte: ate } : {}) } } : {}),
      AND: [SITUACOES[q.get("situacao") ?? ""] ?? {}, ...texto.split(/\s+/).filter(Boolean).map((t) => ({ OR: [{ numero: ci(t) }, { pdvNumero: ci(t) }, { criadoPor: ci(t) }, { cliente: { OR: [{ razaoSocial: ci(t) }, { nomeFantasia: ci(t) }] } }] }))],
    };
    const [total, ps] = await Promise.all([
      db.pedidoVenda.count({ where }),
      db.pedidoVenda.findMany({
        where, orderBy: [{ createdAt: "desc" }], skip: (pagina - 1) * POR_PAGINA, take: POR_PAGINA,
        select: {
          id: true, numero: true, pdvNumero: true, createdAt: true, criadoPor: true, valorTotal: true, status: true, statusFinanceiro: true, statusEntrega: true, pdvRecebimento: true, condicaoPagamento: true, formaPagamento: true, necessidadePagamento: true,
          cliente: { select: { razaoSocial: true, nomeFantasia: true } },
          itens: { select: { quantidade: true, minutaItens: { where: { minuta: { status: "ENTREGUE" } }, select: { quantidade: true } } } },
        },
      }),
    ]);
    return {
      total, pagina, porPagina: POR_PAGINA,
      pedidos: ps.map((p) => {
        const feitos = p.itens.filter((i) => i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0) >= n(i.quantidade) - 0.0005).length;
        return {
          id: p.id, numero: p.numero, codigo: p.pdvNumero, em: p.createdAt.toISOString(), cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial, vendedor: p.criadoPor, total: n(p.valorTotal), status: statusPedidoPdv(p),
          pagamento: p.necessidadePagamento === "A_PRAZO" ? p.condicaoPagamento ?? "A prazo" : p.status === "ORCAMENTO" ? "No caixa" : p.formaPagamento ?? p.condicaoPagamento ?? "À vista",
          entrega: p.status === "CANCELADO" ? "CANCELADO" : p.status === "ORCAMENTO" ? "CAIXA" : p.statusEntrega === "ENTREGUE" ? "TUDO" : p.statusEntrega === "PARCIAL" ? "PARTE" : "NADA", itensFeitos: feitos, itensTotal: p.itens.length,
        };
      }),
    };
  });
}
