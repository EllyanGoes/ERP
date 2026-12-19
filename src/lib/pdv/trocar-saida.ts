// PDV › mudar a saída de um item já vendido (Retira ↔ Entrega), pela Expedição ou
// pelo detalhe do pedido. Só o que ainda não saiu nem foi carregado. O preço do
// material não muda; mexer em valor é Alterar pedido.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { enderecoEntrega } from "@/lib/pdv/preparar-pedido";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import type { PdvEndereco } from "./tipos";

export const SAIDAS_PDV = ["DEPOSITO", "ENTREGA"] as const;
export type SaidaPdv = (typeof SAIDAS_PDV)[number];

export async function trocarSaidaItem(pedidoVendaItemId: string, saida: SaidaPdv, empresaId: string, endereco?: PdvEndereco | null): Promise<{ erro: string | null; aviso?: string }> {
  const item = await db.pedidoVendaItem.findFirst({
    where: { id: pedidoVendaItemId, pedidoVenda: { empresaId, pdvChave: { not: null } } },
    select: {
      id: true, pdvSaida: true, pedidoVendaId: true, quantidade: true, item: { select: { descricao: true } },
      pedidoVenda: { select: { status: true, estoqueOrigemEmpresaId: true, clienteId: true, cobrarNaEntrega: true } },
      minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { id: true, quantidade: true, carregado: true, minuta: { select: { id: true, numero: true, status: true, carga: { select: { id: true, numero: true, status: true } } } } } },
    },
  });
  if (!item) return { erro: "Item não encontrado nos pedidos do PDV desta loja." };
  const { status, estoqueOrigemEmpresaId, clienteId } = item.pedidoVenda;
  if (status === "CANCELADO") return { erro: "Pedido cancelado." };
  if (estoqueOrigemEmpresaId) return { erro: "Venda à ordem: a saída é feita pela outra empresa." };
  if ((item.pdvSaida === "ENTREGA") === (saida === "ENTREGA")) return { erro: null };
  if (saida === "ENTREGA" && clienteId === CONSUMIDOR_FINAL_ID) return { erro: "Entrega exige cliente cadastrado, com endereço." };
  const saiu = item.minutaItens.filter((m) => m.minuta.status !== "PENDENTE").reduce((s, m) => s + n(m.quantidade), 0);
  if (saiu > 0) return { erro: `${item.item.descricao}: ${saiu.toLocaleString("pt-BR")} já saíram. Termine esta saída; para mudar o resto, use Alterar pedido.` };
  const preso = item.minutaItens.find((m) => m.carregado || (m.minuta.carga && m.minuta.carga.status !== "MONTADA"));
  if (preso) return { erro: `${item.item.descricao} já está no caminhão (${preso.minuta.carga?.numero ?? preso.minuta.numero}). Tire da carga antes de mudar.` };

  await db.$transaction(async (tx) => {
    for (const m of item.minutaItens) {
      await tx.minutaItem.delete({ where: { id: m.id } });
      if ((await tx.minutaItem.count({ where: { minutaId: m.minuta.id } })) > 0) continue;
      await tx.minuta.update({ where: { id: m.minuta.id }, data: { status: "CANCELADA", cargaId: null, observacoes: `Cancelada: o item passou para ${saida === "ENTREGA" ? "Entrega" : "Retira"}.` } });
      const c = m.minuta.carga;
      if (c && (await tx.minuta.count({ where: { cargaId: c.id } })) === 0) await tx.pdvCarga.delete({ where: { id: c.id } });
    }
    await tx.pedidoVendaItem.update({ where: { id: item.id }, data: { pdvSaida: saida } });
    const entrega = await tx.pedidoVendaItem.count({ where: { pedidoVendaId: item.pedidoVendaId, pdvSaida: "ENTREGA" } });
    await tx.pedidoVenda.update({ where: { id: item.pedidoVendaId }, data: { necessidadeEntrega: entrega > 0 ? "ENTREGA" : "RETIRADA", ...(saida === "ENTREGA" ? enderecoEntrega(endereco) : {}) } });
  });
  await recomputarStatusPedido(db, item.pedidoVendaId).catch((e) => console.error("[pdv/trocar-saida] recompute", e));
  const semEntrega = saida === "DEPOSITO" && item.pedidoVenda.cobrarNaEntrega;
  return { erro: null, ...(semEntrega ? { aviso: "Este pedido seria recebido na entrega. Sem entrega, o valor fica em aberto no cliente até o acerto." } : {}) };
}
