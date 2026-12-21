import type { PedidoPrintData } from "@/lib/print-pedido";

/** Vale que o cliente apresenta no depósito: só os itens que ele retira lá, sem preço. */
/** `quanto`: o que sai agora de cada item (sem ele, tudo). */
export function vale(p: PedidoPrintData, codigo: string, retira: (indice: number) => boolean, quanto?: (indice: number) => number | null | undefined): PedidoPrintData {
  return {
    ...p, qr: codigo, itens: p.itens.map((it, i) => ({ it, i, q: quanto?.(i) ?? it.quantidade })).filter(({ i, q }) => retira(i) && q > 0).map(({ it, q }) => ({ ...it, quantidade: q, valorTotal: 0 })), valorProdutos: 0, valorDesconto: 0, valorFrete: 0, valorTotal: 0, formaPagamento: "PAGO",
    observacoes: `VALE-RETIRADA ${codigo} — apresente no depósito`,
  };
}
