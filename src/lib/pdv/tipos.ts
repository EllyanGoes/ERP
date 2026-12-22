import type { StatusPdv } from "./status";
import type { EventoDoPedido } from "./historico-pedido";
import type { PedidoPrintData } from "@/lib/print-pedido";

export type PdvProduto = {
  id: string; codigo: string; descricao: string;
  /** Preço por unidade base; 0 = sem preço (não vende). */
  preco: number; descontoPct: number;
  /** Preço do cadastro do produto (sem tabela). */
  precoCadastro?: number;
  /** Saldo na unidade base, somando os locais; null = nunca teve estoque lançado. */
  estoque: number | null;
  /** Já vendido e ainda não entregue: disponível = estoque − vendido. */
  vendido?: number;
  /** Saldo por local (id → quantidade) e mínimo, para a tela Estoque. */
  locais?: Record<string, number>; minimo?: number | null;
  /** A primeira é a unidade base (fator 1). */
  unidades: { sigla: string; fator: number }[];
};
export type PdvCliente = {
  id: string; nome: string; /** fim do CPF/CNPJ, só para distinguir homônimos */ doc: string | null;
  /** razão social, fantasia e CPF/CNPJ (só dígitos), para buscar */ busca?: string;
  /** saldo de crédito na última atualização */ credito: number;
  /** Quanto deve na empresa e desde quando (ISO). Só informação. */
  deve?: number; deveDesde?: string;
  /** Celular (ou telefone) do cadastro: abre o WhatsApp na conversa do cliente. */
  fone?: string | null;
  /** REVENDEDOR usa a tabela de revenda (com CIF/FOB); null = consumidor. */
  tipo?: "REVENDEDOR" | null;
  /**
   * Tabela de preço do último pedido do cliente nesta empresa (vira o padrão
   * dele). null = preço do cadastro; ausente = nunca comprou.
   */
  tabelaPrecoId?: string | null;
  /** Quando foi esse último pedido (ISO), para comparar com o que o aparelho lembra. */
  tabelaEm?: string;
};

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

/** Como cada item sai: Retira (DEPOSITO) ou Entrega. AGORA só em pedido antigo: vale Retira. */
export type PdvSaida = "AGORA" | "DEPOSITO" | "ENTREGA";
export type DocumentoFiscal = "INTERNO" | "NFCE" | "NFE";

export type PdvRecebimento = {
  recebidoEm: string;
  /** Caixa aberto neste aparelho (PdvTurno). */
  turnoId?: string;
  localEstoqueId: string;
  pagamentos: { forma: string; valor: number; troco: boolean; contaBancariaId: string | null; maquinetaId: string | null }[];
  /** Nota escolhida pelo caixa (a emissão é do módulo Fiscal). */
  documentoFiscal?: DocumentoFiscal;
};

