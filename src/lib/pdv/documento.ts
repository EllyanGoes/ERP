// Documento da venda no PDV. O caixa só ESCOLHE: a nota (NF-e) é emitida no
// módulo Fiscal, com valores próprios — o rascunho nasce do pedido, mas o que se
// muda nele (unidade, quantidade, preço) não volta para o pedido/estoque/financeiro.
import type { DocumentoFiscal } from "./tipos";

export const DOCUMENTO_PADRAO: DocumentoFiscal = "INTERNO";

export function opcoesDocumento(consumidorFinal: boolean): { value: DocumentoFiscal; label: string }[] {
  return [
    { value: "INTERNO", label: "Controle interno (sem nota)" },
    { value: "NFCE", label: "NFC-e (cupom do consumidor)" },
    ...(consumidorFinal ? [] : [{ value: "NFE" as const, label: "NF-e (nota com dados do cliente)" }]),
  ];
}

export const ehNota = (d: string | null | undefined) => d === "NFE" || d === "NFCE";
/** O Fiscal emite só NF-e (modelo 55) por enquanto; NFC-e fica registrada no pedido. */
export const emiteNoFiscal = (d: string | null | undefined) => d === "NFE";
export const avisoDocumento = (d: string | null | undefined) =>
  d === "NFE" ? "Depois de receber, emita a NF-e no módulo Fiscal." : d === "NFCE" ? "A NFC-e ainda não é emitida pelo ERP: fica registrada no pedido." : "Sem nota: só o controle interno do ERP.";

/** Leva ao Fiscal com o pedido já escolhido para criar o rascunho da nota. */
export const linkEmitirNota = (pedidoId: string, numero: string) =>
  `/fiscal/notas?pedido=${encodeURIComponent(pedidoId)}&numero=${encodeURIComponent(numero)}`;
