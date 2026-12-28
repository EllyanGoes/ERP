// SST — motor de conformidade (docs/sst-prd.md §5).
// Cruza os REQUISITOS da função SST vigente do colaborador (EPIs, exames) com
// os REGISTROS existentes (entregas, ASOs) e devolve pendências tipadas, com
// severidade e link para resolver. Painel, ficha, cron e relatórios consomem
// daqui — não há regra de conformidade na UI.
import { prismaSemEscopo } from "@/lib/prisma";

/** Ficha de histórico de EPI: fechada todo mês (papel arquivado). */
export const FICHA_HISTORICO_DIAS = 30;

export type SeveridadeSst = "CRITICA" | "ALTA" | "MEDIA" | "BAIXA";
export type TipoPendenciaSst =
  | "SEM_FUNCAO"
  | "EPI_NAO_ENTREGUE" | "EPI_VENCIDO" | "EPI_VENCE_EM_BREVE" | "EPI_CA_VENCIDO" | "FICHA_EPI_SEM_ASSINATURA"
  | "ASO_INEXISTENTE" | "ASO_VENCIDO" | "ASO_VENCE_EM_BREVE" | "ASO_INAPTO" | "ASO_DEMISSIONAL_PENDENTE" | "ASO_RETORNO_PENDENTE"
  | "EXAME_PENDENTE"
  | "TREINAMENTO_FALTANDO" | "TREINAMENTO_VENCIDO" | "TREINAMENTO_VENCE_EM_BREVE"
  | "CERTIFICADO_A_SOLICITAR" | "CERTIFICADO_AGUARDANDO" | "LISTA_PRESENCA_PENDENTE"
  | "MAQUINA_NAO_AVALIADA" | "MAQUINA_NAO_CONFORME" | "MAQUINA_INTERDITADA"
  | "CAT_NAO_EMITIDA" | "INCIDENTE_SEM_ACAO" | "ACAO_ATRASADA"
  | "INSPECAO_ATRASADA" | "INSPECAO_VENCE_EM_BREVE"
  | "CIPA_SEM_MANDATO" | "CIPA_MANDATO_VENCENDO"
  | "OBRIGACAO_INEXISTENTE" | "OBRIGACAO_VENCIDA" | "OBRIGACAO_VENCE_EM_BREVE";

export type PendenciaSst = {
  tipo: TipoPendenciaSst;
  severidade: SeveridadeSst;
  titulo: string;
  detalhe?: string;
  colaboradorId?: string;
  colaboradorNome?: string;
  referenciaId?: string;   // epiId / exameTipoId / obrigacaoId
  vence?: Date | null;
  link: string;
};

const DIA_MS = 86_400_000;
const JANELA_AVISO_DIAS = 30;
export const diasAte = (d: Date, hoje: Date) => Math.ceil((d.getTime() - hoje.getTime()) / DIA_MS);
export function somaMeses(d: Date, meses: number): Date {
  const x = new Date(d);
  x.setMonth(x.getMonth() + meses);
  return x;
}
export function somaDias(d: Date, dias: number): Date {
  return new Date(d.getTime() + dias * DIA_MS);
}

// ── Dados carregados de um colaborador ──────────────────────────────────────
export type ColaboradorSst = {
  id: string;
  nome: string;
  ativo: boolean;
  dataDemissao: Date | null;
  setor: { nome: string } | null;
  sstFuncoes: {
    inicio: Date; fim: Date | null;
    funcao: {
      id: string; nome: string;
      requisitosEpi: { obrigatorio: boolean; quantidade: number; epi: { id: string; nome: string; vidaUtilDias: number | null; caValidade: Date | null; ca: string | null; descartavel: boolean } }[];
      requisitosExame: { periodicidadeMeses: number; exameTipo: { id: string; nome: string } }[];
      requisitosTreinamento: { treinamentoTipo: { id: string; nome: string; validadeMeses: number | null } }[];
    };
  }[];
  sstTreinamentos: { validade: Date | null; aprovado: boolean; treinamento: { tipoId: string; data: Date } }[];
  sstEpiEntregas: { epiId: string; tipo: "ENTREGA" | "TROCA" | "DEVOLUCAO"; data: Date; vencimentoUso: Date | null; quantidade: number }[];
  sstEpiFichas: { id: string; numero: number; data: Date; historico: boolean; fechadaEm: Date | null }[];
  sstAsos: { id: string; tipo: string; data: Date; validade: Date | null; resultado: string; exames: { exameTipoId: string; data: Date }[] }[];
  /** Exames realizados — com ou sem ASO (fonte do "último exame"). */
  sstExames: { exameTipoId: string; data: Date }[];
  /** Afastamentos do histórico funcional (benefício INSS, licenças…). */
  eventos: { tipo: string; data: Date; dataFim: Date | null; motivo: string | null }[];
};

