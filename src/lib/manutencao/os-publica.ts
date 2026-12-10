// ─────────────────────────────────────────────────────────────────────────────
// Página PÚBLICA da OS (/os/<linkToken>) — o link que vai por WhatsApp para os
// mecânicos (muitos sem login no ERP): o que fazer, onde, quando, as atividades
// (checklist) com seus itens e quem está escalado. Enquanto a OS não foi
// encerrada, o mecânico também PREENCHE por aqui (horas, checklist, falha e
// encerrar) — ver `execucao` abaixo e a rota POST /api/publico/os/[token].
//
// Sem sessão não há escopo de empresa: TUDO aqui usa `prismaSemEscopo` e filtra
// SEMPRE pela OS do token (e pela empresa dela). Nada de custos nem valores; de
// pessoas, só o primeiro nome. OS concluída/cancelada há mais de 30 dias → link
// expirado (null), assim como token inexistente.
// ─────────────────────────────────────────────────────────────────────────────
import { randomBytes } from "crypto";
import { prismaSemEscopo } from "@/lib/prisma";
import { STATUS_OS_PUBLICO } from "@/lib/manutencao/publico";
import { pendenciasEncerramento } from "@/lib/manutencao/ordem";

const DIA = 86_400_000;
/** Dias que o link continua valendo depois de a OS ser concluída/cancelada. */
export const VALIDADE_LINK_FECHADA_DIAS = 30;

export const STATUS_OS_PUBLICO_TODOS: Record<string, string> = {
  ...STATUS_OS_PUBLICO,
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};

export const TIPO_RESPOSTA_PUBLICO: Record<string, string> = {
  NENHUMA: "Serviço",
  OK_NOK: "Checklist · OK / Não OK",
  NUMERO: "Medição",
  TEXTO: "Anotação",
};

/** Código novo do link da OS: 32 hex aleatórios (trocar invalida o link antigo). */
export function novoLinkToken(): string {
  return randomBytes(16).toString("hex");
}

const primeiroNome = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] || null;
/** "JOÃO PEREIRA DA SILVA" → "João S." — distingue homônimos sem expor o nome inteiro. */
export function nomeCurto(n: string | null | undefined): string {
  const partes = (n ?? "").trim().split(/\s+/).filter(Boolean);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  if (!partes.length) return "";
  const ult = partes.length > 1 ? partes[partes.length - 1] : "";
  return ult ? `${cap(partes[0])} ${ult.charAt(0).toUpperCase()}.` : cap(partes[0]);
}
/** Status em que o mecânico ainda pode preencher pelo link. */
export const STATUS_PREENCHIVEL = ["ABERTA", "PLANEJADA", "EM_EXECUCAO", "PAUSADA", "AGUARDANDO_MATERIAL", "AGUARDANDO_TERCEIRO"];
const num = (v: unknown) => (v == null ? null : Number(v));

export type ItemOSPublico = {
  id: string; descricao: string; codigo: string | null; quantidade: number; unidade: string | null;
  /** PREVISTO (kit/planejado no ERP) | INFORMADO (mecânico informou pelo link) | LEGADO. */
  origem: string;
  /** Quem informou (nome curto) — só origem INFORMADO. */
  informadoPor: string | null;
};

