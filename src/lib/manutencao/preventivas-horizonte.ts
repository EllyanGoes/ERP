import { prismaSemEscopo as db } from "@/lib/prisma";
import { criarOsDosMembros, membro, type AjustesOsPlano, type Membro } from "@/lib/manutencao/preventivas";
import {
  DIA_MS, fmtDia, inicioDoDia, isoDia, parseDia, preverAplicacao, proximaOcorrencia, somarIntervalo, usaCalendario, type Previsao,
} from "@/lib/manutencao/gatilho";

// ─────────────────────────────────────────────────────────────────────────────
// Geração de preventivas POR HORIZONTE ("crie as OS do plano para 3 meses"):
// todas as ocorrências do calendário até a data pedida, uma OS por ocorrência
// (rota: uma OS por rota × data). Regras:
//  • começa no próximo vencimento da aplicação (mesmo atrasado — só ele); as
//    ocorrências seguintes já passadas NÃO são recriadas (não empilha atraso);
//  • plano que conta da CONCLUSÃO (agendarProxima APOS_CONCLUSAO / legado
//    baseNaConclusao) e disparo por MEDIDOR: só a próxima (as datas seguintes
//    dependem da execução/uso);
//  • ocorrência que já tem OS (não cancelada) com o mesmo planoRef fica de fora
//    ("já criada — OS-xxxx"): impossível duplicar;
//  • a simulação devolve o próximo número da sequência e o cliente mostra o
//    código de cada OS; a criação RESERVA exatamente esses números (update
//    condicional na sequência) — se alguém criou OS no meio, pede nova simulação.
// O gerador diário (cron) continua em gerarPreventivas (uma por vez).
// ─────────────────────────────────────────────────────────────────────────────

const LIMITE_POR_APLICACAO = 120;

export type OsPrevista = {
  /** Chave estável da ocorrência: `<planoAtivoId>|<ref>` ou `R:<empresa>|<rota>|<ref>`. */
  chave: string;
  ref: string;
  planoAtivoIds: string[];
  ativo: string;
  plano: string; planoCodigo: string;
  rota: string | null;
  programadaPara: string; prazo: string;
  atrasada: boolean;
  motivo: string;
  checklist: number; kit: number;
  revisao: string | null;
  /** NOVA = pode criar; JA_CRIADA = já existe OS desta ocorrência. */
  situacao: "NOVA" | "JA_CRIADA";
  osExistente: { id: string; numero: string } | null;
};
export type SimulacaoHorizonte = {
  ate: string;
  proximoNumero: number;
  itens: OsPrevista[];
  /** Avisos por aplicação (ex.: "só a próxima: conta a partir da conclusão"). */
  avisos: { planoAtivoId: string; ativo: string; plano: string; aviso: string }[];
};

type Opts = { empresaId: string; ate: Date; planoIds?: string[]; planoAtivoIds?: string[] };

async function carregar(opts: Opts) {
  return db.manutPlanoAtivo.findMany({
    where: {
      ativo: true, plano: { ativo: true, empresaId: opts.empresaId }, ativoRef: { ativo: true },
      ...(opts.planoIds ? { planoId: { in: opts.planoIds } } : {}),
      ...(opts.planoAtivoIds ? { id: { in: opts.planoAtivoIds } } : {}),
    },
    include: {
      plano: { include: { tarefas: { orderBy: { seq: "asc" } }, materiais: { include: { item: { select: { descricao: true } } } } } },
      ativoRef: { select: { id: true, tag: true, nome: true, empresaId: true } },
      medidor: { select: { acumulado: true, unidade: true, leituras: { orderBy: { data: "desc" }, take: 12, select: { data: true, valor: true } } } },
    },
  });
}
type Aplicacao = Awaited<ReturnType<typeof carregar>>[number];
type Ocorrencia = { m: Membro<Aplicacao>; ref: string };

