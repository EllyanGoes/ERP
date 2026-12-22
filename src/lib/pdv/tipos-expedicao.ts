// Formatos da expedição trocados entre servidor, computador e apps.
export type EnderecoPdv = { rua: string | null; bairro: string | null; cidade: string | null; uf: string | null; referencia: string | null; texto: string | null };
export type DocumentoPdv = { tipo: "NFE" | "NFCE" | "INTERNO"; nota: number | null; liberado: boolean; rotulo: string };
export type ClientePdvExp = { id: string; nome: string; fone: string | null };

export type PendentePdv = {
  pedidoId: string; numero: string; codigo: string | null; tipo: "RETIRADA" | "ENTREGA"; vendidoEm: string; aPrazo: boolean; condicao: string | null; cobrarNaEntrega: boolean;
  cliente: ClientePdvExp; endereco: EnderecoPdv; vales: string[]; documento: DocumentoPdv; observacoes: string | null; vendedor: string | null;
  itens: { id: string; itemId: string; codigo: string; descricao: string; un: string; quantidade: number; saiu: number; emCarga: number; saldo: number; peso: number | null; unidades?: UnidadePdv[] }[];
};
export type UnidadePdv = { sigla: string; fator: number };
/** Minuta liberada que ainda não saiu: entrega sem carga ou retirada esperando o cliente. */
export type MinutaPdv = {
  id: string; numero: string; tipo: "ENTREGA" | "RETIRADA"; liberadaEm: string; liberadaPor: string | null;
  pedido: { id: string; numero: string; codigo: string | null }; cliente: ClientePdvExp; endereco: EnderecoPdv;
  itens: { id: string; pviId: string; descricao: string; codigo: string; un: string; quantidade: number; peso: number | null; unidades: UnidadePdv[] }[];
};
/** Minuta no Histórico da expedição: o que aconteceu depois de liberada. */
export type MinutaHistoricoPdv = MinutaPdv & {
  status: "CONCLUIDA" | "NA_RUA" | "CANCELADA"; concluidaEm: string | null; concluidaPor: string | null;
  recebeu: string | null; placa: string | null; carga: { numero: string; motorista: string } | null; observacao: string | null;
  /** Carregamento da carga e a retirada ou entrega desta minuta. */
  fotos: FotoPdv[];
};
/** Minuta de retirada liberada pelo vendedor: é o que o estoquista entrega. */
export type MinutaRetiradaPdv = {
  id: string; numero: string; liberadaEm: string; liberadaPor: string | null;
  pedido: { id: string; numero: string; codigo: string | null }; cliente: ClientePdvExp; documento: DocumentoPdv;
  itens: { id: string; pviId: string; descricao: string; codigo: string; un: string; quantidade: number }[];
};
export type FotoPdv = { id: string; tipo: string; tiradaEm: string; autor: string };
export type EntregaPdv = {
  id: string; numero: string; status: "PENDENTE" | "SAIU_PARA_ENTREGA" | "ENTREGUE" | "NAO_ENTREGUE"; ordem: number;
  pedido: { id: string; numero: string; codigo: string | null }; cliente: ClientePdvExp; endereco: EnderecoPdv; documento: DocumentoPdv;
  /** Quanto o motorista recebe do cliente (condição Receber na entrega). */
  receber: number; condicao: string | null;
  itens: { id: string; descricao: string; codigo: string; un: string; quantidade: number; carregado: boolean; peso: number | null }[];
  evento: { em: string; por: string; pessoa: string | null; motivo: string | null; recebido: Record<string, number> | null; fotos: FotoPdv[] } | null;
};
export type CargaPdv = {
  id: string; numero: string; status: "MONTADA" | "CARREGADA" | "NA_RUA" | "ENCERRADA"; data: string; hora: string | null;
  motorista: { id: string; nome: string; fone: string | null }; placa: string | null; veiculo: string | null; pesoMax: number | null;
  carregadaEm: string | null; carregadaPor: string | null; saiuEm: string | null; encerradaEm: string | null; dinheiroEm: string | null; dinheiroPor: string | null;
  progresso: { feitos: number; total: number }; faltaNota: string[]; recebido: Record<string, number>; aConferir: number;
  /** Saiu em outro dia e não foi encerrada. */
  esquecida: boolean; fotosCarregamento: FotoPdv[]; fotosSaida: FotoPdv[]; entregas: EntregaPdv[];
};
export type OcorrenciaPdv = { id: string; em: string; tipo: string; texto: string; pendente: boolean; pedido: { id: string; numero: string } | null; cliente: string | null; carga: string | null; quem: string };
export type RetornoPdv = { id: string; /** registro da entrega: a foto da conferência entra junto */ eventoChave: string; item: { id: string; descricao: string; un: string }; quantidade: number; motivo: string | null; carga: string | null; pedido: string | null; cliente: string | null; em: string };