export type DadosOSPublica = {
  id: string;
  empresa: string;
  numero: string;
  tipoSigla: string;
  tipoNome: string;
  prioridade: string;
  status: string;
  statusLabel: string;
  descricao: string;
  abertaEm: string;
  programadaPara: string | null;
  prazo: string | null;
  atrasada: boolean;
  horasEstimadas: number | null;
  exigeParada: boolean;
  paradaDesde: string | null;
  fechadaEm: string | null;
  ativo: { tag: string; nome: string; caminho: string[]; localizacao: string | null; parado: boolean; qrToken: string | null } | null;
  localTexto: string | null;
  atividades: {
    id: string; seq: number; descricao: string; tipoResposta: string; tipoLabel: string;
    faixaMin: number | null; faixaMax: number | null; feita: boolean; resposta: string | null; conforme: boolean | null;
    itens: ItemOSPublico[];
    /** Linha de falha: "sintoma → causa". */
    falha: string | null;
  }[];
  itensGerais: ItemOSPublico[];
  /** Ativos além do principal. */
  ativosExtras: { tag: string; nome: string; localizacao: string | null; qrToken: string | null }[];
  equipe: { nome: string; membros: string[] } | null;
  responsavel: string | null;
  /** Executantes além do responsável (nome curto). */
  executantes: string[];
  /** Documentos/registros anexados (fotos, PDFs). */
  anexos: { id: string; nome: string; tipo: string; tamanho: number; autor: string; colaboradorId: string | null; criadoEm: string }[];
  /** "Serviço executado" de cada executante. */
  relatos: { executanteId: string | null; nome: string; texto: string; atualizadoEm: string }[];
  /** Preenchimento pelo link (null = OS encerrada/concluída/cancelada → só leitura). */
  execucao: {
    /** Quem pode se identificar: responsável + equipe (+ quem já apontou). */
    executantes: { id: string; nome: string }[];
    apontamentos: { id: string; executanteId: string | null; nome: string; inicio: string; fim: string | null; observacao: string | null }[];
    /** Tipo conta como falha → precisa de ao menos um registro com sintoma e causa. */
    exigeFalha: boolean;
    /** Já há linha com sintoma E causa (o que a regra de encerramento pede). */
    falhaRegistrada: boolean;
    sintomas: { id: string; descricao: string }[];
    causas: { id: string; descricao: string }[];
    observacaoTecnica: string | null;
    /** O que ainda impede encerrar (mesma regra da tela interna). */
    pendencias: string[];
  } | null;
};

/** OS do token (id + empresa) — null se o formato não bate ou não existe. */
export async function ordemPorLinkToken(token: string) {
  if (!/^[0-9a-f]{32}$/i.test(token)) return null;
  return prismaSemEscopo.manutOrdem.findUnique({
    where: { linkToken: token.toLowerCase() },
    select: { id: true, empresaId: true, numero: true },
  });
}

