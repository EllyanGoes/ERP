import type { PedidoPrintData } from "@/lib/print-pedido";

/** Vale que o cliente apresenta no depósito: só os itens que ele retira lá, sem preço. */
export function vale(p: PedidoPrintData, codigo: string, retira: (indice: number) => boolean): PedidoPrintData {
  return {
    ...p, qr: codigo, itens: p.itens.filter((_, i) => retira(i)), valorProdutos: 0, valorDesconto: 0, valorFrete: 0, valorTotal: 0, formaPagamento: "PAGO",
    observacoes: `VALE-RETIRADA ${codigo} — apresente no depósito`,
  };
}
