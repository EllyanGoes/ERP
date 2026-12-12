// ─────────────────────────────────────────────────────────────────────────────
// Backlog por executante da Manutenção.
//
// • Link PESSOAL do mecânico (/minhas-os/<token>, sem login): as OS dele "A fazer"
//   (abertas) e "Feitas" (encerradas/concluídas nos últimos 30 dias). Tocar numa
//   OS abre a página pública da OS (/os/<linkToken>?eu=<id>), já identificado.
//   Token = "<colaboradorId>.<HMAC>" (JWT_SECRET) — sem coluna nova; vale enquanto
//   o colaborador estiver ativo. Igual ao feed da Agenda (lib/projetos.ts).
// • Visão do PCM (/pcm/relatorios, aba Backlog por executante): mesmas regras,
//   agrupado por pessoa, só da empresa ativa.
//
// "É da pessoa" = responsável ou executante da OS, integrante da equipe da OS, ou
// já apontou horas nela. Atribuída = responsável/executante/apontou; Da equipe = só pela equipe.
// Sem sessão não há escopo: tudo aqui usa prismaSemEscopo e filtra pelo colaborador.
// ─────────────────────────────────────────────────────────────────────────────
import { createHmac, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { STATUS_OS_PUBLICO_TODOS, STATUS_PREENCHIVEL, VALIDADE_LINK_FECHADA_DIAS, nomeCurto, novoLinkToken } from "@/lib/manutencao/os-publica";

const DIA = 86_400_000;
const ORDEM_PRIORIDADE: Record<string, number> = { EMERGENCIA: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 };

function assinatura(colaboradorId: string, versao = 0): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET não configurado — defina a variável de ambiente.");
  const base = versao > 0 ? `minhas-os:${colaboradorId}:v${versao}` : `minhas-os:${colaboradorId}`;
  return createHmac("sha256", secret).update(base).digest("hex").slice(0, 32);
}

/**
 * Token do link pessoal "Minhas OS" do colaborador. `versao` = Colaborador.minhasOsLinkVersao:
 * 0 mantém o formato original (<id>.<assinatura>); o PCM "gera link novo" sobe a
 * versão (<id>.<versao>.<assinatura>) e os links anteriores deixam de valer.
 */
export function tokenMinhasOS(colaboradorId: string, versao = 0): string {
  return versao > 0 ? `${colaboradorId}.${versao}.${assinatura(colaboradorId, versao)}` : `${colaboradorId}.${assinatura(colaboradorId)}`;
}

/** Colaborador e versão do token se a assinatura bate (a versão vigente é conferida no banco). */
export function lerTokenMinhasOS(token: string): { id: string; versao: number } | null {
  const m = /^([a-z0-9]{10,40})(?:\.(\d{1,6}))?\.([0-9a-f]{32})$/i.exec(token ?? "");
  if (!m) return null;
  const versao = m[2] ? Number(m[2]) : 0;
  if (m[2] && versao === 0) return null;
  const esperado = Buffer.from(assinatura(m[1], versao));
  const recebido = Buffer.from(m[3].toLowerCase());
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido) ? { id: m[1], versao } : null;
}

/**
 * Colaborador do token (null se a assinatura não bate). Só a assinatura: quem
 * precisa saber se o link ainda vale (versão) e se o celular entrou com PIN usa
 * `colaboradorDoLink` (lib/manutencao/minhas-os-acesso.ts).
 */
export function colaboradorDoTokenMinhasOS(token: string): string | null {
  return lerTokenMinhasOS(token)?.id ?? null;
}

/** Filtro "OS da pessoa": responsável, equipe ou apontamento. */
export function whereOSDoExecutante(colaboradorId: string): Prisma.ManutOrdemWhereInput {
  return {
    OR: [
      { responsavelId: colaboradorId },
      { executantes: { some: { colaboradorId } } },
      { equipe: { membros: { some: { colaboradorId } } } },
      { apontamentos: { some: { colaboradorId } } },
    ],
  };
}

export type CartaoOS = {
  id: string;
  numero: string;
  /** Página pública da OS (garantida — gerada se faltava). */
  linkToken: string;
  titulo: string;
  tipoNome: string;
  ativo: string | null;
  status: string;
  statusLabel: string;
  prioridade: string;
  programadaPara: string | null;
  prazo: string | null;
  vencida: boolean;
  /** MIM = responsável/apontou; EQUIPE = só pela equipe. */
  vinculo: "MIM" | "EQUIPE";
  /** Cronômetro dele rodando nesta OS. */
  emAndamento: boolean;
  fechadaEm: string | null;
};