export const COLABORADOR_SST_SELECT = {
  id: true, nome: true, ativo: true, dataDemissao: true, tipoColaborador: true,
  setor: { select: { nome: true } },
  sstFuncoes: {
    where: { fim: null },
    orderBy: { inicio: "desc" as const },
    take: 1,
    select: {
      inicio: true, fim: true,
      funcao: {
        select: {
          id: true, nome: true,
          requisitosEpi: { select: { obrigatorio: true, quantidade: true, epi: { select: { id: true, nome: true, vidaUtilDias: true, caValidade: true, ca: true, descartavel: true } } } },
          requisitosExame: { select: { periodicidadeMeses: true, exameTipo: { select: { id: true, nome: true } } } },
          requisitosTreinamento: { select: { treinamentoTipo: { select: { id: true, nome: true, validadeMeses: true } } } },
        },
      },
    },
  },
  sstTreinamentos: { select: { validade: true, aprovado: true, treinamento: { select: { tipoId: true, data: true } } } },
  sstEpiEntregas: { orderBy: { data: "desc" as const }, select: { epiId: true, tipo: true, data: true, vencimentoUso: true, quantidade: true } },
  sstEpiFichas: { where: { documentoId: null }, select: { id: true, numero: true, data: true, historico: true, fechadaEm: true } },
  sstAsos: { orderBy: { data: "desc" as const }, select: { id: true, tipo: true, data: true, validade: true, resultado: true, exames: { select: { exameTipoId: true, data: true } } } },
  sstExames: { orderBy: { data: "desc" as const }, select: { exameTipoId: true, data: true } },
  eventos: { where: { tipo: "AFASTAMENTO" as const }, orderBy: { data: "desc" as const }, select: { tipo: true, data: true, dataFim: true, motivo: true } },
} as const;

/** EPI vigente do colaborador: última ENTREGA/TROCA sem DEVOLUCAO posterior. */
export function epiVigente(entregas: ColaboradorSst["sstEpiEntregas"], epiId: string) {
  const doEpi = entregas.filter((e) => e.epiId === epiId).sort((a, b) => b.data.getTime() - a.data.getTime());
  const ultima = doEpi[0];
  if (!ultima || ultima.tipo === "DEVOLUCAO") return null;
  return ultima;
}

/** ASO vigente: o mais recente não-demissional com validade futura (ou sem validade). */
export function asoVigente(asos: ColaboradorSst["sstAsos"], hoje: Date) {
  const naoDemissional = asos.filter((a) => a.tipo !== "DEMISSIONAL").sort((a, b) => b.data.getTime() - a.data.getTime());
  const ultimo = naoDemissional[0] ?? null;
  if (!ultimo) return { ultimo: null, vigente: false };
  const vigente = !ultimo.validade || ultimo.validade.getTime() >= hoje.getTime();
  return { ultimo, vigente };
}

