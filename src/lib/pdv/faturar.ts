// PDV › "Faturar a prazo": o pedido não passa pelo caixa. Confirma o pedido (o
// título nasce no Contas a Receber pela condição, via mudarStatusPedidoVenda).
// Nenhum material sai aqui: a retirada baixa o estoque quando é confirmada e a
// entrega, quando o caminhão sai (Expedição e apps).
// Idempotente: reenvio do aparelho não confirma de novo.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { mudarStatusPedidoVenda } from "@/lib/pedido-venda-status";

/** erro = não faturou. aviso = faturou, mas algo ficou para conferir. */
export type Faturado = { erro: string | null; aviso?: string | null };

export async function faturarPedidoPdv(pedidoVendaId: string, perfil: string | null | undefined): Promise<Faturado> {
  const pedido = await db.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: { status: true, necessidadePagamento: true, intragrupo: true, empresaId: true, criadoPor: true, estoqueOrigemEmpresaId: true, },
  });
  if (!pedido || pedido.intragrupo || pedido.status !== "ORCAMENTO") return { erro: null };
  // Com o financeiro no ERP, à vista passa pelo caixa; sem ele, todo pedido confirma direto.
  const fin = (await db.pdvConfig.findUnique({ where: { empresaId: pedido.empresaId }, select: { financeiroNoErp: true } }))?.financeiroNoErp;
  if (fin && pedido.necessidadePagamento !== "A_PRAZO") return { erro: null };
  const r = await mudarStatusPedidoVenda({ pedidoVendaId, novoStatus: "CONFIRMADO", perfil });
  if (!r.ok) return { erro: r.error };
  // Nada sai sozinho: a Expedição libera as minutas (entrega e retirada) pelo Saldo pendente.
  return { erro: null };
}
