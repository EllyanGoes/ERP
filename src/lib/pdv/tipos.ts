import type { PedidoPrintData } from "@/lib/print-pedido";

export type PdvProduto = {
  id: string; codigo: string; descricao: string;
  /** Preço por unidade base; 0 = sem preço (não vende). */
  preco: number; descontoPct: number;
  /** Saldo na unidade base, somando os locais; null = nunca teve estoque lançado. */
  estoque: number | null;
  /** A primeira é a unidade base (fator 1). */
  unidades: { sigla: string; fator: number }[];
};
export type PdvCliente = { id: string; nome: string; /** fim do CPF/CNPJ, só para distinguir homônimos */ doc: string | null; /** saldo de crédito na última atualização */ credito: number };

/** Tudo que o aparelho guarda para vender sem internet. */
export type PdvDados = {
  terminal: { id: string; numero: number; nome: string };
  empresa: NonNullable<PedidoPrintData["empresa"]>;
  vendedor: string | null;
  configurado: boolean;
  permitePrazo: boolean;
  permiteCredito: boolean;
  /** Limite deste usuário: 100 para quem pode passar do limite da empresa. */
  descontoMaxPct: number;
  condicaoVista: string | null;
  condicaoPrazo: string | null;
  formas: string[];
  produtos: PdvProduto[];
  clientes: PdvCliente[];
  atualizadoEm: string;
};

export type PdvPedidoEnvio = {
  chave: string;
  terminalId: string;
  numero: string;
  vendidoEm: string;
  clienteId: string;
  entrega: "RETIRADA" | "ENTREGA";
  /** Desconto no pedido inteiro, em R$ (o de cada produto vai em `itens`). */
  desconto: number;
  /** Parte paga com crédito do cliente; o caixa confere o saldo e abate. */
  credito: number;
  /** Forma do restante (null = a prazo ou tudo no crédito). */
  forma: string | null;
  prazo: boolean;
  observacoes: string | null;
  /** Conversa do WhatsApp de onde o pedido saiu (PDV › WhatsApp). */
  waConversaId?: string | null;
  itens: { itemId: string; quantidade: number; precoUnitario: number; descontoPct: number; /** só neste produto, em R$ */ desconto: number }[];
};

export type PdvPedidoLocal = {
  chave: string;
  situacao: "PENDENTE" | "ERRO" | "ENVIADO";
  envio: PdvPedidoEnvio;
  print: PedidoPrintData;
  clienteNome: string;
  total: number;
  numeroErp?: string;
  aviso?: string;
  erro?: string;
  enviadoEm?: string;
};
