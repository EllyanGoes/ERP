// ─────────────────────────────────────────────────────────────────────────────
// Processo de compras: SC → CT → PC → DE vistos como UM processo só.
//
// A fase é sempre DERIVADA dos documentos, nunca gravada: o processo anda quando
// o próximo documento nasce ou o atual é concluído. Na rara divisão (uma SC com
// dois pedidos), o processo fica na fase MENOS avançada que ainda tem trabalho.
// ─────────────────────────────────────────────────────────────────────────────

export type EtapaCompra = "solicitacao" | "cotacao" | "pedido" | "entrada";

export const SC_ATIVAS = [
  "RASCUNHO", "AGUARDANDO_APROVACAO", "APROVADA", "EM_COTACAO", "EM_PEDIDO", "PARCIALMENTE_ATENDIDA",
] as const;

type ComStatus = { status: string };

/**
 * Compra só CONCLUI com o Documento de Entrada concluído E com o arquivo da
 * nota (XML da NF-e ou foto/scan do comprovante) — decisão do dono 03/12/2026,
 * valendo a partir da entrada em vigor do comprovante obrigatório (commit
 * d26ae30e). Compras anteriores seguem como estavam.
 */
export const EXIGE_ARQUIVO_DESDE = new Date("2026-12-03T14:45:28Z"); // 03/12/2026 11:45 (Brasília)
export const exigeArquivo = (data: Date | string | null | undefined) =>
  !!data && new Date(data).getTime() >= EXIGE_ARQUIVO_DESDE.getTime();

/** Entrada: `semArquivo` = concluída depois do corte sem XML nem anexo (a compra não conclui). */
type ComStatusEntrada = ComStatus & { semArquivo?: boolean };
/** Pedido: `exigeEntrada` = "Recebido" depois do corte — sem DE, a compra não conclui. */
type ComStatusPedido = ComStatus & { entrada: ComStatusEntrada | null; exigeEntrada?: boolean };

export type DocumentosDoProcesso = {
  sc: ComStatus | null;
  cotacoes: ComStatus[];
  pedidos: ComStatusPedido[];
  entradasAvulsas: ComStatusEntrada[];
};

/** XML da NF-e (chave de 44 dígitos) — dispensa o comprovante. */
export const chaveNfeValida = (c: string | null | undefined) => (c ?? "").replace(/\D/g, "").length === 44;

/**
 * A entrada tem o arquivo da nota? XML (chave no DE, ou NF do radar no pedido)
 * ou anexo (comprovante no DE, ou anexo da NF no pedido). Mesma regra de
 * lib/comprovante-entrada para concluir o DE.
 */
export function entradaTemArquivo(d: {
  chaveNFe: string | null; anexos: number;
  pedido?: { nfOrigem: string | null; nfChave: string | null; nfAnexoUrl: string | null } | null;
}): boolean {
  const pc = d.pedido;
  const temXml = chaveNfeValida(d.chaveNFe) || (!!pc && pc.nfOrigem !== "PAPEL" && chaveNfeValida(pc.nfChave));
  return temXml || d.anexos > 0 || !!pc?.nfAnexoUrl;
}

export const cotacaoAberta = (c: ComStatus) => c.status !== "CONCLUIDA" && c.status !== "CANCELADA";
export const entradaAberta = (e: ComStatusEntrada) => e.status !== "CONCLUIDA" || e.semArquivo === true;
export const pedidoVivo = (p: ComStatus) => p.status !== "CANCELADO";
/** Pedido vivo aguardando o documento de entrada (o DE nasce no recebimento). */
export const pedidoAberto = (p: ComStatusPedido) =>
  pedidoVivo(p) && !p.entrada && (p.status !== "RECEBIDO" || p.exigeEntrada === true);

export function faseDoProcesso(d: DocumentosDoProcesso): { etapa: EtapaCompra; concluido: boolean } {
  const vivos = d.pedidos.filter(pedidoVivo);
  const entradas = [
    ...vivos.flatMap((p) => (p.entrada ? [p.entrada] : [])),
    ...d.entradasAvulsas,
  ];

  if (d.cotacoes.some(cotacaoAberta)) return { etapa: "cotacao", concluido: false };
  if (vivos.some(pedidoAberto)) return { etapa: "pedido", concluido: false };
  if (entradas.some(entradaAberta)) return { etapa: "entrada", concluido: false };

  // Nada aberto adiante: a SC volta a ser o trabalho se nenhum pedido vivo chegou
  // a existir, ou se foi atendida em parte e ainda não houve entrada. Com entrada
  // concluída a compra está CONCLUÍDA mesmo que a SC tenha sobra (decisão do dono
  // 27/11: "já teve DE" = concluído; item que sobrou vira nova solicitação).
  const scAtiva = !!d.sc && (SC_ATIVAS as readonly string[]).includes(d.sc.status);
  if ((d.sc?.status === "PARCIALMENTE_ATENDIDA" && entradas.length === 0) || (scAtiva && vivos.length === 0 && entradas.length === 0)) {
    return { etapa: "solicitacao", concluido: false };
  }

  const etapa: EtapaCompra =
    entradas.length > 0 ? "entrada" : vivos.length > 0 ? "pedido" : d.cotacoes.length > 0 ? "cotacao" : "solicitacao";
  return { etapa, concluido: true };
}