/** Pendências de um colaborador (função pura). */
export function pendenciasColaborador(c: ColaboradorSst, hoje = new Date()): PendenciaSst[] {
  const out: PendenciaSst[] = [];
  const link = `/sst/colaboradores/${c.id}`;
  const base = { colaboradorId: c.id, colaboradorNome: c.nome, link };
  const demitido = !c.ativo || (c.dataDemissao && c.dataDemissao.getTime() <= hoje.getTime());

  // Afastado (benefício INSS, licença…): nada a cobrar enquanto o afastamento
  // estiver aberto — volta a valer no retorno.
  const afastado = c.eventos?.find((e) => e.data.getTime() <= hoje.getTime() && (!e.dataFim || e.dataFim.getTime() > hoje.getTime()));
  if (afastado && !demitido) return out;

  // Demitido: só cobra o ASO demissional.
  if (demitido) {
    const temDemissional = c.sstAsos.some((a) => a.tipo === "DEMISSIONAL");
    if (!temDemissional && c.sstAsos.length > 0) {
      out.push({ ...base, tipo: "ASO_DEMISSIONAL_PENDENTE", severidade: "ALTA", titulo: "ASO demissional não registrado" });
    }
    return out;
  }

  // Retorno de afastamento >= 30 dias: NR-07 exige ASO de retorno ao trabalho
  // (no 1º dia de volta) — cobra enquanto não houver ASO RETORNO desde o início do afastamento.
  const ultAfast = c.eventos?.find((e) => e.dataFim && e.dataFim.getTime() <= hoje.getTime());
  if (ultAfast && ultAfast.dataFim) {
    const dias = Math.round((ultAfast.dataFim.getTime() - ultAfast.data.getTime()) / 86_400_000);
    const temRetorno = c.sstAsos.some((a) => a.tipo === "RETORNO" && a.data.getTime() >= ultAfast.data.getTime());
    if (dias >= 30 && !temRetorno) {
      out.push({ ...base, tipo: "ASO_RETORNO_PENDENTE", severidade: "ALTA", titulo: "ASO de retorno ao trabalho pendente", detalhe: `Afastado ${dias} dias, retorno em ${ultAfast.dataFim.toLocaleDateString("pt-BR", { timeZone: "UTC" })}`, vence: ultAfast.dataFim });
    }
  }

  const vinculo = c.sstFuncoes[0];
  if (!vinculo) {
    out.push({ ...base, tipo: "SEM_FUNCAO", severidade: "MEDIA", titulo: "Sem função SST atribuída", detalhe: "Sem função não há requisitos de EPI/exames para cobrar." });
    return out;
  }
  const f = vinculo.funcao;

  // EPIs obrigatórios
  for (const r of f.requisitosEpi) {
    if (!r.obrigatorio) continue;
    const v = epiVigente(c.sstEpiEntregas, r.epi.id);
    if (!v) {
      out.push({ ...base, tipo: "EPI_NAO_ENTREGUE", severidade: "ALTA", titulo: `EPI não entregue: ${r.epi.nome}`, referenciaId: r.epi.id });
      continue;
    }
    // Descartável não vence: é consumo frequente (troca prevista não se aplica).
    if (v.vencimentoUso && !r.epi.descartavel) {
      const d = diasAte(v.vencimentoUso, hoje);
      // Entregue e dentro do prazo não é pendência (decisão do dono, 27/10). Troca
      // vencida também NÃO é pendência (decisão do dono, 26/11): o EPI já foi
      // entregue ao menos uma vez — vira aviso de reposição (MEDIA = atenção).
      // Pendência real de EPI é só o nunca entregue (EPI_NAO_ENTREGUE).
      if (d < 0) {
        const dm = (x: Date) => x.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
        out.push({ ...base, tipo: "EPI_VENCIDO", severidade: "MEDIA", titulo: `Troca de EPI vencida: ${r.epi.nome}`, detalhe: `Entregue em ${dm(v.data)}, troca prevista em ${dm(v.vencimentoUso)} (há ${-d} dia${-d === 1 ? "" : "s"})`, referenciaId: r.epi.id, vence: v.vencimentoUso });
      }
    }
    if (r.epi.caValidade && r.epi.caValidade.getTime() < hoje.getTime()) {
      out.push({ ...base, tipo: "EPI_CA_VENCIDO", severidade: "ALTA", titulo: `CA vencido: ${r.epi.nome}${r.epi.ca ? ` (CA ${r.epi.ca})` : ""}`, referenciaId: r.epi.id, vence: r.epi.caValidade, link: `/sst/epis` });
    }
  }

  // Fichas de EPI sem o papel assinado arquivado. Termo avulso: carência de 5
  // dias p/ colher a assinatura. Histórico: aberta é normal até FICHA_HISTORICO_DIAS
  // (fecha todo mês p/ o papel não ficar solto); fechada tem os mesmos 5 dias.
  for (const fi of c.sstEpiFichas ?? []) {
    const nFicha = String(fi.numero).padStart(4, "0");
    if (fi.historico && !fi.fechadaEm) {
      const d = -diasAte(fi.data, hoje);
      if (d >= FICHA_HISTORICO_DIAS) out.push({ ...base, tipo: "FICHA_EPI_SEM_ASSINATURA", severidade: "MEDIA", titulo: `Ficha de EPI nº ${nFicha} aberta há ${d} dias`, detalhe: "Feche a ficha e arquive o papel assinado", referenciaId: fi.id, link: `/sst/epis?aba=fichas` });
      continue;
    }
    const d = -diasAte(fi.fechadaEm ?? fi.data, hoje);
    if (d >= 5) out.push({ ...base, tipo: "FICHA_EPI_SEM_ASSINATURA", severidade: "MEDIA", titulo: `Ficha de EPI nº ${nFicha} sem ${fi.historico ? "papel" : "termo"} assinado`, detalhe: `${fi.historico ? "Fechada" : "Entregue"} há ${d} dia(s) — anexe o ${fi.historico ? "papel" : "termo"} assinado`, referenciaId: fi.id, link: `/sst/epis?aba=fichas` });
  }

  // ASO
  const { ultimo, vigente } = asoVigente(c.sstAsos, hoje);
  if (!ultimo) {
    out.push({ ...base, tipo: "ASO_INEXISTENTE", severidade: "CRITICA", titulo: "Sem ASO registrado" });
  } else {
    if (ultimo.resultado === "INAPTO") out.push({ ...base, tipo: "ASO_INAPTO", severidade: "CRITICA", titulo: "Último ASO: INAPTO", vence: ultimo.validade });
    if (!vigente && ultimo.validade) {
      out.push({ ...base, tipo: "ASO_VENCIDO", severidade: "CRITICA", titulo: "ASO vencido", detalhe: `Venceu em ${ultimo.validade.toLocaleDateString("pt-BR")}`, vence: ultimo.validade });
    } else if (ultimo.validade) {
      const d = diasAte(ultimo.validade, hoje);
      if (d <= JANELA_AVISO_DIAS) out.push({ ...base, tipo: "ASO_VENCE_EM_BREVE", severidade: "MEDIA", titulo: `ASO vence em ${d} dia(s)`, vence: ultimo.validade });
    }
    // Mudança de função sem exame de mudança de risco depois do início do vínculo
    const temExameAposVinculo = c.sstAsos.some((a) => a.data.getTime() >= vinculo.inicio.getTime());
    const vinculoRecente = diasAte(vinculo.inicio, hoje) > -30; // 30 dias de carência
    if (!temExameAposVinculo && !vinculoRecente && c.sstFuncoes.length > 0 && ultimo.tipo !== "ADMISSIONAL") {
      // só sinaliza quando houve troca de função (há vínculos encerrados)
    }
  }

  // Exames complementares por periodicidade
  for (const r of f.requisitosExame) {
    const feitos = c.sstExames.filter((e) => e.exameTipoId === r.exameTipo.id).sort((a, b) => b.data.getTime() - a.data.getTime());
    const ultimoExame = feitos[0] ?? null;
    const limite = ultimoExame ? somaMeses(ultimoExame.data, r.periodicidadeMeses) : null;
    if (!ultimoExame || (limite && limite.getTime() < hoje.getTime())) {
      out.push({ ...base, tipo: "EXAME_PENDENTE", severidade: "ALTA", titulo: `Exame pendente: ${r.exameTipo.nome}`, detalhe: ultimoExame ? `Último em ${ultimoExame.data.toLocaleDateString("pt-BR")} (a cada ${r.periodicidadeMeses} meses)` : "Nunca realizado", referenciaId: r.exameTipo.id, vence: limite });
    }
  }
  // Treinamentos obrigatórios (NR-10/12/35…): participação aprovada e vigente
  for (const r of f.requisitosTreinamento) {
    const t = r.treinamentoTipo;
    const parts = c.sstTreinamentos.filter((p) => p.aprovado && p.treinamento.tipoId === t.id).sort((a, b) => b.treinamento.data.getTime() - a.treinamento.data.getTime());
    const ultimo = parts[0] ?? null;
    if (!ultimo) { out.push({ ...base, tipo: "TREINAMENTO_FALTANDO", severidade: "ALTA", titulo: `Treinamento faltando: ${t.nome}`, referenciaId: t.id }); continue; }
    if (ultimo.validade) {
      const d = diasAte(ultimo.validade, hoje);
      if (d < 0) out.push({ ...base, tipo: "TREINAMENTO_VENCIDO", severidade: "ALTA", titulo: `Reciclagem vencida: ${t.nome}`, detalhe: `Venceu em ${ultimo.validade.toLocaleDateString("pt-BR")}`, referenciaId: t.id, vence: ultimo.validade });
      else if (d <= 60) out.push({ ...base, tipo: "TREINAMENTO_VENCE_EM_BREVE", severidade: "MEDIA", titulo: `Reciclagem em ${d} dia(s): ${t.nome}`, referenciaId: t.id, vence: ultimo.validade });
    }
  }
  return out;
}

