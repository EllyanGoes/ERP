// Formas que o caixa pode BAIXAR NO ATO (o dinheiro entrou): dinheiro, Pix,
// transferência, cartão e cheque. Boleto, permuta e "outros" não são
// recebimento: o pedido é faturado a prazo e o título é baixado no financeiro
// (boleto) ou pelo Encontro de Contas (permuta). Incidente de 12/08: boleto
// baixado como recebido pelo balcão.
export const TIPOS_RECEBE_NO_ATO = ["DINHEIRO", "PIX", "TRANSFERENCIA", "CARTAO_CREDITO", "CARTAO_DEBITO", "CHEQUE"] as const;

export const recebeNoAto = (tipo: string | null | undefined) => !!tipo && (TIPOS_RECEBE_NO_ATO as readonly string[]).includes(tipo);

export const MSG_FORMA_NAO_RECEBE = (forma: string) =>
  `A forma "${forma}" não é recebimento no caixa. Fature o pedido a prazo: o título é baixado no Financeiro quando o dinheiro entrar.`;