// ── Colunas do quadro: uma por etapa, concluídos à parte ──────────────────────
// A contagem de cada coluna responde "quantos processos estão nesta etapa".
// "montagem" = Solicitação (SC a cotar); "cotacao" = Em cotação (comprador
// juntando propostas). Separadas em 04/12/2026: a Nova solicitação grava só a SC
// e a cotação nasce quando o comprador a inicia.
export type ColunaCompra = "montagem" | "cotacao" | "aprovacao" | "entrega" | "conferencia" | "concluido";

export const ORDEM_COLUNAS: ColunaCompra[] = ["montagem", "cotacao", "aprovacao", "entrega", "conferencia", "concluido"];
const NOME_COLUNA: Record<ColunaCompra, string> = {
  montagem: "Solicitação de Compras", cotacao: "Em cotação", aprovacao: "Aguardando Aprovação", entrega: "Pedido de Compras",
  conferencia: "Documento de Entrada", concluido: "Concluído",
};

export function colunaDoDocumento(etapa: EtapaCompra, status: string): Exclude<ColunaCompra, "concluido"> {
  if (etapa === "entrada") return "conferencia";
  if (etapa === "solicitacao") return "montagem";
  if (status === "AGUARDANDO_APROVACAO") return "aprovacao";
  if (etapa === "cotacao") return "cotacao";
  return "entrega";
}

/** Compra concluída sai das etapas e vai para a coluna Concluído. */
export const colunaDoCartao = (etapa: EtapaCompra, status: string, concluido: boolean): ColunaCompra =>
  concluido ? "concluido" : colunaDoDocumento(etapa, status);

/**
 * Desde quando o documento está na coluna atual. Só a última mudança de COLUNA
 * conta: PENDENTE → EM_ANALISE não zera o tempo de "Em montagem". Logs em ordem
 * cronológica; sem transição registrada, vale a criação do documento.
 */
export function entradaNaColuna(
  etapa: EtapaCompra,
  criadoEm: Date,
  logs: { statusDe: string | null; statusPara: string; criadoEm: Date }[],
): Date {
  if (logs.length === 0) return criadoEm;
  const atual = colunaDoDocumento(etapa, logs[logs.length - 1].statusPara);
  for (let i = logs.length - 1; i >= 0; i--) {
    const { statusDe } = logs[i];
    if (statusDe != null && colunaDoDocumento(etapa, statusDe) !== atual) return logs[i].criadoEm;
  }
  return criadoEm;
}

// ── Arrastar o cartão para a próxima coluna ───────────────────────────────────
// Arrastar nunca cria nem aprova nada: só leva ao lugar da próxima ação.
export type ResultadoArraste = { href: string; aviso?: string; acao?: string } | { erro: string } | null;

export function destinoDoArraste(
  c: { etapa: EtapaCompra; coluna: ColunaCompra; concluido: boolean; status: string; atual: { id: string } },
  para: ColunaCompra,
): ResultadoArraste {
  if (para === c.coluna) return null;
  if (c.concluido) return { erro: "Esta compra já foi concluída." };

  const de = ORDEM_COLUNAS.indexOf(c.coluna);
  const ate = ORDEM_COLUNAS.indexOf(para);
  if (ate < de) return { erro: "O cartão só avança. Para voltar, ajuste ou cancele o documento atual." };
  if (ate > de + 1) return { erro: `Passe antes por ${NOME_COLUNA[ORDEM_COLUNAS[de + 1]]}.` };

  const cotacao = `/suprimentos/cotacoes/${c.atual.id}`;
  const pedido = `/suprimentos/pedidos-compra/${c.atual.id}`;

  if (c.coluna === "montagem") {
    // Solicitação → Em cotação: leva ao formulário que inicia a cotação da SC.
    if (c.status !== "APROVADA") return { erro: "Só solicitação aprovada pode gerar cotação." };
    return { href: `/suprimentos/cotacoes/nova?necessidadeId=${c.atual.id}` };
  }
  if (c.coluna === "cotacao") {
    return { href: cotacao, acao: "Abrir cotação", aviso: "Registre as propostas e envie a cotação para aprovação." };
  }
  if (c.coluna === "aprovacao") {
    return c.etapa === "cotacao"
      ? { href: cotacao, acao: "Abrir cotação", aviso: "O pedido é gerado quando o aprovador aprova a cotação." }
      : { href: pedido, acao: "Abrir pedido", aviso: "O pedido editado precisa ser aprovado novamente." };
  }
  if (c.coluna === "entrega") {
    if (c.status === "RASCUNHO") {
      return { href: pedido, acao: "Abrir pedido", aviso: "Conclua o rascunho do pedido para seguir." };
    }
    return { href: `/suprimentos/conferencias/novo?pedidoId=${c.atual.id}` };
  }
  // Documento de Entrada → Concluído: a compra conclui quando a conferência é concluída.
  return {
    href: `/suprimentos/conferencias/${c.atual.id}`, acao: "Abrir documento de entrada",
    aviso: "A compra é concluída quando o documento de entrada está concluído e tem o arquivo da nota (XML ou foto/scan do comprovante, na aba Arquivos).",
  };
}

