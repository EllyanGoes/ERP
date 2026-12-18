// PDV › trocar a saída de um item já vendido (Leva agora / Retira no depósito /
// Entrega). Usado pela Expedição (pdv.expedicao.editar) e pelo admin no detalhe
// do pedido. Só troca o que ainda não está em minuta ativa: o que já saiu ou está
// em entrega se desfaz excluindo a minuta. Virar "Leva agora" num pedido já
// faturado/recebido dá a saída na hora (o cliente levou), como no faturamento.
// O frete do pedido não muda.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { saidaLevaAgora } from "@/lib/pdv/faturar";

export const SAIDAS_PDV = ["AGORA", "DEPOSITO", "ENTREGA"] as const;
export type SaidaPdv = (typeof SAIDAS_PDV)[number];

export async function trocarSaidaItem(pedidoVendaItemId: string, saida: SaidaPdv, empresaId: string): Promise<{ erro: string | null; aviso?: string }> {
  const item = await db.pedidoVendaItem.findFirst({
    where: { id: pedidoVendaItemId, pedidoVenda: { empresaId, pdvChave: { not: null } } },
    select: {
      id: true, pdvSaida: true, pedidoVendaId: true,
      pedidoVenda: { select: { status: true, estoqueOrigemEmpresaId: true } },
      minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true, minuta: { select: { numero: true } } } },
    },
  });
  if (!item) return { erro: "Item não encontrado nos pedidos do PDV desta empresa." };
  const { status, estoqueOrigemEmpresaId } = item.pedidoVenda;
  if (status === "CANCELADO") return { erro: "Pedido cancelado." };
  if (estoqueOrigemEmpresaId) return { erro: "Venda à ordem: a saída é feita pela outra empresa." };
  if ((item.pdvSaida ?? "AGORA") === saida) return { erro: null };
  const minutado = item.minutaItens.reduce((s, m) => s + n(m.quantidade), 0);
  if (minutado > 1e-6) {
    const nums = Array.from(new Set(item.minutaItens.map((m) => m.minuta.numero))).join(", ");
    return { erro: `Este item já está na minuta ${nums}. Para trocar a saída, exclua a minuta antes (Comercial › Minutas).` };
  }

  await db.$transaction(async (tx) => {
    await tx.pedidoVendaItem.update({ where: { id: item.id }, data: { pdvSaida: saida } });
    const entrega = await tx.pedidoVendaItem.count({ where: { pedidoVendaId: item.pedidoVendaId, pdvSaida: "ENTREGA" } });
    await tx.pedidoVenda.update({ where: { id: item.pedidoVendaId }, data: { necessidadeEntrega: entrega > 0 ? "ENTREGA" : "RETIRADA" } });
  });

  // Pedido já faturado/recebido: "Leva agora" sai na hora. Em aberto, o caixa dá a saída ao receber.
  if (saida === "AGORA" && (status === "CONFIRMADO" || status === "EM_AGENDAMENTO")) {
    try { await saidaLevaAgora(item.pedidoVendaId); }
    catch (e) {
      console.error("[pdv/trocar-saida] saída do Leva agora", e);
      return { erro: null, aviso: `A saída foi trocada, mas a baixa do "Leva agora" não foi registrada (${e instanceof Error ? e.message : "erro"}). Gere a retirada em Itens pendentes.` };
    }
  }
  return { erro: null };
}
