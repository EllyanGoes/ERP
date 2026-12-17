// PDV › "Faturar a prazo": o pedido não passa pelo caixa. Confirma o pedido (o
// título nasce no Contas a Receber pela condição, via mudarStatusPedidoVenda).
// A minuta NÃO nasce aqui: os itens caem em Expedição › Itens pendentes, onde
// são escolhidos (inteiros ou em parte) e viram entrega, e depois carga.
// Idempotente: reenvio do aparelho não confirma de novo.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { mudarStatusPedidoVenda } from "@/lib/pedido-venda-status";

export type Faturado = { erro: string | null };

export async function faturarPedidoPdv(pedidoVendaId: string, perfil: string | null | undefined): Promise<Faturado> {
  const pedido = await db.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: { status: true, necessidadePagamento: true, intragrupo: true },
  });
  if (!pedido || pedido.necessidadePagamento !== "A_PRAZO" || pedido.intragrupo) return { erro: null };
  if (pedido.status !== "ORCAMENTO") return { erro: null };
  const r = await mudarStatusPedidoVenda({ pedidoVendaId, novoStatus: "CONFIRMADO", perfil });
  return { erro: r.ok ? null : r.error };
}
