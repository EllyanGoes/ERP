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

/** O que o aparelho precisa para receber sem internet. */
export type PdvCaixa = {
  empresaId: string;
  operador: string;
  formas: { nome: string; tipo: string }[];
  contas: { id: string; nome: string; tipo: string }[];
  /** `tipos`: CARTAO_CREDITO/CARTAO_DEBITO com taxa cadastrada. */
  maquinetas: { id: string; nome: string; tipos: string[] }[];
  locais: { id: string; nome: string }[];
};

export type PdvRecebimento = {
  recebidoEm: string;
  /** Caixa aberto neste aparelho (PdvTurno). */
  turnoId?: string;
  localEstoqueId: string;
  pagamentos: { forma: string; valor: number; troco: boolean; contaBancariaId: string | null; maquinetaId: string | null }[];
};

/** Tudo que o aparelho guarda para vender sem internet. */
export type PdvDados = {
  terminal: { id: string; numero: number; nome: string };
  empresa: NonNullable<PedidoPrintData["empresa"]>;
  vendedor: string | null;
  configurado: boolean;
  permitePrazo: boolean;
  permiteCredito: boolean;
  /** Pode cadastrar cliente pelo balcão (com internet). */
  podeCadastrar?: boolean;
  /** Limite deste usuário: 100 para quem pode passar do limite da empresa. */
  descontoMaxPct: number;
  condicaoVista: string | null;
  condicaoPrazo: string | null;
  formas: string[];
  /** null = este usuário não recebe pagamento (só emite o pedido). */
  caixa: PdvCaixa | null;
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
  /** Presente quando o pagamento já foi recebido no aparelho. */
  recebimento?: PdvRecebimento;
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
  /** Enviado, mas o ERP não registrou o recebimento: o caixa confere. */
  conferir?: string;
  erro?: string;
  enviadoEm?: string;
};

/** Dinheiro (ou outra forma) que entrou no caixa, já sem o troco. Negativo = saiu de volta. */
export type TurnoEntrada = { ref: string; forma: string; valor: number; dinheiro: boolean };

export type TurnoMovimento = {
  chave: string; tipo: "SANGRIA" | "SUPRIMENTO"; valor: number; motivo: string;
  /** Outra conta da empresa; null = o dinheiro não muda de conta (cofre, troco). */
  contaId: string | null;
  operador: string; feitoEm: string;
};

export type TurnoFechamento = {
  fechadoEm: string; operador: string; esperado: number; contado: number;
  formas: { forma: string; valor: number }[]; observacao: string | null;
};

/** Um caixa, da abertura ao fechamento. Vive no aparelho e é copiado ao ERP. */
export type PdvTurnoLocal = {
  chave: string; empresaId: string; aparelho: string; contaId: string;
  operador: string; abertoEm: string; inicial: number;
  entradas: TurnoEntrada[]; movimentos: TurnoMovimento[]; fechamento: TurnoFechamento | null;
  /** Sobe a cada mudança; diferente de `revEnviada` = falta enviar. */
  rev: number; revEnviada: number; erro?: string;
};