// ── Propostas da Nova compra ──────────────────────────────────────────────────
export type ItemCompra = { itemId: string; quantidade: number };
export type PropostaCompra = {
  fornecedorId: string;
  precos: Record<string, number | null>;
  frete?: number | null;
  vrDesconto?: number | null;
  condicoesPagamento?: string | null;
  prazoEntregaDias?: number | null;
};

/** Aceita "1234.5", "1234,5" e "1.234,50". Vazio ou inválido vira null. */
export function numeroDigitado(texto: string | null | undefined): number | null {
  const limpo = (texto ?? "").trim();
  if (!limpo) return null;
  const n = parseFloat(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
  return Number.isFinite(n) ? n : null;
}

/** A cotação guarda uma linha por produto: repetições na SC somam a quantidade. */
export function agruparItens(linhas: ItemCompra[]): ItemCompra[] {
  const mapa = new Map<string, number>();
  for (const l of linhas) mapa.set(l.itemId, (mapa.get(l.itemId) ?? 0) + l.quantidade);
  return Array.from(mapa, ([itemId, quantidade]) => ({ itemId, quantidade }));
}

export const propostaCompleta = (itens: ItemCompra[], p: PropostaCompra) =>
  itens.length > 0 && itens.every((i) => (p.precos[i.itemId] ?? 0) > 0);

export function subtotalDaProposta(itens: ItemCompra[], p: PropostaCompra): number {
  return itens.reduce((soma, i) => soma + (p.precos[i.itemId] ?? 0) * i.quantidade, 0);
}

export function totalDaProposta(itens: ItemCompra[], p: PropostaCompra): number {
  return Math.round((subtotalDaProposta(itens, p) - (p.vrDesconto ?? 0) + (p.frete ?? 0)) * 100) / 100;
}

/** O escolhido pelo comprador, se a proposta dele estiver completa; senão, a de menor total. */
export function vencedorDaCompra(
  itens: ItemCompra[],
  propostas: PropostaCompra[],
  escolhido?: string | null,
): string | null {
  const completas = propostas.filter((p) => propostaCompleta(itens, p));
  if (escolhido && completas.some((p) => p.fornecedorId === escolhido)) return escolhido;
  if (completas.length === 0) return null;
  return completas.reduce((melhor, p) => (totalDaProposta(itens, p) < totalDaProposta(itens, melhor) ? p : melhor)).fornecedorId;
}

/**
 * Mais de um fornecedor não é obrigatório (decisão do dono). Ao enviar para
 * aprovação, porém, nenhuma proposta pode ter preço faltando: o pedido nasce só
 * com os itens que têm preço, e um item sem preço sumiria sem aviso.
 */
export function validarPropostas(itens: ItemCompra[], propostas: PropostaCompra[], enviar: boolean): string | null {
  const ids = propostas.map((p) => p.fornecedorId);
  if (ids.some((id) => !id)) return "Selecione o fornecedor de todas as propostas";
  if (new Set(ids).size !== ids.length) return "O mesmo fornecedor foi informado em mais de uma proposta";
  if (propostas.some((p) => totalDaProposta(itens, p) < 0)) return "O desconto não pode ser maior que o valor da proposta";
  if (!enviar) return null;
  if (propostas.length === 0) return "Informe ao menos um fornecedor com preços para enviar à aprovação";
  if (propostas.some((p) => !propostaCompleta(itens, p))) {
    return "Preencha o preço de todos os itens em cada proposta, ou remova o fornecedor";
  }
  return null;
}