const SELECT_CARTAO = {
  id: true, numero: true, linkToken: true, descricao: true, status: true, prioridade: true,
  programadaPara: true, prazo: true, responsavelId: true, encerradaEm: true, concluidaEm: true, updatedAt: true, localTexto: true,
  executantes: { select: { colaboradorId: true } },
  tipo: { select: { nome: true } },
  ativo: { select: { tag: true, nome: true } },
} satisfies Prisma.ManutOrdemSelect;

type LinhaOS = Prisma.ManutOrdemGetPayload<{ select: typeof SELECT_CARTAO }>;

/** Gera o link público das OS que ainda não têm (uma vez; depois é estável). */
async function garantirLinks(linhas: LinhaOS[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const o of linhas) {
    if (o.linkToken) { out.set(o.id, o.linkToken); continue; }
    const token = novoLinkToken();
    const r = await prismaSemEscopo.manutOrdem.updateMany({ where: { id: o.id, linkToken: null }, data: { linkToken: token } });
    if (r.count) out.set(o.id, token);
    else {
      const atual = await prismaSemEscopo.manutOrdem.findUnique({ where: { id: o.id }, select: { linkToken: true } });
      if (atual?.linkToken) out.set(o.id, atual.linkToken);
    }
  }
  return out;
}

function vencidaOS(o: { status: string; prazo: Date | null; programadaPara: Date | null }): boolean {
  if (!STATUS_PREENCHIVEL.includes(o.status)) return false;
  const ref = o.prazo ?? o.programadaPara;
  return !!ref && ref.getTime() < Date.now();
}

/** Ordem da lista "A fazer": em andamento, emergência, vencidas, prioridade, data. */
function ordenar(a: CartaoOS, b: CartaoOS): number {
  return Number(b.emAndamento) - Number(a.emAndamento)
    || Number(b.prioridade === "EMERGENCIA") - Number(a.prioridade === "EMERGENCIA")
    || Number(b.vencida) - Number(a.vencida)
    || (ORDEM_PRIORIDADE[a.prioridade] ?? 9) - (ORDEM_PRIORIDADE[b.prioridade] ?? 9)
    || (a.prazo ?? a.programadaPara ?? "9").localeCompare(b.prazo ?? b.programadaPara ?? "9");
}

async function cartoes(linhas: LinhaOS[], colaboradorId: string): Promise<CartaoOS[]> {
  if (!linhas.length) return [];
  const ids = linhas.map((o) => o.id);
  const [links, aps] = await Promise.all([
    garantirLinks(linhas),
    prismaSemEscopo.manutApontamento.findMany({ where: { ordemId: { in: ids }, colaboradorId }, select: { ordemId: true, fim: true } }),
  ]);
  const apontou = new Set(aps.map((a) => a.ordemId));
  const rodando = new Set(aps.filter((a) => !a.fim).map((a) => a.ordemId));
  return linhas.filter((o) => links.has(o.id)).map((o) => {
    const fechadaEm = o.status === "CONCLUIDA" ? (o.concluidaEm ?? o.updatedAt) : o.status === "ENCERRADA" ? (o.encerradaEm ?? o.updatedAt) : null;
    return {
      id: o.id,
      numero: o.numero,
      linkToken: links.get(o.id)!,
      titulo: o.descricao.split("\n")[0].trim() || o.tipo.nome,
      tipoNome: o.tipo.nome,
      ativo: o.ativo ? `${o.ativo.tag} · ${o.ativo.nome}` : o.localTexto,
      status: o.status,
      statusLabel: STATUS_OS_PUBLICO_TODOS[o.status] ?? o.status,
      prioridade: o.prioridade,
      programadaPara: o.programadaPara?.toISOString() ?? null,
      prazo: o.prazo?.toISOString() ?? null,
      vencida: vencidaOS(o),
      vinculo: o.responsavelId === colaboradorId || o.executantes.some((e) => e.colaboradorId === colaboradorId) || apontou.has(o.id) ? "MIM" : "EQUIPE",
      emAndamento: rodando.has(o.id),
      fechadaEm: fechadaEm?.toISOString() ?? null,
    };
  });
}

export type MinhasOS = {
  nome: string;
  aFazer: CartaoOS[];
  feitas: CartaoOS[];
};