/** Pendências das máquinas (NR-12) da empresa. */
export async function pendenciasMaquinas(empresaId: string): Promise<{ pendencias: PendenciaSst[]; totais: { total: number; conformes: number; emAdequacao: number; naoConformes: number; naoAvaliadas: number; interditadas: number } }> {
  const maquinas = await prismaSemEscopo.sstMaquina.findMany({ where: { empresaId, status: { not: "DESATIVADA" } }, select: { id: true, nome: true, local: true, status: true, protecoes: { select: { conforme: true } } } });
  const out: PendenciaSst[] = [];
  for (const m of maquinas) {
    const link = `/sst/maquinas/${m.id}`;
    const pend = m.protecoes.filter((p) => !p.conforme).length;
    if (m.status === "INTERDITADA") out.push({ tipo: "MAQUINA_INTERDITADA", severidade: "CRITICA", titulo: `${m.nome}: interditada`, detalhe: m.local ?? undefined, referenciaId: m.id, link });
    else if (m.status === "NAO_AVALIADA") out.push({ tipo: "MAQUINA_NAO_AVALIADA", severidade: "MEDIA", titulo: `${m.nome}: sem apreciação de risco`, detalhe: m.local ?? undefined, referenciaId: m.id, link });
    else if (m.status === "NAO_CONFORME" || m.status === "EM_ADEQUACAO" || pend > 0) out.push({ tipo: "MAQUINA_NAO_CONFORME", severidade: "ALTA", titulo: `${m.nome}: ${m.status === "EM_ADEQUACAO" ? "em adequação" : "não conforme"}${pend ? ` (${pend} proteção(ões) pendente(s))` : ""}`, detalhe: m.local ?? undefined, referenciaId: m.id, link });
  }
  const n = (s: string) => maquinas.filter((m) => m.status === s).length;
  return { pendencias: out, totais: { total: maquinas.length, conformes: n("CONFORME"), emAdequacao: n("EM_ADEQUACAO"), naoConformes: n("NAO_CONFORME"), naoAvaliadas: n("NAO_AVALIADA"), interditadas: n("INTERDITADA") } };
}