/** Ocorrências de uma aplicação até `ate` (com a antecedência do plano). */
function ocorrencias(pa: Aplicacao, ate: Date, agora: Date, avisos: SimulacaoHorizonte["avisos"]): Ocorrencia[] {
  const prev = preverAplicacao(pa, { antecedenciaDias: pa.plano.antecedenciaDias, leituras: pa.medidor?.leituras ?? [], agora });
  if (prev.encerrada) return [];
  const rotulo = { planoAtivoId: pa.id, ativo: `${pa.ativoRef.tag} ${pa.ativoRef.nome}`, plano: `${pa.plano.codigo} ${pa.plano.nome}` };

  // Medidor disparou (ou dispara dentro do horizonte pelo ritmo): uma OS só.
  if (prev.medidor && (prev.disparo === "MEDIDOR" || (!prev.calendario && prev.medidor.dataPrevista && new Date(prev.medidor.dataPrevista) <= ate))) {
    const p: Previsao = { ...prev, disparo: "MEDIDOR" };
    const m = membro(pa, p, agora);
    if (prev.medidor.dataPrevista && new Date(prev.medidor.dataPrevista) > agora) {
      const dia = inicioDoDia(new Date(prev.medidor.dataPrevista));
      m.programadaPara = dia; m.prazo = pa.vencimentoDias != null ? new Date(dia.getTime() + pa.vencimentoDias * DIA_MS) : dia;
    }
    avisos.push({ ...rotulo, aviso: "Medidor: só a próxima OS (as seguintes dependem do uso)." });
    return [{ m, ref: m.ref }];
  }
  if (!usaCalendario(pa.gatilho) || !prev.calendario) return [];

  const flutuante = pa.agendarProxima === "APOS_CONCLUSAO" || (!pa.repeticao && pa.plano.baseNaConclusao);
  const hoje = inicioDoDia(agora);
  const fim = parseDia(pa.fimData);
  const out: Ocorrencia[] = [];
  let d: Date | null = parseDia(prev.calendario.vencimento);
  let k = 0;
  for (let guarda = 0; d && guarda < LIMITE_POR_APLICACAO * 4 && out.length < LIMITE_POR_APLICACAO; guarda++) {
    if (d.getTime() - pa.plano.antecedenciaDias * DIA_MS > ate.getTime()) break;
    if (pa.fimTipo === "DATA" && fim && d > fim) break;
    if (pa.fimTipo === "OCORRENCIAS" && pa.fimOcorrencias != null && pa.ocorrencias + k >= pa.fimOcorrencias) break;
    // Só a primeira pode estar no passado (é o vencimento atual, mesmo atrasado).
    if (k === 0 || d >= hoje) {
      const diasAte = Math.round((d.getTime() - hoje.getTime()) / DIA_MS);
      const p: Previsao = {
        ...prev, disparo: "CALENDARIO", atrasada: d < hoje,
        calendario: { vencimento: d.toISOString(), diasAte },
        motivo: k === 0 ? prev.motivo : `vence em ${fmtDia(d, false)}`,
      };
      const m = membro(pa, p, agora, pa.ocorrencias + 1 + k);
      out.push({ m, ref: m.ref });
      k++;
    }
    if (flutuante) {
      if (out.length) avisos.push({ ...rotulo, aviso: "Conta a partir da conclusão: só a próxima OS (a data seguinte depende de quando esta for concluída)." });
      break;
    }
    d = pa.repeticao ? proximaOcorrencia(pa, d, { exclusiva: true }) : pa.intervaloDias ? somarIntervalo(d, pa.intervaloDias, pa.unidadeIntervalo) : null;
  }
  return out;
}

/** OS já existentes (não canceladas) por `<planoAtivoId>|<ref>`. */
async function existentes(paIds: string[]) {
  const os = await db.manutOrdem.findMany({
    where: { status: { not: "CANCELADA" }, planoRef: { not: null }, OR: [{ planoAtivoId: { in: paIds } }, { planoAtivosRota: { hasSome: paIds } }] },
    select: { id: true, numero: true, planoRef: true, planoAtivoId: true, planoAtivosRota: true },
  });
  const m = new Map<string, { id: string; numero: string }>();
  for (const o of os) for (const pa of [o.planoAtivoId, ...o.planoAtivosRota]) if (pa) m.set(`${pa}|${o.planoRef}`, { id: o.id, numero: o.numero });
  return m;
}