/** Tudo que o aparelho guarda para vender sem internet. */
export type PdvDados = {
  /** Quem entrou por último com internet: define o menu quando não há rede. */
  usuario?: { id: string; nome: string; perfil: "ADMIN" | "USUARIO"; modulos: string[] };
  empresaId?: string;
  /** false = o usuário está no ERP em outra empresa; o envio espera ele voltar. */
  empresaAtiva?: boolean;
  locais?: { id: string; nome: string }[];
  /** Pedidos esperando pagamento na última atualização. */
  fila?: PdvPedidoFila[];
  /** Computador que liga os aparelhos da loja pela rede quando a internet cai. */
  central?: PdvCentralDados | null;
  /** Cliente cadastrado sem internet (novo:…) → id dele no ERP depois do envio. */
  apelidos?: Record<string, string>;
  terminal: { id: string; numero: number; nome: string };
  empresa: NonNullable<PedidoPrintData["empresa"]>;
  vendedor: string | null;
  /** Vendedores ativos para escolher no pedido; `vendedorId` = o do usuário (padrão). */
  vendedores?: { id: string; nome: string }[];
  vendedorId?: string | null;
  /** Nome da tabela de preço do balcão (null = preço do cadastro). */
  tabelaPreco?: string | null;
  /** Tabela padrão do balcão (`produtos[].preco` já vem nela); null = cadastro. */
  tabelaPrecoId?: string | null;
  /** Tabelas vigentes para trocar no pedido: preço/desconto por item. */
  tabelas?: { id: string; nome: string; atualizadaEm?: string; precos: Record<string, { preco: number; descontoPct: number }> }[];
  configurado: boolean;
  permitePrazo: boolean;
  /** Caixa e títulos no ERP. Desligado: o pedido confirma direto e o pagamento é no outro sistema. */
  financeiroNoErp?: boolean;
  /** NF-e emitida pelo ERP. Desligado: a nota é do outro sistema e não segura a saída. */
  notaNoErp?: boolean;
  /** Condição que o pedido abre ("A combinar", sem vencimento). */
  condicaoCombinarId?: string | null;
  /** "Receber na entrega": o motorista recebe do cliente. */
  condicaoEntregaId?: string | null;
  permiteCredito: boolean;
  /** Pode cadastrar cliente pelo balcão (com internet). */
  podeCadastrar?: boolean;
  /** Limite deste usuário: 100 para quem pode passar do limite da empresa. */
  descontoMaxPct: number;
  condicaoVista: string | null;
  condicaoPrazo: string | null;
  formas: string[];
  /** Forma e o tipo dela (DINHEIRO, PIX, BOLETO…): à vista e a prazo mostram formas diferentes. */
  formasInfo?: { nome: string; tipo: string }[];
  /** Condições que o balcão oferece; a primeira é a à vista. `prazo` = gera título a receber. */
  condicoes?: { id: string; nome: string; prazo: boolean }[];
  /** null = este usuário não recebe pagamento (só emite o pedido). */
  caixa: PdvCaixa | null;
  produtos: PdvProduto[];
  clientes: PdvCliente[];
  atualizadoEm: string;
};

/** Endereço de entrega do pedido; ausente = o do cadastro do cliente. */
/** Aba Transporte: sem frete, CIF (por nossa conta) ou FOB (por conta do cliente). */
export type PdvTipoFrete = "SEM" | "CIF" | "FOB";

export type PdvEndereco = {
  cep?: string; logradouro?: string; numero?: string; complemento?: string;
  bairro?: string; cidade?: string; estado?: string; referencia?: string;
};

export type PdvPedidoEnvio = {
  chave: string;
  terminalId: string;
  numero: string;
  vendidoEm: string;
  clienteId: string;
  /** Derivado dos itens: ENTREGA se algum item é entregue. */
  entrega: "RETIRADA" | "ENTREGA";
  /** Frete cobrado, em R$ (só com item para entrega). */
  frete?: number;
  tipoFrete?: PdvTipoFrete | null; transportadora?: string | null;
  /** CPF/CNPJ só para a nota, sem cadastrar (consumidor final). */
  cpfNota?: string | null;
  /** Desconto no pedido inteiro, em R$ (o de cada produto vai em `itens`). */
  desconto: number;
  /** Parte paga com crédito do cliente; o caixa confere o saldo e abate. */
  credito: number;
  /** Forma do restante (null = a prazo ou tudo no crédito). */
  forma: string | null;
  prazo: boolean;
  /** "Deseja faturar?" false = vai para a fila do caixa (que fatura ou recebe). Ausente = fatura. */
  faturar?: boolean;
  /** Condição escolhida na pré-venda (null = a padrão do balcão). */
  condicaoId?: string | null;
  /** A prazo: documento da venda (à vista, o caixa escolhe). */
  documentoFiscal?: DocumentoFiscal | null;
  observacoes: string | null;
  endereco?: PdvEndereco | null;
  /** Vendedor que fez a venda (cadastro Vendedor). */
  vendedorId?: string | null;
  /** Quem está comprando/retirando pelo cliente (texto livre; a tela não pede mais). */
  comprador?: string | null;
  /** Tabela de preço usada no pedido; ausente = a padrão do balcão, null = cadastro. */
  tabelaPrecoId?: string | null;
  /** Presente quando o pagamento já foi recebido no aparelho. */
  recebimento?: PdvRecebimento;
  /** Conversa do WhatsApp de onde o pedido saiu (PDV › WhatsApp). */
  waConversaId?: string | null;
  itens: { itemId: string; quantidade: number; precoUnitario: number; descontoPct: number; /** só neste produto, em R$ */ desconto: number; saida?: PdvSaida; /** Retira: quanto sai agora (minuta de retirada); ausente = tudo. */ liberar?: number | null;
    /** Observação só deste item (sai na impressão). */ observacao?: string }[];
};