/** Pendências de incidentes, ações corretivas, inspeções e CIPA. */
export async function pendenciasProcessos(empresaId: string, nColaboradores: number, hoje = new Date()): Promise<{ pendencias: PendenciaSst[]; incidentes: { ano: number; comAfastamento: number; diasPerdidos: number; abertos: number } }> {
  const out: PendenciaSst[] = [];
  const inicioAno = new Date(hoje.getFullYear(), 0, 1);
  const incidentes = await prismaSemEscopo.sstIncidente.findMany({
    where: { empresaId },
    select: { id: true, numero: true, tipo: true, data: true, status: true, catNumero: true, diasAfastamento: true, acoes: { select: { id: true, descricao: true, prazo: true, concluidaEm: true } } },
  });
  for (const i of incidentes) {
    const link = `/sst/incidentes/${i.id}`;
    const exigeCat = i.tipo === "ACIDENTE_COM_AFASTAMENTO" || i.tipo === "DOENCA_OCUPACIONAL" || i.tipo === "TRAJETO";
    if (exigeCat && !i.catNumero) out.push({ tipo: "CAT_NAO_EMITIDA", severidade: "CRITICA", titulo: `${i.numero}: CAT não emitida`, detalhe: "Acidente com afastamento/trajeto/doença exige CAT até o 1º dia útil seguinte", referenciaId: i.id, vence: i.data, link });
    if (i.status !== "ENCERRADO" && i.acoes.length === 0 && diasAte(i.data, hoje) < -15) out.push({ tipo: "INCIDENTE_SEM_ACAO", severidade: "MEDIA", titulo: `${i.numero}: sem ação corretiva há mais de 15 dias`, referenciaId: i.id, link });
    for (const a of i.acoes) if (!a.concluidaEm && a.prazo && a.prazo.getTime() < hoje.getTime()) out.push({ tipo: "ACAO_ATRASADA", severidade: "ALTA", titulo: `${i.numero}: ação atrasada — ${a.descricao}`, referenciaId: a.id, vence: a.prazo, link });
  }
  // Inspeções: só a MAIS RECENTE de cada tipo+alvo conta (a anterior foi substituída).
  const inspecoes = await prismaSemEscopo.sstInspecao.findMany({ where: { empresaId }, orderBy: { data: "desc" }, select: { id: true, tipo: true, descricao: true, proxima: true, maquinaId: true, acoes: { select: { id: true, descricao: true, prazo: true, concluidaEm: true } } } });
  const vistas = new Set<string>();
  for (const ins of inspecoes) {
    for (const a of ins.acoes) if (!a.concluidaEm && a.prazo && a.prazo.getTime() < hoje.getTime()) out.push({ tipo: "ACAO_ATRASADA", severidade: "ALTA", titulo: `Inspeção ${ins.descricao}: ação atrasada — ${a.descricao}`, referenciaId: a.id, vence: a.prazo, link: "/sst/inspecoes" });
    const k = `${ins.tipo}|${ins.maquinaId ?? ins.descricao.toLowerCase()}`;
    if (vistas.has(k)) continue;
    vistas.add(k);
    if (!ins.proxima) continue;
    const d = diasAte(ins.proxima, hoje);
    if (d < 0) out.push({ tipo: "INSPECAO_ATRASADA", severidade: "ALTA", titulo: `Inspeção atrasada: ${ins.descricao}`, detalhe: `${ins.tipo} · prevista para ${ins.proxima.toLocaleDateString("pt-BR")}`, referenciaId: ins.id, vence: ins.proxima, link: "/sst/inspecoes" });
    else if (d <= 30) out.push({ tipo: "INSPECAO_VENCE_EM_BREVE", severidade: "MEDIA", titulo: `Inspeção em ${d} dia(s): ${ins.descricao}`, referenciaId: ins.id, vence: ins.proxima, link: "/sst/inspecoes" });
  }
  // CIPA (NR-05): obrigatória a partir de 20 empregados (dimensionamento
  // simplificado — o grau de risco muda o nº de membros, não a obrigação).
  if (nColaboradores >= 20) {
    const mandato = await prismaSemEscopo.sstCipaMandato.findFirst({ where: { empresaId, inicio: { lte: hoje }, fim: { gte: hoje } }, select: { id: true, fim: true } });
    if (!mandato) out.push({ tipo: "CIPA_SEM_MANDATO", severidade: "ALTA", titulo: "CIPA sem mandato vigente", detalhe: `${nColaboradores} empregados — NR-05 exige CIPA a partir de 20`, link: "/sst/cipa" });
    else if (diasAte(mandato.fim, hoje) <= 60) out.push({ tipo: "CIPA_MANDATO_VENCENDO", severidade: "MEDIA", titulo: `Mandato da CIPA termina em ${diasAte(mandato.fim, hoje)} dia(s) — convocar eleição`, vence: mandato.fim, link: "/sst/cipa" });
  }
  const doAno = incidentes.filter((i) => i.data >= inicioAno);
  return {
    pendencias: out,
    incidentes: { ano: doAno.length, comAfastamento: doAno.filter((i) => i.tipo === "ACIDENTE_COM_AFASTAMENTO").length, diasPerdidos: doAno.reduce((s, i) => s + (i.diasAfastamento ?? 0), 0), abertos: incidentes.filter((i) => i.status !== "ENCERRADO").length },
  };
}