/** Tudo o que a página pública da OS mostra. null = link inválido ou expirado. */
export async function dadosOSPublica(token: string): Promise<DadosOSPublica | null> {
  const base = await ordemPorLinkToken(token);
  if (!base) return null;
  const db = prismaSemEscopo;
  const { id, empresaId } = base;

  const [o, empresa] = await Promise.all([
    db.manutOrdem.findFirst({
      where: { id, empresaId },
      select: {
        id: true, numero: true, prioridade: true, status: true, descricao: true, createdAt: true, updatedAt: true,
        programadaPara: true, prazo: true, horasEstimadas: true, exigeParada: true, paradaInicio: true, paradaFim: true,
        concluidaEm: true, canceladaEm: true, localTexto: true, responsavelId: true, observacaoTecnica: true,
        tipo: { select: { sigla: true, nome: true, contaComoFalha: true } },
        ativo: { select: { tag: true, nome: true, paiId: true, localizacao: true, status: true, qrToken: true, ativo: true } },
        equipe: { select: { nome: true, membros: { select: { colaborador: { select: { id: true, nome: true, ativo: true } } } } } },
        responsavel: { select: { nome: true } },
        ativosExtras: { orderBy: { createdAt: "asc" }, select: { ativo: { select: { tag: true, nome: true, localizacao: true, qrToken: true, ativo: true } } } },
        executantes: { orderBy: { createdAt: "asc" }, select: { colaborador: { select: { nome: true, ativo: true } } } },
        relatos: { orderBy: { updatedAt: "asc" }, select: { colaboradorId: true, nome: true, texto: true, updatedAt: true, colaborador: { select: { nome: true } } } },
        anexos: { orderBy: { createdAt: "asc" }, select: { id: true, nome: true, tipo: true, tamanho: true, criadoPor: true, colaboradorId: true, createdAt: true, colaborador: { select: { nome: true } } } },
        servicos: {
          orderBy: { seq: "asc" },
          select: {
            id: true, seq: true, descricao: true, tipoResposta: true, faixaMin: true, faixaMax: true,
            resposta: true, conforme: true, executado: true, servico: { select: { descricao: true } },
            sintoma: { select: { descricao: true } }, causa: { select: { descricao: true } },
          },
        },
        apontamentos: {
          orderBy: { inicio: "asc" },
          select: { id: true, colaboradorId: true, nome: true, inicio: true, fim: true, observacao: true, colaborador: { select: { nome: true } } },
        },
        materiais: {
          orderBy: { descricao: "asc" },
          select: { id: true, servicoId: true, descricao: true, quantidade: true, unidade: true, origem: true, informadoPor: true, item: { select: { codigo: true, descricao: true } } },
        },
      },
    }),
    db.empresa.findUnique({ where: { id: empresaId }, select: { nomeFantasia: true, razaoSocial: true } }),
  ]);
  if (!o) return null;

  // Fechada há mais de 30 dias → o link expira.
  const fechadaEm = o.status === "CONCLUIDA" ? (o.concluidaEm ?? o.updatedAt) : o.status === "CANCELADA" ? (o.canceladaEm ?? o.updatedAt) : null;
  if (fechadaEm && Date.now() - fechadaEm.getTime() > VALIDADE_LINK_FECHADA_DIAS * DIA) return null;

  // Caminho do ativo na árvore (Planta › Área › …), sempre dentro da empresa da OS.
  const caminho: string[] = [];
  let paiId = o.ativo?.paiId ?? null;
  for (let i = 0; paiId && i < 15; i++) {
    const pai = await db.manutAtivo.findFirst({ where: { id: paiId, empresaId }, select: { nome: true, paiId: true } });
    if (!pai) break;
    caminho.unshift(pai.nome);
    paiId = pai.paiId;
  }

  const item = (m: (typeof o.materiais)[number]): ItemOSPublico => ({
    id: m.id, descricao: m.item?.descricao || m.descricao, codigo: m.item?.codigo ?? null, quantidade: Number(m.quantidade), unidade: m.unidade,
    origem: m.origem, informadoPor: m.informadoPor ? nomeCurto(m.informadoPor.replace(/ \(link\)$/, "")) : null,
  });
  const fechadaOuEncerrada = ["ENCERRADA", "CONCLUIDA", "CANCELADA"].includes(o.status);
  const execucao = STATUS_PREENCHIVEL.includes(o.status) ? await montarExecucao(o) : null;
  // Atrasada: prazo (ou programação) já passou e a OS ainda não foi executada.
  const ref = o.prazo ?? o.programadaPara;
  const atrasada = !fechadaOuEncerrada && !!ref && ref.getTime() < Date.now();

  return {
    id: o.id,
    empresa: empresa?.nomeFantasia || empresa?.razaoSocial || "",
    numero: o.numero,
    tipoSigla: o.tipo.sigla,
    tipoNome: o.tipo.nome,
    prioridade: o.prioridade,
    status: o.status,
    statusLabel: STATUS_OS_PUBLICO_TODOS[o.status] ?? o.status,
    descricao: o.descricao,
    abertaEm: o.createdAt.toISOString(),
    programadaPara: o.programadaPara?.toISOString() ?? null,
    prazo: o.prazo?.toISOString() ?? null,
    atrasada,
    horasEstimadas: num(o.horasEstimadas),
    exigeParada: o.exigeParada,
    paradaDesde: o.paradaInicio && !o.paradaFim ? o.paradaInicio.toISOString() : null,
    fechadaEm: fechadaEm?.toISOString() ?? null,
    ativo: o.ativo ? {
      tag: o.ativo.tag, nome: o.ativo.nome, caminho, localizacao: o.ativo.localizacao, parado: o.ativo.status === "PARADO",
      // link para a ficha pública só se a etiqueta do ativo estiver valendo
      qrToken: o.ativo.ativo ? o.ativo.qrToken : null,
    } : null,
    localTexto: o.localTexto,
    atividades: o.servicos.map((s) => ({
      id: s.id,
      seq: s.seq,
      descricao: s.descricao || s.servico?.descricao || "",
      tipoResposta: s.tipoResposta,
      tipoLabel: TIPO_RESPOSTA_PUBLICO[s.tipoResposta] ?? s.tipoResposta,
      faixaMin: num(s.faixaMin), faixaMax: num(s.faixaMax),
      feita: s.tipoResposta === "NENHUMA" ? s.executado : !!s.resposta,
      resposta: s.resposta, conforme: s.conforme,
      itens: o.materiais.filter((m) => m.servicoId === s.id).map(item),
      falha: s.sintoma || s.causa ? [s.sintoma?.descricao, s.causa?.descricao].filter(Boolean).join(" → ") : null,
    })),
    itensGerais: o.materiais.filter((m) => !m.servicoId || !o.servicos.some((s) => s.id === m.servicoId)).map(item),
    equipe: o.equipe ? {
      nome: o.equipe.nome,
      membros: o.equipe.membros.filter((m) => m.colaborador.ativo).map((m) => primeiroNome(m.colaborador.nome)).filter((n): n is string => !!n),
    } : null,
    responsavel: primeiroNome(o.responsavel?.nome),
    ativosExtras: o.ativosExtras.map(({ ativo: a }) => ({ tag: a.tag, nome: a.nome, localizacao: a.localizacao, qrToken: a.ativo ? a.qrToken : null })),
    executantes: o.executantes.filter((e) => e.colaborador.ativo).map((e) => nomeCurto(e.colaborador.nome)),
    anexos: o.anexos.map((a) => ({
      id: a.id, nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, colaboradorId: a.colaboradorId, criadoEm: a.createdAt.toISOString(),
      autor: nomeCurto(a.colaborador?.nome ?? (a.criadoPor ?? "").replace(/ \(link\)$/, "")),
    })),
    relatos: o.relatos.map((r) => ({ executanteId: r.colaboradorId, nome: nomeCurto(r.colaborador?.nome ?? r.nome), texto: r.texto, atualizadoEm: r.updatedAt.toISOString() })),
    execucao,
  };

  async function montarExecucao(ord: NonNullable<typeof o>): Promise<NonNullable<DadosOSPublica["execucao"]>> {
    const [executantes, catalogo, pendencias] = await Promise.all([
      executantesDaOrdem(ord.id),
      ord.tipo.contaComoFalha
        ? db.manutCatalogo.findMany({ where: { ativo: true, tipo: { in: ["SINTOMA", "CAUSA"] } }, select: { id: true, tipo: true, descricao: true }, orderBy: { descricao: "asc" } })
        : Promise.resolve([]),
      pendenciasEncerramento(ord.id, db),
    ]);
    return {
      executantes,
      apontamentos: ord.apontamentos.map((a) => ({
        id: a.id, executanteId: a.colaboradorId, nome: nomeCurto(a.colaborador?.nome ?? a.nome),
        inicio: a.inicio.toISOString(), fim: a.fim?.toISOString() ?? null, observacao: a.observacao,
      })),
      exigeFalha: ord.tipo.contaComoFalha,
      falhaRegistrada: ord.servicos.some((s) => s.sintoma && s.causa),
      sintomas: catalogo.filter((c) => c.tipo === "SINTOMA").map(({ id, descricao }) => ({ id, descricao })),
      causas: catalogo.filter((c) => c.tipo === "CAUSA").map(({ id, descricao }) => ({ id, descricao })),
      observacaoTecnica: ord.observacaoTecnica,
      pendencias,
    };
  }
}

