// PDV › trocar a saída de um item já vendido (Leva agora / Retira no depósito /
// Entrega). Usado pela Expedição (pdv.expedicao.editar) e pelo admin no detalhe
// do pedido. Só troca o que ainda não está em minuta ativa: o que já saiu ou está
// em entrega se desfaz excluindo a minuta. Virar "Leva agora" num pedido já
// faturado/recebido dá a saída na hora (o cliente levou), como no faturamento.
// O frete do pedido não muda.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { saidaLevaAgora } from "@/lib/pdv/faturar";
import { recomputarStatusPedido } from "@/lib/pedido-totais";

export const SAIDAS_PDV = ["AGORA", "DEPOSITO", "ENTREGA"] as const;
export type SaidaPdv = (typeof SAIDAS_PDV)[number];

export async function trocarSaidaItem(pedidoVendaItemId: string, saida: SaidaPdv, empresaId: string): Promise<{ erro: string | null; aviso?: string }> {
  const item = await db.pedidoVendaItem.findFirst({
    where: { id: pedidoVendaItemId, pedidoVenda: { empresaId, pdvChave: { not: null } } },
    select: {
      id: true, pdvSaida: true, pedidoVendaId: true,
      pedidoVenda: { select: { status: true, estoqueOrigemEmpresaId: true } },
      minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { id: true, quantidade: true, minuta: { select: { id: true, numero: true, status: true } } } },
    },
  });
  if (!item) return { erro: "Item não encontrado nos pedidos do PDV desta empresa." };
  const { status, estoqueOrigemEmpresaId } = item.pedidoVenda;
  if (status === "CANCELADO") return { erro: "Pedido cancelado." };
  if (estoqueOrigemEmpresaId) return { erro: "Venda à ordem: a saída é feita pela outra empresa." };
  if ((item.pdvSaida ?? "AGORA") === saida) return { erro: null };
  // Vale/minuta ainda PENDENTE e sem baixa de estoque deste item (ex.: vale-retirada
  // do "Retira no depósito" que virou entrega): o item sai dela e a saída troca.
  // Já saiu do estoque, saiu para entrega ou foi entregue: só excluindo a minuta.
  const baixados = item.minutaItens.length
    ? await db.movimentacaoEstoque.count({ where: { pedidoVendaItemId: item.id, tipo: "SAIDA", empresaId, documento: { in: item.minutaItens.map((m) => m.minuta.numero) } } })
    : 0;
  const liberaveis = baixados === 0 && item.minutaItens.every((m) => m.minuta.status === "PENDENTE") ? item.minutaItens : [];
  const minutado = item.minutaItens.reduce((s, m) => s + n(m.quantidade), 0);
  if (minutado > 1e-6 && liberaveis.length === 0) {
    const nums = Array.from(new Set(item.minutaItens.map((m) => m.minuta.numero))).join(", ");
    return { erro: `Este item já está na minuta ${nums}. Para trocar a saída, exclua a minuta antes (Comercial › Minutas).` };
  }

  await db.$transaction(async (tx) => {
    for (const m of liberaveis) {
      await tx.minutaItem.delete({ where: { id: m.id } });
      const resta = await tx.minutaItem.count({ where: { minutaId: m.minuta.id } });
      if (resta === 0) await tx.minuta.update({ where: { id: m.minuta.id }, data: { status: "CANCELADA", observacoes: `Cancelada: saída do item trocada para ${saida === "ENTREGA" ? "Entrega" : saida === "AGORA" ? "Leva agora" : "Retira no depósito"}.` } });
    }
    await tx.pedidoVendaItem.update({ where: { id: item.id }, data: { pdvSaida: saida } });
    const entrega = await tx.pedidoVendaItem.count({ where: { pedidoVendaId: item.pedidoVendaId, pdvSaida: "ENTREGA" } });
    await tx.pedidoVenda.update({ where: { id: item.pedidoVendaId }, data: { necessidadeEntrega: entrega > 0 ? "ENTREGA" : "RETIRADA" } });
  });
  if (liberaveis.length) await recomputarStatusPedido(db, item.pedidoVendaId).catch((e) => console.error("[pdv/trocar-saida] recompute", e));

  // Pedido já faturado/recebido: "Leva agora" sai na hora. Em aberto, o caixa dá a saída ao receber.
  if (saida === "AGORA" && (status === "CONFIRMADO" || status === "EM_AGENDAMENTO")) {
    try { await saidaLevaAgora(item.pedidoVendaId); }
    catch (e) {
      console.error("[pdv/trocar-saida] saída do Leva agora", e);
      return { erro: null, aviso: `A saída foi trocada, mas a baixa do "Leva agora" não foi registrada (${e instanceof Error ? e.message : "erro"}). Gere a retirada em Itens pendentes.` };
    }
  }
  return { erro: null, ...(liberaveis.length ? { aviso: `O item saiu da ${Array.from(new Set(liberaveis.map((m) => m.minuta.numero))).join(", ")} (ainda pendente) e agora está em ${saida === "ENTREGA" ? "Entrega" : saida === "AGORA" ? "Leva agora" : "Retira no depósito"}.` } : {}) };
}