// ── Comprovação dos treinamentos (por TURMA, não por colaborador) ──────────
/** Dias após a turma para cobrar a lista de presença assinada. */
export const LISTA_PRESENCA_DIAS = 3;
/** Dias de espera da emissão (solicitada) antes de virar pendência MÉDIA. */
export const CERTIFICADO_ESPERA_DIAS = 30;

/**
 * Pendências de comprovação das turmas já realizadas: lista de presença
 * assinada não anexada e certificados (tipo que emite) a solicitar / aguardando
 * emissão. Agregadas por turma ("NR-35 de 12/11: 5 a solicitar"). Só
 * participantes aprovados e ativos contam.
 */
export async function pendenciasComprovacaoTreinamentos(empresaId: string, hoje = new Date()): Promise<PendenciaSst[]> {
  const out: PendenciaSst[] = [];
  const turmas = await prismaSemEscopo.sstTreinamento.findMany({
    where: { empresaId, data: { lte: hoje } },
    select: {
      id: true, data: true, listaPresencaDocumentoId: true,
      tipo: { select: { nome: true, emiteCertificado: true } },
      participantes: { where: { aprovado: true, colaborador: { ativo: true } }, select: { certificadoDocumentoId: true, certificadoSolicitadoEm: true } },
    },
  });
  for (const t of turmas) {
    if (t.participantes.length === 0) continue;
    const rotulo = `${t.tipo.nome} de ${t.data.toLocaleDateString("pt-BR")}`;
    const link = `/sst/treinamentos?turma=${t.id}`;
    if (!t.listaPresencaDocumentoId && diasAte(t.data, hoje) <= -LISTA_PRESENCA_DIAS) {
      out.push({ tipo: "LISTA_PRESENCA_PENDENTE", severidade: "MEDIA", titulo: `${rotulo}: lista de presença assinada não anexada`, detalhe: `${t.participantes.length} participante(s)`, referenciaId: t.id, vence: t.data, link });
    }
    if (!t.tipo.emiteCertificado) continue;
    const semCert = t.participantes.filter((p) => !p.certificadoDocumentoId);
    const aSolicitar = semCert.filter((p) => !p.certificadoSolicitadoEm).length;
    const aguardando = semCert.filter((p) => p.certificadoSolicitadoEm);
    if (aSolicitar) out.push({ tipo: "CERTIFICADO_A_SOLICITAR", severidade: "MEDIA", titulo: `${rotulo}: ${aSolicitar} certificado(s) a solicitar`, detalhe: "Treinamento feito, emissão ainda não pedida", referenciaId: t.id, vence: t.data, link });
    if (aguardando.length) {
      const maisAntiga = aguardando.reduce((m, p) => (p.certificadoSolicitadoEm! < m ? p.certificadoSolicitadoEm! : m), aguardando[0].certificadoSolicitadoEm!);
      const dias = -diasAte(maisAntiga, hoje);
      out.push({ tipo: "CERTIFICADO_AGUARDANDO", severidade: dias > CERTIFICADO_ESPERA_DIAS ? "MEDIA" : "BAIXA", titulo: `${rotulo}: ${aguardando.length} certificado(s) aguardando emissão`, detalhe: `Solicitado há ${dias} dia(s)`, referenciaId: t.id, vence: maisAntiga, link });
    }
  }
  return out;
}

/** Semáforo resumido para listas. */
/** Afastamento em aberto hoje (p/ exibir "Afastado" no lugar do semáforo). */
export function afastamentoAtual(c: Pick<ColaboradorSst, "eventos">, hoje = new Date()) {
  const a = c.eventos?.find((e) => e.data.getTime() <= hoje.getTime() && (!e.dataFim || e.dataFim.getTime() > hoje.getTime()));
  return a ? { desde: a.data, ate: a.dataFim, motivo: a.motivo } : null;
}

export function semaforo(pend: PendenciaSst[]): "OK" | "ATENCAO" | "CRITICO" {
  if (pend.some((p) => p.severidade === "CRITICA" || p.severidade === "ALTA")) return "CRITICO";
  if (pend.length > 0) return "ATENCAO";
  return "OK";
}