/**
 * Quem pode se identificar no link da OS: responsável + executantes + integrantes
 * ativos da equipe + quem já tem apontamento nela. É também a lista que a rota POST aceita.
 */
export async function executantesDaOrdem(ordemId: string): Promise<{ id: string; nome: string }[]> {
  const o = await prismaSemEscopo.manutOrdem.findUnique({
    where: { id: ordemId },
    select: {
      responsavel: { select: { id: true, nome: true, ativo: true } },
      executantes: { select: { colaborador: { select: { id: true, nome: true, ativo: true } } } },
      equipe: { select: { membros: { select: { colaborador: { select: { id: true, nome: true, ativo: true } } } } } },
      apontamentos: { select: { colaborador: { select: { id: true, nome: true, ativo: true } } } },
    },
  });
  if (!o) return [];
  const todos = [o.responsavel, ...o.executantes.map((e) => e.colaborador), ...(o.equipe?.membros.map((m) => m.colaborador) ?? []), ...o.apontamentos.map((a) => a.colaborador)];
  const porId = new Map<string, { id: string; nome: string }>();
  for (const c of todos) if (c && c.ativo && !porId.has(c.id)) porId.set(c.id, { id: c.id, nome: nomeCurto(c.nome) });
  return Array.from(porId.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Folha A4 da OS para a impressão pelo link (/os/<token>/imprimir) — mesmo formato
 * da impressão do ERP (components/manutencao/FolhaOS), SEM custos/valores e sem
 * fornecedor. Mesma validade do link (fechada há > 30 dias → null).
 */
export async function folhaOSPublica(token: string): Promise<{ os: import("@/components/manutencao/FolhaOS").FolhaOSDados; empresa: string } | null> {
  const base = await ordemPorLinkToken(token);
  if (!base) return null;
  const db = prismaSemEscopo;
  const o = await db.manutOrdem.findFirst({
    where: { id: base.id, empresaId: base.empresaId },
    include: {
      ativo: { select: { tag: true, nome: true, localizacao: true } },
      tipo: { select: { sigla: true, nome: true } },
      plano: { select: { codigo: true, nome: true } },
      equipe: { select: { nome: true } },
      responsavel: { select: { nome: true } },
      centroCusto: { select: { codigo: true, nome: true } },
      servicos: { orderBy: { seq: "asc" }, include: { servico: { select: { descricao: true } } } },
      materiais: { orderBy: { descricao: "asc" }, include: { item: { select: { codigo: true } } } },
      apontamentos: { orderBy: { inicio: "asc" } },
      terceiros: { select: { id: true, descricao: true } },
      solicitacoes: { orderBy: { createdAt: "asc" }, select: { numero: true, solicitanteNome: true } },
      tarefa: { select: { titulo: true, projeto: { select: { nome: true } } } },
      ativosExtras: { orderBy: { createdAt: "asc" }, select: { ativo: { select: { tag: true, nome: true, localizacao: true } } } },
      executantes: { orderBy: { createdAt: "asc" }, select: { colaborador: { select: { nome: true } } } },
      relatos: { orderBy: { updatedAt: "asc" }, select: { nome: true, texto: true, updatedAt: true, colaborador: { select: { nome: true } } } },
      empresa: { select: { nomeFantasia: true, razaoSocial: true } },
    },
  });
  if (!o) return null;
  const fechadaEm = o.status === "CONCLUIDA" ? (o.concluidaEm ?? o.updatedAt) : o.status === "CANCELADA" ? (o.canceladaEm ?? o.updatedAt) : null;
  if (fechadaEm && Date.now() - fechadaEm.getTime() > VALIDADE_LINK_FECHADA_DIAS * DIA) return null;
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  const dec = (v: unknown) => (v == null ? null : String(v));
  return {
    empresa: o.empresa.nomeFantasia || o.empresa.razaoSocial || "",
    os: {
      id: o.id, numero: o.numero, status: o.status, prioridade: o.prioridade, descricao: o.descricao,
      createdAt: o.createdAt.toISOString(), criadoPor: null,
      programadaPara: iso(o.programadaPara), prazo: iso(o.prazo), horasEstimadas: dec(o.horasEstimadas), exigeParada: o.exigeParada,
      iniciadaEm: iso(o.iniciadaEm), encerradaEm: iso(o.encerradaEm), encerradaPor: o.encerradaPor, concluidaEm: iso(o.concluidaEm), concluidaPor: o.concluidaPor,
      paradaInicio: iso(o.paradaInicio), paradaFim: iso(o.paradaFim), observacaoTecnica: o.observacaoTecnica, leituraMedidor: dec(o.leituraMedidor), localTexto: o.localTexto,
      custoMaoObra: "0", custoMaterial: "0", custoTerceiros: "0",
      ativo: o.ativo, tipo: o.tipo, plano: o.plano, equipe: o.equipe, responsavel: o.responsavel, centroCusto: o.centroCusto,
      servicos: o.servicos.map((s) => ({
        id: s.id, seq: s.seq, descricao: s.descricao, tipoResposta: s.tipoResposta, faixaMin: dec(s.faixaMin), faixaMax: dec(s.faixaMax),
        resposta: s.resposta, conforme: s.conforme, executado: s.executado, tempoHoras: dec(s.tempoHoras), servico: s.servico,
      })),
      materiais: o.materiais.map((m) => ({
        id: m.id, servicoId: m.servicoId, descricao: m.descricao, quantidade: String(m.quantidade), unidade: m.unidade, valorTotal: "0", origem: m.origem, item: m.item,
      })),
      apontamentos: o.apontamentos.map((a) => ({ id: a.id, nome: a.nome, inicio: a.inicio.toISOString(), fim: iso(a.fim), observacao: a.observacao })),
      terceiros: o.terceiros.map((t) => ({ id: t.id, descricao: t.descricao, valor: "0", fornecedor: null })),
      solicitacoes: o.solicitacoes,
      tarefa: o.tarefa,
      ativosExtras: o.ativosExtras,
      executantes: o.executantes,
      relatos: o.relatos.map((r) => ({ nome: r.nome, texto: r.texto, updatedAt: r.updatedAt.toISOString(), colaborador: r.colaborador })),
    },
  };
}