/** Agrupa as ocorrências em OS previstas (rota: mesma empresa × rota × data). */
function agrupar(occ: Ocorrencia[], jaTem: Map<string, { id: string; numero: string }>) {
  const grupos = new Map<string, Ocorrencia[]>();
  for (const o of occ) {
    const rota = o.m.pa.plano.rota?.trim();
    const chave = rota ? `R:${o.m.pa.ativoRef.empresaId}|${rota.toLowerCase()}|${o.ref}` : `${o.m.pa.id}|${o.ref}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), o]);
  }
  const itens: (OsPrevista & { membros: Membro<Aplicacao>[] })[] = [];
  for (const [chave, g] of Array.from(grupos.entries())) {
    g.sort((a, b) => a.m.programadaPara.getTime() - b.m.programadaPara.getTime());
    const p1 = g[0].m;
    // Já existe OS para algum membro desta ocorrência? Então a ocorrência está criada.
    const existente = g.map((o) => jaTem.get(`${o.m.pa.id}|${o.ref}`)).find(Boolean) ?? null;
    const membrosNovos = g.filter((o) => !jaTem.has(`${o.m.pa.id}|${o.ref}`)).map((o) => o.m);
    const rota = p1.pa.plano.rota?.trim() || null;
    itens.push({
      chave, ref: g[0].ref, planoAtivoIds: g.map((o) => o.m.pa.id),
      ativo: g.map((o) => `${o.m.pa.ativoRef.tag} ${o.m.pa.ativoRef.nome}`).join(" · "),
      plano: rota && g.length > 1 ? `Rota ${rota}` : p1.pa.plano.nome, planoCodigo: rota && g.length > 1 ? "" : p1.pa.plano.codigo,
      rota, programadaPara: p1.programadaPara.toISOString(),
      prazo: new Date(Math.max(...g.map((o) => o.m.prazo.getTime()))).toISOString(),
      atrasada: g.some((o) => o.m.prev.atrasada), motivo: p1.prev.motivo,
      checklist: g.reduce((t, o) => t + o.m.tarefas.length, 0), kit: g.reduce((t, o) => t + o.m.materiais.length, 0),
      revisao: p1.revisao,
      situacao: existente && membrosNovos.length === 0 ? "JA_CRIADA" : "NOVA",
      osExistente: existente,
      membros: existente ? membrosNovos : g.map((o) => o.m),
    });
  }
  itens.sort((a, b) => a.programadaPara.localeCompare(b.programadaPara) || a.chave.localeCompare(b.chave));
  return itens;
}

async function ultimoNumeroOS(empresaId: string) {
  const s = await db.sequencia.findUnique({ where: { empresaId_prefixo: { empresaId, prefixo: "OS" } }, select: { ultimo: true } });
  return s?.ultimo ?? 0;
}

async function montar(opts: Opts, agora = new Date()) {
  const aplicacoes = await carregar(opts);
  const avisos: SimulacaoHorizonte["avisos"] = [];
  const occ = aplicacoes.flatMap((pa) => ocorrencias(pa, opts.ate, agora, avisos));
  const jaTem = await existentes(aplicacoes.map((a) => a.id));
  return { itens: agrupar(occ, jaTem), avisos };
}

/** Simulação (nada é gravado). */
export async function simularHorizonte(opts: Opts): Promise<SimulacaoHorizonte> {
  const { itens, avisos } = await montar(opts);
  return {
    ate: isoDia(opts.ate), proximoNumero: (await ultimoNumeroOS(opts.empresaId)) + 1,
    itens: itens.map(({ membros: _m, ...i }) => i), // eslint-disable-line @typescript-eslint/no-unused-vars
    avisos,
  };
}

export class ErroHorizonte extends Error { constructor(msg: string, public status = 409) { super(msg); } }

/**
 * Cria as OS escolhidas com os números mostrados na simulação. `itens` em
 * ordem; os números precisam ser consecutivos a partir do próximo da
 * sequência — a reserva é atômica (update condicional): se a sequência andou
 * desde a simulação, nada é criado e o usuário simula de novo.
 */
export async function criarHorizonte(opts: Opts & { usuario: string; itens: { chave: string; numero: string; responsavelId?: string | null }[] }) {
  if (!opts.itens.length) throw new ErroHorizonte("Escolha ao menos uma OS.", 400);
  const paIds = Array.from(new Set(opts.itens.flatMap((i) => (i.chave.startsWith("R:") ? [] : [i.chave.split("|")[0]]))));
  const temRota = opts.itens.some((i) => i.chave.startsWith("R:"));
  const { itens } = await montar({ empresaId: opts.empresaId, ate: opts.ate, planoIds: opts.planoIds, ...(temRota ? {} : { planoAtivoIds: paIds }) });
  const porChave = new Map(itens.map((i) => [i.chave, i]));

  const nums = opts.itens.map((i) => Number(i.numero.replace(/\D/g, "")));
  for (let k = 1; k < nums.length; k++) if (nums[k] !== nums[0] + k) throw new ErroHorizonte("Os códigos das OS precisam ser consecutivos — simule de novo.", 400);
  for (const i of opts.itens) {
    const prev = porChave.get(i.chave);
    if (!prev) throw new ErroHorizonte(`A ocorrência ${i.chave.split("|").pop()} não está mais no horizonte — simule de novo.`);
    if (prev.situacao === "JA_CRIADA") throw new ErroHorizonte(`${prev.ativo} (${fmtDia(prev.programadaPara)}) já tem a ${prev.osExistente?.numero} — simule de novo.`);
  }
  // Reserva atômica dos números: a sequência precisa estar exatamente antes do 1º.
  const esperado = nums[0] - 1;
  const reserva = await db.sequencia.updateMany({
    where: { empresaId: opts.empresaId, prefixo: "OS", ultimo: esperado },
    data: { ultimo: nums[nums.length - 1] },
  });
  if (reserva.count !== 1) {
    const atual = await ultimoNumeroOS(opts.empresaId);
    if (!(atual === 0 && esperado === 0)) throw new ErroHorizonte(`Outra OS foi criada desde a simulação (a numeração está em OS-${String(atual).padStart(4, "0")}). Simule de novo para ver os códigos atualizados.`);
    await db.sequencia.create({ data: { empresaId: opts.empresaId, prefixo: "OS", ultimo: nums[nums.length - 1] } });
  }
  const geradas: { numero: string; plano: string; ativo: string; data: string }[] = [];
  for (const i of opts.itens) {
    const prev = porChave.get(i.chave)!;
    const ordem = await criarOsDosMembros(prev.membros, opts.usuario, `OS-${String(Number(i.numero.replace(/\D/g, ""))).padStart(4, "0")}`, i.responsavelId || null);
    geradas.push({ numero: ordem.numero, plano: prev.plano, ativo: prev.ativo, data: prev.programadaPara });
  }
  return { geradas };
}

// ── OS aberta à mão a partir do plano (Nova OS) ──────────────────────────────
// Conta como a geração individual do plano: é a PRÓXIMA ocorrência ainda sem OS
// da aplicação (plano × ativo), com o mesmo planoRef do gerador — o gerador e o
// horizonte passam a vê-la como "já criada" e o contador de execuções anda.

const HORIZONTE_PLANO_DIAS = 730;

/** Planos aplicados ao ativo, cada um com a próxima ocorrência que a OS assumiria. */
export async function planosDoAtivo(empresaId: string, ativoId: string) {
  const agora = new Date();
  const aplicacoes = (await carregar({ empresaId, ate: agora })).filter((pa) => pa.ativoId === ativoId);
  const out = [];
  for (const pa of aplicacoes) {
    const prox = await proximaDaAplicacao(empresaId, pa.id, agora);
    out.push({
      planoAtivoId: pa.id, planoId: pa.planoId, codigo: pa.plano.codigo, nome: pa.plano.nome,
      tipoId: pa.plano.tipoId, equipeId: pa.plano.equipeId,
      proxima: prox.item ? {
        programadaPara: prox.item.programadaPara, motivo: prox.item.motivo, revisao: prox.item.revisao,
        checklist: prox.item.checklist, kit: prox.item.kit,
        descricao: `${pa.plano.nome}${prox.item.revisao ? ` · revisão ${prox.item.revisao}` : ""}`,
      } : null,
      bloqueio: prox.bloqueio,
    });
  }
  return out.sort((a, b) => a.codigo.localeCompare(b.codigo));
}

async function proximaDaAplicacao(empresaId: string, planoAtivoId: string, agora = new Date()) {
  const ate = new Date(agora.getTime() + HORIZONTE_PLANO_DIAS * DIA_MS);
  const { itens } = await montar({ empresaId, ate, planoAtivoIds: [planoAtivoId] }, agora);
  const item = itens.find((i) => i.situacao === "NOVA" && i.membros.length) ?? null;
  const criada = itens.find((i) => i.situacao === "JA_CRIADA");
  const bloqueio = item ? null : criada ? `A próxima ocorrência já tem a ${criada.osExistente?.numero}.` : "O plano não tem ocorrência a gerar (encerrado ou sem gatilho).";
  return { item, bloqueio };
}

/** Cria a OS da próxima ocorrência do plano no ativo, com os ajustes do formulário. */
export async function criarOsDoPlano(opts: { empresaId: string; planoAtivoId: string; usuario: string; responsavelId?: string | null; ajustes?: AjustesOsPlano }) {
  const { item, bloqueio } = await proximaDaAplicacao(opts.empresaId, opts.planoAtivoId);
  if (!item) throw new ErroHorizonte(bloqueio ?? "Plano sem ocorrência a gerar.");
  const p1 = item.membros[0];
  return criarOsDosMembros(item.membros, opts.usuario, undefined, opts.responsavelId || null, {
    ...opts.ajustes,
    origem: `Plano ${p1.pa.plano.codigo} · aberta em Nova OS (${p1.prev.motivo})`,
  });
}
