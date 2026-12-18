// Status do pedido do balcão (como no Horus): Em aberto, Faturado ou Cancelado.
// Só o pedido EM ABERTO pode ser alterado: está na fila do caixa, sem título,
// sem estoque baixado e sem dinheiro recebido.
export type StatusPdv = "ABERTO" | "FATURADO" | "CANCELADO";

export function statusPedidoPdv(p: { status: string; pdvRecebimento?: unknown; statusFinanceiro?: string | null }): StatusPdv {
  if (p.status === "CANCELADO") return "CANCELADO";
  if (p.status === "ORCAMENTO" && !p.pdvRecebimento && (p.statusFinanceiro ?? "NAO_FATURADO") === "NAO_FATURADO") return "ABERTO";
  return "FATURADO";
}

export const STATUS_PDV: Record<StatusPdv, { rotulo: string; cor: string }> = {
  ABERTO: { rotulo: "Pedido em aberto", cor: "bg-blue-500" },
  FATURADO: { rotulo: "Pedido faturado", cor: "bg-green-500" },
  CANCELADO: { rotulo: "Pedido cancelado", cor: "bg-gray-400" },
};

export const SO_EM_ABERTO = "O pedido de venda só pode ser alterado enquanto estiver com status Em aberto.";