// ── Obrigações documentais (GED) ────────────────────────────────────────────
export async function pendenciasObrigacoes(empresaId: string, hoje = new Date()): Promise<{ pendencias: PendenciaSst[]; obrigacoes: ObrigacaoResolvida[] }> {
  const obrigacoes = await prismaSemEscopo.sstObrigacao.findMany({
    where: { empresaId },
    orderBy: { nome: "asc" },
    include: { categoriaGed: { select: { id: true, nome: true, slug: true, pai: { select: { nome: true } } } }, responsavel: { select: { id: true, nome: true } } },
  });
  const out: PendenciaSst[] = [];
  const resolvidas: ObrigacaoResolvida[] = [];
  for (const o of obrigacoes) {
    // Documento vigente = o de validade mais distante (ou o mais recente sem validade) da categoria, na empresa.
    const doc = await prismaSemEscopo.documento.findFirst({
      where: { empresaId, categoriaId: o.categoriaGedId, status: { not: "ARQUIVADO" } },
      orderBy: [{ validade: { sort: "desc", nulls: "last" } }, { emissao: "desc" }],
      select: { id: true, titulo: true, validade: true, emissao: true, status: true },
    });
    const link = `/sst/obrigacoes`;
    let situacao: ObrigacaoResolvida["situacao"] = "VIGENTE";
    if (!doc) {
      situacao = "INEXISTENTE";
      out.push({ tipo: "OBRIGACAO_INEXISTENTE", severidade: "CRITICA", titulo: `${o.nome}: sem documento`, detalhe: o.norma ?? undefined, referenciaId: o.id, link });
    } else if (doc.validade) {
      const d = diasAte(doc.validade, hoje);
      if (d < 0) { situacao = "VENCIDA"; out.push({ tipo: "OBRIGACAO_VENCIDA", severidade: "CRITICA", titulo: `${o.nome}: vencido há ${-d} dia(s)`, referenciaId: o.id, vence: doc.validade, link }); }
      else if (d <= 60) { situacao = "VENCE_EM_BREVE"; out.push({ tipo: "OBRIGACAO_VENCE_EM_BREVE", severidade: "MEDIA", titulo: `${o.nome}: vence em ${d} dia(s)`, referenciaId: o.id, vence: doc.validade, link }); }
    }
    // Pasta do GED com o caminho ("SST › PGR (NR-01)").
    const cat = o.categoriaGed;
    resolvidas.push({ ...o, categoriaGed: { id: cat.id, slug: cat.slug, nome: cat.pai ? `${cat.pai.nome} › ${cat.nome}` : cat.nome }, documento: doc, situacao });
  }
  return { pendencias: out, obrigacoes: resolvidas };
}
export type ObrigacaoResolvida = {
  id: string; nome: string; norma: string | null; periodicidadeMeses: number | null; observacoes: string | null;
  categoriaGed: { id: string; nome: string; slug: string };
  responsavel: { id: string; nome: string } | null;
  documento: { id: string; titulo: string; validade: Date | null; emissao: Date | null; status: string } | null;
  situacao: "VIGENTE" | "VENCE_EM_BREVE" | "VENCIDA" | "INEXISTENTE";
};

// ── Conformidade da empresa (painel / cron) ─────────────────────────────────
/**
 * Colaboradores que a SST acompanha: os FUNCIONÁRIOS da empresa. Com
 * `prestadores`, inclui também os PRESTADORES de serviço — eles recebem EPI
 * (entrega e ficha), mas ficam fora dos indicadores e da conformidade da SST.
 */
export async function colaboradoresDaEmpresa(empresaId: string, opts: { prestadores?: boolean } = {}) {
  return prismaSemEscopo.colaborador.findMany({
    where: { empresas: { some: { id: empresaId } }, tipoColaborador: opts.prestadores ? { in: ["FUNCIONARIO", "PRESTADOR"] } : "FUNCIONARIO" },
    orderBy: { nome: "asc" },
    select: COLABORADOR_SST_SELECT,
  });
}

export async function conformidadeEmpresa(empresaId: string, hoje = new Date()) {
  const colabs = await colaboradoresDaEmpresa(empresaId);
  const porColaborador = colabs.map((c) => {
    const pend = pendenciasColaborador(c as unknown as ColaboradorSst, hoje);
    return { id: c.id, nome: c.nome, ativo: c.ativo, setor: c.setor?.nome ?? null, funcao: c.sstFuncoes[0]?.funcao.nome ?? null, pendencias: pend, semaforo: semaforo(pend), afastamento: afastamentoAtual(c as unknown as ColaboradorSst, hoje) };
  });
  const { pendencias: pendObrig, obrigacoes } = await pendenciasObrigacoes(empresaId, hoje);
  const { pendencias: pendMaq, totais: maquinas } = await pendenciasMaquinas(empresaId);
  const { pendencias: pendProc, incidentes } = await pendenciasProcessos(empresaId, porColaborador.filter((c) => c.ativo).length, hoje);
  const pendTrein = await pendenciasComprovacaoTreinamentos(empresaId, hoje);
  const todas = [...porColaborador.flatMap((c) => c.pendencias), ...pendObrig, ...pendMaq, ...pendProc, ...pendTrein];
  const porSeveridade = { CRITICA: 0, ALTA: 0, MEDIA: 0, BAIXA: 0 } as Record<SeveridadeSst, number>;
  const porTipo: Record<string, number> = {};
  for (const p of todas) { porSeveridade[p.severidade]++; porTipo[p.tipo] = (porTipo[p.tipo] ?? 0) + 1; }
  const ativos = porColaborador.filter((c) => c.ativo);
  return {
    empresaId,
    geradoEm: hoje,
    totais: {
      colaboradores: ativos.length,
      ok: ativos.filter((c) => c.semaforo === "OK").length,
      atencao: ativos.filter((c) => c.semaforo === "ATENCAO").length,
      critico: ativos.filter((c) => c.semaforo === "CRITICO").length,
      semFuncao: ativos.filter((c) => !c.funcao).length,
    },
    porSeveridade,
    porTipo,
    colaboradores: porColaborador,
    obrigacoes,
    maquinas,
    incidentes,
    pendencias: todas,
  };
}