export type PdvPedidoLocal = {
  chave: string;
  situacao: "PENDENTE" | "ERRO" | "ENVIADO";
  envio: PdvPedidoEnvio;
  print: PedidoPrintData;
  clienteNome: string;
  total: number;
  /** Quem vendeu: outro aparelho pode levar o pedido ao ERP. */
  emitidoPor?: { id: string; nome: string };
  numeroErp?: string;
  /** id do PedidoVenda no ERP (para emitir a nota no Fiscal). */
  idErp?: string;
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

/** Pedido na fila do caixa, com o bastante para cobrar e imprimir. */
export type PdvPedidoFila = {
  id: string; numero: string; pdvNumero: string | null; emitidoEm: string;
  /** ausente = guardado por uma versão anterior */ clienteId?: string; frete?: number; cpfNota?: string | null;
  clienteNome: string; total: number; credito: number; forma: string | null; condicao: string | null; prazo: boolean;
  entrega: "RETIRADA" | "ENTREGA"; observacoes: string | null;
  /** Já recebido num aparelho, mas o ERP recusou: só a tela Caixa do ERP resolve. */
  conferir: boolean;
  /** Aparelho que fez o pedido, quando ele veio pela rede da loja. */
  feitoEm?: string;
  itens: { itemId: string; codigo: string; descricao: string; un: string; quantidade: number; precoUnitario: number; valorDesconto: number; valorTotal: number; saida?: PdvSaida; liberar?: number | null }[];
};

/** Pagamento de um pedido que já estava no ERP, recebido neste aparelho. */
export type PdvRecebimentoLocal = {
  pedidoId: string; chave: string; terminalId: string;
  situacao: "PENDENTE" | "ENVIADO";
  pedido: PdvPedidoFila; recebimento: PdvRecebimento; credito: number; print: PedidoPrintData;
  conferir?: string; erro?: string; enviadoEm?: string;
  /** id do pedido no ERP, depois de enviado. */
  idErp?: string;
  /** Pedido que veio pela rede da loja: quem recebeu também o envia ao ERP. */
  origem?: PdvOrigemRede;
};

export type PdvCentralDados = { lojaId: string; loja: string; chave: string; computador: string; enderecos: string[] };
/** O que basta para pôr no ERP um pedido feito em outro aparelho. */
export type PdvOrigemRede = { envio: PdvPedidoEnvio; clienteNovo: PdvClienteNovo["dados"] | null; emitidoPor: { id: string; nome: string } | null };

export type PdvClienteNovo = {
  id: string; criadoEm: string;
  dados: {
    nome: string; cpfCnpj: string; telefone: string; logradouro: string; numero: string; bairro: string; cidade: string; estado: string;
    // Cadastro completo (dez/2026). Opcionais: cadastros antigos guardados no aparelho não têm.
    tipoPessoa?: "FISICA" | "JURIDICA"; nomeFantasia?: string; ie?: string; email?: string; celular?: string;
    cep?: string; complemento?: string; observacoes?: string;
    /** Tabela de preço do PDV: revendedor ou consumidor (com CIF/FOB). */
    tipoCliente?: "CONSUMIDOR" | "REVENDEDOR";
  };
};

export type PdvSituacao = "RECEBIDO" | "A_RECEBER" | "A_PRAZO" | "CONFERIR" | "CANCELADO";
/** Pedido dos últimos dias, guardado para as telas funcionarem sem internet. */
export type PdvPedidoHist = {
  id: string; numero: string; pdvNumero: string | null; dia: string; hora: string; total: number;
  clienteId: string; cliente: string; forma: string | null; vendedor: string | null;
  entrega: "Retirada" | "Entregue" | "Entregar"; entregue: boolean; situacao: PdvSituacao; whatsapp: boolean;
  /** Saiu do balcão ou foi recebido num caixa do PDV (conta no Resumo da loja). */
  pdv: boolean; balcao: boolean;
  pagoDia: string | null; pagos: [forma: string, valor: number][];
  itens: [itemId: string, quantidade: number, valor: number][];
  /** Em aberto (pode alterar), faturado ou cancelado. */
  status?: StatusPdv;
};
export type PdvHistorico = {
  geradoEm: string; desde: string; pedidos: PdvPedidoHist[];
  /** Totais de cada cliente que já comprou ou deve. */
  clientes: Record<string, { compras: number; total: number; ultima: string | null; aberto: number; vencido: number }>;
};

/** O que foi lançado na tela do pedido, para reabrir o orçamento (preços reconferidos ao abrir). */
export type PdvRascunho = {
  linhas: { produtoId: string; qtd: string; unidade: number; desc?: string; descPct?: boolean; descPorUn?: boolean; preco?: number; saida: PdvSaida; obs?: string }[];
  clienteId: string; vendedorId: string; tabelaId: string; condicaoId: string | null; forma: string;
  freteTxt: string; cpfTxt: string; descTxt: string; descPct: boolean; obs: string; endereco: PdvEndereco;
  /** Aba Transporte ("" = automático pelo que vai para entrega). */
  tipoFrete?: PdvTipoFrete | ""; transportadora?: string;
};

/** Orçamento do PDV: rascunho com validade, guardado no aparelho até virar pedido. */
export type PdvOrcamentoLocal = {
  chave: string;
  numero: string;
  criadoEm: string;
  /** "YYYY-MM-DD" (horário de Brasília). */
  validoAte: string;
  clienteId: string;
  clienteNome: string;
  total: number;
  rascunho: PdvRascunho;
  print: PedidoPrintData;
  /** Virou pedido: número do balcão e quando. */
  pedidoNumero?: string;
  convertidoEm?: string;
  /** Compartilhado na loja: última mudança, se já foi ao ERP, excluído (aguardando envio) e quem fez. */
  atualizadoEm?: string; enviado?: boolean; excluido?: boolean; criadoPor?: string;
};

/** Pedido do ERP aberto no PDV (GET /api/pdv/pedidos/[id]): detalhe e, em aberto, para alterar. */
export type PdvPedidoErp = {
  id: string; numero: string; pdvNumero: string | null; status: StatusPdv; criadoPor: string | null; criadoEm: string;
  prazo: boolean; situacaoFinanceira: string; print: PedidoPrintData;
  /** Saída de cada item, na ordem de print.itens (ausente = versão anterior do servidor). */
  saidas?: { id: string; saida: PdvSaida; emMinuta: boolean; entregue?: number }[];
  podeTrocarSaida?: boolean;
  /** O que este usuário pode fazer com o pedido agora, e por que não. */
  permitido?: { alterar: boolean; cancelar: boolean; porque: string | null; nota: { id: string; numero: number } | null; pago: number; entregue: "NADA" | "PARTE" | "TUDO"; naRua: boolean; carregando: boolean };
  eventos?: EventoDoPedido[]; documento?: string | null; documentoFiscal?: DocumentoFiscal | null; cobrarNaEntrega?: boolean;
  rascunho: {
    clienteId: string; vendedorId: string | null; tabelaPrecoId: string | null; condicaoId: string | null; forma: string;
    frete: number; cpfNota: string; comprador: string; desconto: number; observacoes: string; endereco: PdvEndereco;
    tipoFrete: PdvTipoFrete | null; transportadora: string;
    itens: { itemId: string; quantidade: number; precoUnitario: number; descontoPct: number; desconto: number; saida: PdvSaida; observacao: string }[];
  };
};

/** Consulta do cliente na tela do pedido (online). */
export type PdvConsultaCliente = {
  aberto: number; vencido: number;
  titulos: { numero: string; pedido: string | null; vencimento: string | null; saldo: number; vencido: boolean }[];
  pedidos: { numero: string; data: string; total: number; forma: string | null; itens: number }[];
};
/** Últimas vendas de um produto: deste cliente e da loja. Preços por unidade base. */
export type PdvConsultaProduto = {
  doCliente: PdvVendaDoProduto[]; daLoja: PdvVendaDoProduto[];
};
export type PdvVendaDoProduto = { numero: string; data: string; cliente: string; quantidade: number; preco: number; liquido: number };