/** Dados da página pessoal /minhas-os/<token>. null = token inválido ou colaborador inativo. */
export async function minhasOS(token: string): Promise<MinhasOS | null> {
  const colaboradorId = colaboradorDoTokenMinhasOS(token);
  if (!colaboradorId) return null;
  const colab = await prismaSemEscopo.colaborador.findUnique({ where: { id: colaboradorId }, select: { nome: true, ativo: true } });
  if (!colab?.ativo) return null;
  const dele = whereOSDoExecutante(colaboradorId);
  const [abertas, fechadas] = await Promise.all([
    prismaSemEscopo.manutOrdem.findMany({ where: { AND: [dele, { status: { in: STATUS_PREENCHIVEL } }] }, select: SELECT_CARTAO, take: 300 }),
    prismaSemEscopo.manutOrdem.findMany({
      where: {
        AND: [dele, {
          OR: [
            { status: "ENCERRADA" },
            { status: "CONCLUIDA", concluidaEm: { gte: new Date(Date.now() - VALIDADE_LINK_FECHADA_DIAS * DIA) } },
          ],
        }],
      },
      select: SELECT_CARTAO, orderBy: { updatedAt: "desc" }, take: 60,
    }),
  ]);
  const [aFazer, feitas] = await Promise.all([cartoes(abertas, colaboradorId), cartoes(fechadas, colaboradorId)]);
  return {
    nome: nomeCurto(colab.nome),
    aFazer: aFazer.sort(ordenar),
    feitas: feitas.sort((a, b) => (b.fechadaEm ?? "").localeCompare(a.fechadaEm ?? "")),
  };
}

// ── Visão do PCM ────────────────────────────────────────────────────────────

export type BacklogExecutante = {
  colaboradorId: string;
  nome: string;
  telefone: string | null;
  /** Link pessoal relativo (/minhas-os/<token>). */
  link: string;
  atribuidas: number;
  daEquipe: number;
  vencidas: number;
  emExecucao: number;
  emergencias: number;
  /** Dias da OS aberta mais antiga dele. */
  maisAntigaDias: number;
  os: { id: string; numero: string; titulo: string; status: string; prioridade: string; vencida: boolean; vinculo: "MIM" | "EQUIPE" }[];
};

/**
 * Backlog de agora (OS abertas, sem as já encerradas) por executante, da empresa
 * informada. Só aparece quem tem OS; as sem responsável/equipe vão em semExecutante.
 */
export async function backlogPorExecutante(empresaId: string): Promise<{ executantes: BacklogExecutante[]; semExecutante: number; totalAbertas: number }> {
  const db = prismaSemEscopo;
  const ordens = await db.manutOrdem.findMany({
    where: { empresaId, status: { in: STATUS_PREENCHIVEL } },
    select: {
      id: true, numero: true, descricao: true, status: true, prioridade: true, prazo: true, programadaPara: true, createdAt: true, responsavelId: true,
      executantes: { select: { colaboradorId: true } },
      tipo: { select: { nome: true } },
      equipe: { select: { membros: { select: { colaboradorId: true } } } },
      apontamentos: { where: { colaboradorId: { not: null } }, select: { colaboradorId: true } },
    },
  });
  type Acc = Omit<BacklogExecutante, "nome" | "telefone" | "link"> & { maisAntiga: number };
  const por = new Map<string, Acc>();
  let semExecutante = 0;
  for (const o of ordens) {
    const mim = new Set<string>([o.responsavelId, ...o.executantes.map((e) => e.colaboradorId), ...o.apontamentos.map((a) => a.colaboradorId)].filter((x): x is string => !!x));
    const equipe = new Set((o.equipe?.membros ?? []).map((m) => m.colaboradorId).filter((id) => !mim.has(id)));
    if (!mim.size && !equipe.size) { semExecutante++; continue; }
    const vencida = vencidaOS(o);
    const titulo = o.descricao.split("\n")[0].trim() || o.tipo.nome;
    for (const [id, vinculo] of [...Array.from(mim).map((id) => [id, "MIM"] as const), ...Array.from(equipe).map((id) => [id, "EQUIPE"] as const)]) {
      const g = por.get(id) ?? { colaboradorId: id, atribuidas: 0, daEquipe: 0, vencidas: 0, emExecucao: 0, emergencias: 0, maisAntigaDias: 0, maisAntiga: Infinity, os: [] };
      if (vinculo === "MIM") g.atribuidas++; else g.daEquipe++;
      if (vencida) g.vencidas++;
      if (o.status === "EM_EXECUCAO") g.emExecucao++;
      if (o.prioridade === "EMERGENCIA") g.emergencias++;
      g.maisAntiga = Math.min(g.maisAntiga, o.createdAt.getTime());
      g.os.push({ id: o.id, numero: o.numero, titulo, status: o.status, prioridade: o.prioridade, vencida, vinculo });
      por.set(id, g);
    }
  }
  const colabs = await db.colaborador.findMany({ where: { id: { in: Array.from(por.keys()) }, ativo: true }, select: { id: true, nome: true, telefone: true, minhasOsLinkVersao: true } });
  const executantes = colabs.map((c) => {
    const g = por.get(c.id)!;
    const { maisAntiga, ...resto } = g;
    resto.os.sort((a, b) => Number(b.vencida) - Number(a.vencida) || (ORDEM_PRIORIDADE[a.prioridade] ?? 9) - (ORDEM_PRIORIDADE[b.prioridade] ?? 9) || a.numero.localeCompare(b.numero));
    return {
      ...resto,
      nome: c.nome,
      telefone: c.telefone,
      link: `/minhas-os/${tokenMinhasOS(c.id, c.minhasOsLinkVersao)}`,
      maisAntigaDias: Math.floor((Date.now() - maisAntiga) / DIA),
    };
  }).sort((a, b) => b.vencidas - a.vencidas || (b.atribuidas + b.daEquipe) - (a.atribuidas + a.daEquipe) || a.nome.localeCompare(b.nome, "pt-BR"));
  return { executantes, semExecutante, totalAbertas: ordens.length };
}