// ── Indicadores (NBR 14280): TF = acidentes c/ afastamento × 1e6 / HHT;
// TG = dias perdidos × 1e6 / HHT. HHT = horas-homem trabalhadas do período
// (SstHorasMes; sem lançamento, estima empregados ativos × 220h).
export async function indicadoresAno(empresaId: string, ano: number) {
  const [horas, incidentes, nAtivos] = await Promise.all([
    prismaSemEscopo.sstHorasMes.findMany({ where: { empresaId, ano }, orderBy: { mes: "asc" } }),
    prismaSemEscopo.sstIncidente.findMany({ where: { empresaId, data: { gte: new Date(ano, 0, 1), lt: new Date(ano + 1, 0, 1) } }, select: { tipo: true, data: true, diasAfastamento: true } }),
    prismaSemEscopo.colaborador.count({ where: { empresas: { some: { id: empresaId } }, tipoColaborador: "FUNCIONARIO", ativo: true } }),
  ]);
  const meses = Array.from({ length: 12 }, (_, i) => {
    const mes = i + 1;
    const h = horas.find((x) => x.mes === mes);
    const horasMes = h ? Number(h.horas) : null;
    const estimadas = nAtivos * 220;
    const hht = horasMes ?? estimadas;
    const doMes = incidentes.filter((x) => x.data.getMonth() === i);
    const comAfast = doMes.filter((x) => x.tipo === "ACIDENTE_COM_AFASTAMENTO").length;
    const semAfast = doMes.filter((x) => x.tipo === "ACIDENTE_SEM_AFASTAMENTO").length;
    const dias = doMes.reduce((a, x) => a + (x.diasAfastamento ?? 0), 0);
    return {
      mes, horas: horasMes, estimadas, empregados: h?.empregados ?? null, estimado: horasMes == null,
      ocorrencias: doMes.length, comAfastamento: comAfast, semAfastamento: semAfast, quaseAcidentes: doMes.filter((x) => x.tipo === "QUASE_ACIDENTE").length, diasPerdidos: dias,
      tf: hht > 0 ? Math.round((comAfast * 1_000_000 / hht) * 100) / 100 : null,
      tg: hht > 0 ? Math.round((dias * 1_000_000 / hht) * 100) / 100 : null,
    };
  });
  const hoje = new Date();
  const ateAgora = ano < hoje.getFullYear() ? meses : meses.filter((m) => m.mes <= hoje.getMonth() + 1);
  const hhtAno = ateAgora.reduce((a, m) => a + (m.horas ?? m.estimadas), 0);
  const comAfastAno = ateAgora.reduce((a, m) => a + m.comAfastamento, 0);
  const diasAno = ateAgora.reduce((a, m) => a + m.diasPerdidos, 0);
  return {
    ano, empregadosAtivos: nAtivos, meses,
    acumulado: { hht: hhtAno, ocorrencias: ateAgora.reduce((a, m) => a + m.ocorrencias, 0), comAfastamento: comAfastAno, diasPerdidos: diasAno, tf: hhtAno > 0 ? Math.round((comAfastAno * 1_000_000 / hhtAno) * 100) / 100 : null, tg: hhtAno > 0 ? Math.round((diasAno * 1_000_000 / hhtAno) * 100) / 100 : null, mesesEstimados: ateAgora.filter((m) => m.estimado).length },
  };
}

/** Grava a foto do dia (idempotente por empresa+dia). */
export async function gravarSnapshot(empresaId: string, c: Awaited<ReturnType<typeof conformidadeEmpresa>>) {
  const dia = new Date(Date.UTC(c.geradoEm.getFullYear(), c.geradoEm.getMonth(), c.geradoEm.getDate()));
  const totais = { ...c.totais, porSeveridade: c.porSeveridade, porTipo: c.porTipo, maquinas: c.maquinas, incidentes: c.incidentes, obrigacoes: c.obrigacoes.map((o) => ({ nome: o.nome, situacao: o.situacao })) };
  await prismaSemEscopo.sstConformidadeSnapshot.upsert({ where: { empresaId_data: { empresaId, data: dia } }, create: { empresaId, data: dia, totais }, update: { totais } });
}