// ── Processo de Backlog do PCM (/pcm/backlog) ───────────────────────────────

export type OSBacklog = {
  id: string;
  numero: string;
  titulo: string;
  tipoSigla: string;
  tipoNome: string;
  ativo: string | null;
  prioridade: string;
  status: string;
  statusLabel: string;
  programadaPara: string | null;
  prazo: string | null;
  vencida: boolean;
  /** Aguardando material/terceiro: está no backlog mas não dá para executar. */
  bloqueada: boolean;
  horasEstimadas: number | null;
  horasApontadas: number;
  responsavelId: string | null;
  /** Executantes além do responsável. */
  executantesIds: string[];
  equipe: string | null;
  criadaEm: string;
  emAndamento: boolean;
};

export type ExecutanteBacklog = { id: string; nome: string; telefone: string | null; link: string };

/**
 * Backlog = OS ainda por executar (STATUS_PREENCHIVEL) da empresa. Executantes da
 * OS no processo = responsável + executantes (é o que o PCM atribui arrastando);
 * equipe e apontamentos entram só para sugerir colunas.
 */
export async function backlogPCM(empresaId: string): Promise<{ os: OSBacklog[]; executantes: ExecutanteBacklog[] }> {
  const db = prismaSemEscopo;
  const ordens = await db.manutOrdem.findMany({
    where: { empresaId, status: { in: STATUS_PREENCHIVEL } },
    select: {
      id: true, numero: true, descricao: true, status: true, prioridade: true, prazo: true, programadaPara: true, createdAt: true,
      horasEstimadas: true, responsavelId: true, localTexto: true,
      executantes: { select: { colaboradorId: true } },
      tipo: { select: { sigla: true, nome: true } },
      ativo: { select: { tag: true, nome: true } },
      equipe: { select: { nome: true, membros: { select: { colaboradorId: true } } } },
      apontamentos: { select: { colaboradorId: true, inicio: true, fim: true } },
    },
  });
  const ids = new Set<string>();
  for (const o of ordens) {
    if (o.responsavelId) ids.add(o.responsavelId);
    for (const e of o.executantes) ids.add(e.colaboradorId);
    for (const m of o.equipe?.membros ?? []) ids.add(m.colaboradorId);
    for (const a of o.apontamentos) if (a.colaboradorId) ids.add(a.colaboradorId);
  }
  const colabs = await db.colaborador.findMany({ where: { id: { in: Array.from(ids) }, ativo: true }, select: { id: true, nome: true, telefone: true, minhasOsLinkVersao: true } });
  const agora = Date.now();
  return {
    os: ordens.map((o) => ({
      id: o.id,
      numero: o.numero,
      titulo: o.descricao.split("\n")[0].trim() || o.tipo.nome,
      tipoSigla: o.tipo.sigla,
      tipoNome: o.tipo.nome,
      ativo: o.ativo ? `${o.ativo.tag} · ${o.ativo.nome}` : o.localTexto,
      prioridade: o.prioridade,
      status: o.status,
      statusLabel: STATUS_OS_PUBLICO_TODOS[o.status] ?? o.status,
      programadaPara: o.programadaPara?.toISOString() ?? null,
      prazo: o.prazo?.toISOString() ?? null,
      vencida: vencidaOS(o),
      bloqueada: o.status === "AGUARDANDO_MATERIAL" || o.status === "AGUARDANDO_TERCEIRO",
      horasEstimadas: o.horasEstimadas != null ? Number(o.horasEstimadas) : null,
      horasApontadas: Math.round(o.apontamentos.reduce((s, a) => s + Math.max(0, (a.fim?.getTime() ?? agora) - a.inicio.getTime()), 0) / 36_000) / 100,
      responsavelId: o.responsavelId,
      executantesIds: o.executantes.map((e) => e.colaboradorId).filter((c) => c !== o.responsavelId),
      equipe: o.equipe?.nome ?? null,
      criadaEm: o.createdAt.toISOString(),
      emAndamento: o.apontamentos.some((a) => !a.fim),
    })),
    executantes: colabs
      .map((c) => ({ id: c.id, nome: c.nome, telefone: c.telefone, link: `/minhas-os/${tokenMinhasOS(c.id, c.minhasOsLinkVersao)}` }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  };
}
