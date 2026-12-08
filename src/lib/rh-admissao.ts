// RH — admissão, onboarding e experiência (docs/rh-ciclo-vida-prd.md, fase 2).
// A admissão nasce com o colaborador em PRÉ-ADMISSÃO (inativo, sem data de
// admissão): o SST precisa do cadastro para agendar e registrar o ASO
// admissional. Concluir exige documentos obrigatórios e ASO apto (NR-07; exceção
// só ADMIN c/ motivo) e então ativa o colaborador, lança o ADMISSAO, vincula a
// função SST, a escala e cria os marcos da experiência.
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { aplicarEvento } from "@/lib/colaborador-eventos";
import { garantirModeloChecklist, iniciarDesligamento, PRAZO_RESCISAO_DIAS, somaDias } from "@/lib/rh-desligamento";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { TIPOS_CONTRATO, soDigitos } from "@/lib/rh-admissao-const";

type Tx = Prisma.TransactionClient;
export const PROCESSO_ADMISSAO = "ADMISSAO";
const dia = (d: Date) => d.toISOString().slice(0, 10);

/** Colaborador com o mesmo CPF (comparação por dígitos — o cadastro guarda formatado). */
export async function colaboradorPorCpf(cpf: string) {
  const d = soDigitos(cpf);
  if (d.length !== 11) return null;
  const candidatos = await prismaSemEscopo.colaborador.findMany({
    where: { cpf: { not: null } },
    select: {
      id: true, nome: true, cpf: true, ativo: true, dataAdmissao: true, dataDemissao: true, tipoColaborador: true,
      cargo: true, cargoId: true, setorId: true, setor: { select: { nome: true } },
      rhDesligamentos: { where: { status: { in: ["EM_ANDAMENTO", "CONCLUIDO"] } }, orderBy: { dataDesligamento: "desc" }, take: 1, select: { numero: true, dataDesligamento: true, elegivelRecontratacao: true, motivoNaoElegivel: true, tipo: true } },
      rhAdmissoes: { where: { status: "EM_ANDAMENTO" }, select: { id: true, numero: true } },
    },
  });
  return candidatos.find((c) => soDigitos(c.cpf) === d) ?? null;
}

/** Gera as tarefas da admissão (prazo relativo à data prevista de início). */
export async function gerarTarefasAdmissao(tx: Tx, a: { id: string; empresaId: string; colaboradorId: string; dataPrevistaInicio: Date }, funcionario: boolean) {
  const ja = await tx.rhTarefa.count({ where: { processoTipo: PROCESSO_ADMISSAO, processoId: a.id } });
  if (ja > 0) return;
  const modelo = await garantirModeloChecklist(a.empresaId, PROCESSO_ADMISSAO);
  const itens = modelo.itens.filter((it) => funcionario || !it.somenteFuncionario);
  await tx.rhTarefa.createMany({
    data: itens.map((it) => ({
      processoTipo: PROCESSO_ADMISSAO, processoId: a.id, colaboradorId: a.colaboradorId, ordem: it.ordem,
      titulo: it.titulo, area: it.area, prazo: somaDias(a.dataPrevistaInicio, it.prazoDias), obrigatorio: it.obrigatorio, acao: it.acao,
    })),
  });
}

export async function reprogramarTarefasAdmissao(tx: Tx, admissaoId: string, deltaDias: number) {
  if (!deltaDias) return;
  const ts = await tx.rhTarefa.findMany({ where: { processoTipo: PROCESSO_ADMISSAO, processoId: admissaoId, concluidaEm: null }, select: { id: true, prazo: true } });
  for (const t of ts) await tx.rhTarefa.update({ where: { id: t.id }, data: { prazo: somaDias(t.prazo, deltaDias) } });
}

// ── Situação (documentos, ASO, EPI, integração, treinamentos) ───────────────

export type SituacaoAdmissao = {
  docsPendentes: string[];
  aso: { id: string; data: Date; resultado: string } | null;
  asoInapto: boolean;
  agendamento: { id: string; data: Date; periodo: string; status: string; clinica: string } | null;
  episFaltando: string[];
  integracao: { feita: boolean; tipoExiste: boolean };
  treinamentosFaltando: string[];
  usuario: { id: string; email: string } | null;
  podeConcluir: boolean;
  bloqueios: string[];
};

export async function situacaoAdmissao(admissaoId: string): Promise<SituacaoAdmissao | null> {
  const a = await prismaSemEscopo.rhAdmissao.findUnique({
    where: { id: admissaoId },
    select: {
      id: true, empresaId: true, colaboradorId: true, tipoColaborador: true, sstFuncaoId: true, dataPrevistaInicio: true, asoExcecaoMotivo: true,
      documentos: { select: { nome: true, obrigatorio: true, status: true } },
      colaborador: { select: { usuario: { select: { id: true, email: true } } } },
    },
  });
  if (!a) return null;
  const funcionario = a.tipoColaborador === "FUNCIONARIO";
  const desde = somaDias(a.dataPrevistaInicio, -120);
  const [asos, agendamento, funcao, entregas, participacoes, tipoIntegracao] = await Promise.all([
    prismaSemEscopo.sstAso.findMany({ where: { colaboradorId: a.colaboradorId, tipo: "ADMISSIONAL", data: { gte: desde } }, orderBy: { data: "desc" }, select: { id: true, data: true, resultado: true } }),
    prismaSemEscopo.sstAgendamento.findFirst({ where: { colaboradorId: a.colaboradorId, tipoAso: "ADMISSIONAL", status: { not: "CANCELADO" } }, orderBy: { createdAt: "desc" }, select: { id: true, data: true, periodo: true, status: true, clinica: { select: { nome: true } } } }),
    a.sstFuncaoId ? prismaSemEscopo.sstFuncao.findUnique({
      where: { id: a.sstFuncaoId },
      select: { requisitosEpi: { where: { obrigatorio: true }, select: { epi: { select: { id: true, nome: true } } } }, requisitosTreinamento: { select: { treinamentoTipo: { select: { id: true, nome: true } } } } },
    }) : null,
    prismaSemEscopo.sstEpiEntrega.findMany({ where: { colaboradorId: a.colaboradorId }, orderBy: { data: "desc" }, select: { epiId: true, tipo: true } }),
    prismaSemEscopo.sstTreinamentoParticipante.findMany({ where: { colaboradorId: a.colaboradorId, aprovado: true }, select: { validade: true, treinamento: { select: { tipoId: true, tipo: { select: { nome: true } } } } } }),
    prismaSemEscopo.sstTreinamentoTipo.findFirst({ where: { empresaId: a.empresaId, ativo: true, nome: { contains: "integra", mode: "insensitive" } }, select: { id: true } }),
  ]);
  const hoje = new Date();
  const docsPendentes = a.documentos.filter((d) => d.obrigatorio && d.status === "PENDENTE").map((d) => d.nome);
  const aso = asos.find((x) => x.resultado !== "INAPTO") ?? null;
  const asoInapto = !aso && asos.some((x) => x.resultado === "INAPTO");
  const ultimaPorEpi = new Map<string, string>();
  for (const e of entregas) if (!ultimaPorEpi.has(e.epiId)) ultimaPorEpi.set(e.epiId, e.tipo);
  const episFaltando = (funcao?.requisitosEpi ?? []).filter((r) => { const t = ultimaPorEpi.get(r.epi.id); return !t || t === "DEVOLUCAO"; }).map((r) => r.epi.nome);
  const valido = (p: { validade: Date | null }) => !p.validade || p.validade >= hoje;
  const integracaoFeita = participacoes.some((p) => /integra/i.test(p.treinamento.tipo.nome));
  const treinamentosFaltando = (funcao?.requisitosTreinamento ?? [])
    .filter((r) => !participacoes.some((p) => p.treinamento.tipoId === r.treinamentoTipo.id && valido(p)))
    .map((r) => r.treinamentoTipo.nome);
  const bloqueios: string[] = [];
  if (docsPendentes.length) bloqueios.push(`Documentos obrigatórios pendentes: ${docsPendentes.join(", ")}`);
  if (funcionario && !aso && !a.asoExcecaoMotivo) bloqueios.push(asoInapto ? "ASO admissional INAPTO" : "Sem ASO admissional apto (NR-07)");
  return {
    docsPendentes, aso: aso ? { id: aso.id, data: aso.data, resultado: aso.resultado } : null, asoInapto,
    agendamento: agendamento ? { id: agendamento.id, data: agendamento.data, periodo: agendamento.periodo, status: agendamento.status, clinica: agendamento.clinica.nome } : null,
    episFaltando, integracao: { feita: integracaoFeita, tipoExiste: !!tipoIntegracao }, treinamentosFaltando,
    usuario: a.colaborador.usuario, podeConcluir: bloqueios.length === 0, bloqueios,
  };
}

/** Reavalia as tarefas automáticas da admissão (idempotente). */
export async function sincronizarTarefasAdmissao(admissaoId: string) {
  const s = await situacaoAdmissao(admissaoId);
  if (!s) return null;
  const a = await prismaSemEscopo.rhAdmissao.findUnique({ where: { id: admissaoId }, select: { sstFuncaoId: true, status: true } });
  if (a?.status === "CANCELADA") return s;
  const tarefas = await prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_ADMISSAO, processoId: admissaoId, acao: { not: null } } });
  const agora = new Date();
  for (const t of tarefas) {
    if (t.dispensadaMotivo && !t.automatica) continue;
    let ok: boolean | null = null; let motivo: string | null = null;
    switch (t.acao) {
      case "DOCUMENTOS": ok = s.docsPendentes.length === 0; break;
      case "ASO": ok = !!s.aso; break;
      case "EPI": ok = s.episFaltando.length === 0; if (ok && !a?.sstFuncaoId) motivo = "Sem função SST — nenhum EPI obrigatório"; break;
      case "INTEGRACAO": ok = s.integracao.tipoExiste ? s.integracao.feita : null; break; // sem tipo "Integração" no SST: fica manual
      case "USUARIO_ERP": ok = !!s.usuario; break;
      case "TREINAMENTOS_CARGO": ok = s.treinamentosFaltando.length === 0; if (ok && !a?.sstFuncaoId) motivo = "Sem função SST — nenhum treinamento exigido"; break;
      default: continue;
    }
    if (ok === null) continue;
    if (ok && !t.concluidaEm) {
      await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: agora, concluidaPor: "automático", automatica: true, dispensadaMotivo: motivo } });
    } else if (!ok && t.concluidaEm && t.automatica) {
      await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: null, concluidaPor: null, automatica: false, dispensadaMotivo: null } });
    }
  }
  return s;
}

// ── Conclusão ────────────────────────────────────────────────────────────────

/**
 * Conclui a admissão: ativa o colaborador c/ cargo/setor/vínculo, lança o
 * ADMISSAO, escala, função SST e marcos de experiência. Chamar só depois de
 * conferir situacaoAdmissao().podeConcluir.
 */
export async function concluirAdmissao(admissaoId: string, dataInicio: Date, usuarioNome: string) {
  return prismaSemEscopo.$transaction(async (tx) => {
    const a = await tx.rhAdmissao.findUnique({ where: { id: admissaoId }, include: { cargo: { select: { nome: true, classificacaoCusto: true } } } });
    if (!a || a.status !== "EM_ANDAMENTO") throw new Error("Admissão não está em andamento.");
    const tipoContrato = TIPOS_CONTRATO[a.tipoContrato];
    await tx.colaborador.update({
      where: { id: a.colaboradorId },
      data: {
        ativo: true, dataDemissao: null, tipoColaborador: a.tipoColaborador,
        ...(a.cargoId ? { cargoId: a.cargoId, cargo: a.cargo?.nome ?? undefined } : {}),
        ...(a.setorId ? { setorId: a.setorId } : {}),
        ...(a.cargo?.classificacaoCusto ? { classificacaoCusto: a.cargo.classificacaoCusto } : {}),
        empresas: { connect: { id: a.empresaId } },
      },
    });
    const existente = (await tx.colaboradorEvento.findMany({ where: { colaboradorId: a.colaboradorId, tipo: "ADMISSAO" }, select: { id: true, data: true } }))
      .find((e) => dia(e.data) === dia(dataInicio));
    if (!existente) {
      await tx.colaboradorEvento.create({
        data: {
          colaboradorId: a.colaboradorId, tipo: "ADMISSAO", data: dataInicio,
          detalhes: { admissaoId: a.id, numero: a.numero, cargo: a.cargo?.nome ?? null, salario: a.salario?.toString() ?? null, tipoContrato: a.tipoContrato, recontratacao: a.recontratacao },
          observacao: `${a.numero}${a.recontratacao ? " — recontratação" : ""}`, criadoPor: usuarioNome,
        },
      });
    }
    await aplicarEvento(tx, { colaboradorId: a.colaboradorId, tipo: "ADMISSAO", data: dataInicio });
    if (a.horarioId) {
      const ja = await tx.colaboradorEscala.findFirst({ where: { colaboradorId: a.colaboradorId, data: dataInicio } });
      if (!ja) await tx.colaboradorEscala.create({ data: { colaboradorId: a.colaboradorId, horarioId: a.horarioId, data: dataInicio } });
    }
    if (a.sstFuncaoId) {
      const vigente = await tx.sstColaboradorFuncao.findFirst({ where: { colaboradorId: a.colaboradorId, fim: null }, select: { id: true, funcaoId: true } });
      if (vigente?.funcaoId !== a.sstFuncaoId) {
        if (vigente) await tx.sstColaboradorFuncao.update({ where: { id: vigente.id }, data: { fim: dataInicio } });
        await tx.sstColaboradorFuncao.create({ data: { colaboradorId: a.colaboradorId, funcaoId: a.sstFuncaoId, inicio: dataInicio } });
      }
    }
    if (tipoContrato?.experiencia && a.tipoColaborador === "FUNCIONARIO") {
      await tx.rhExperienciaDecisao.deleteMany({ where: { admissaoId: a.id, decisao: null } });
      await tx.rhExperienciaDecisao.create({ data: { empresaId: a.empresaId, colaboradorId: a.colaboradorId, admissaoId: a.id, marco: 1, venceEm: somaDias(dataInicio, a.experienciaDias1 - 1) } });
      if (a.experienciaDias2 > 0) {
        await tx.rhExperienciaDecisao.create({ data: { empresaId: a.empresaId, colaboradorId: a.colaboradorId, admissaoId: a.id, marco: 2, venceEm: somaDias(dataInicio, a.experienciaDias1 + a.experienciaDias2 - 1) } });
      }
    }
    // Prazos das tarefas que ainda faltam acompanham o início real.
    const delta = Math.round((dataInicio.getTime() - a.dataPrevistaInicio.getTime()) / 86_400_000);
    await reprogramarTarefasAdmissao(tx, a.id, delta);
    await tx.rhAdmissao.update({ where: { id: a.id }, data: { status: "CONCLUIDA", dataInicio, concluidaEm: new Date(), atualizadoPor: usuarioNome } });
  });
}

// ── Experiência ──────────────────────────────────────────────────────────────

/**
 * Decide um marco da experiência:
 *  EFETIVAR  → contrato segue indeterminado; o marco 2 (se pendente) vira "não se aplica".
 *  PRORROGAR → só no marco 1 (CLT: uma única prorrogação); cria/ajusta o marco 2 (total ≤ 90 dias).
 *  ENCERRAR  → abre um desligamento TERMINO_EXPERIENCIA na data do vencimento (ou a informada).
 */
export async function decidirExperiencia(opts: {
  id: string; decisao: "EFETIVAR" | "PRORROGAR" | "ENCERRAR"; observacao?: string | null; diasProrrogacao?: number | null;
  dataTermino?: Date | null; usuarioId: string; usuarioNome: string;
}): Promise<{ ok: true; desligamentoId?: string } | { ok: false; erro: string }> {
  const m = await prismaSemEscopo.rhExperienciaDecisao.findUnique({ where: { id: opts.id }, include: { admissao: { select: { experienciaDias1: true, dataInicio: true } } } });
  if (!m) return { ok: false, erro: "Marco não encontrado." };
  if (m.decisao) return { ok: false, erro: "Este marco já foi decidido." };
  const base = { decididoPorId: opts.usuarioId, decididoPor: opts.usuarioNome, decididoEm: new Date(), observacao: opts.observacao?.trim() || null };

  if (opts.decisao === "PRORROGAR") {
    if (m.marco !== 1) return { ok: false, erro: "A CLT permite uma única prorrogação — só no 1º marco." };
    const inicio = m.admissao?.dataInicio;
    const dias1 = m.admissao?.experienciaDias1 ?? 45;
    const dias2 = Number(opts.diasProrrogacao) || 0;
    if (!inicio) return { ok: false, erro: "Admissão sem data de início." };
    if (dias2 <= 0 || dias1 + dias2 > 90) return { ok: false, erro: `Prorrogação de 1 a ${90 - dias1} dias (máximo 90 no total).` };
    await prismaSemEscopo.$transaction(async (tx) => {
      await tx.rhExperienciaDecisao.update({ where: { id: m.id }, data: { ...base, decisao: "PRORROGAR" } });
      const venceEm = somaDias(inicio, dias1 + dias2 - 1);
      const m2 = await tx.rhExperienciaDecisao.findFirst({ where: { colaboradorId: m.colaboradorId, admissaoId: m.admissaoId, marco: 2 } });
      if (m2) await tx.rhExperienciaDecisao.update({ where: { id: m2.id }, data: { venceEm, decisao: null, avisoDias: null } });
      else await tx.rhExperienciaDecisao.create({ data: { empresaId: m.empresaId, colaboradorId: m.colaboradorId, admissaoId: m.admissaoId, marco: 2, venceEm } });
      if (m.admissaoId) await tx.rhAdmissao.update({ where: { id: m.admissaoId }, data: { experienciaDias2: dias2 } });
    });
    return { ok: true };
  }

  if (opts.decisao === "EFETIVAR") {
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.rhExperienciaDecisao.update({ where: { id: m.id }, data: { ...base, decisao: "EFETIVAR" } }),
      prismaSemEscopo.rhExperienciaDecisao.updateMany({ where: { colaboradorId: m.colaboradorId, admissaoId: m.admissaoId, marco: { gt: m.marco }, decisao: null }, data: { decisao: "NAO_SE_APLICA", decididoEm: new Date(), decididoPor: opts.usuarioNome, observacao: "Efetivado no marco anterior" } }),
    ]);
    return { ok: true };
  }

  // ENCERRAR → desligamento (término da experiência: sem aviso, sem aprovação).
  const aberto = await prismaSemEscopo.rhDesligamento.findFirst({ where: { colaboradorId: m.colaboradorId, status: { in: ["SOLICITADO", "EM_ANDAMENTO"] } }, select: { numero: true } });
  if (aberto) return { ok: false, erro: `Já existe o desligamento ${aberto.numero} em aberto.` };
  const termino = opts.dataTermino ?? m.venceEm;
  const hoje = new Date();
  const numero = generateSimpleDocNumber("DES", await proximaSequenciaDaEmpresa(m.empresaId, "DES"));
  const d = await prismaSemEscopo.rhDesligamento.create({
    data: {
      empresaId: m.empresaId, numero, colaboradorId: m.colaboradorId, tipo: "TERMINO_EXPERIENCIA", iniciativa: "EMPRESA", avisoPrevio: "NAO_SE_APLICA",
      dataComunicacao: termino < hoje ? termino : hoje, dataDesligamento: termino, prazoRescisao: somaDias(termino, PRAZO_RESCISAO_DIAS),
      motivoResumo: opts.observacao?.trim() || `Experiência encerrada no ${m.marco}º marco`, status: "EM_ANDAMENTO",
      solicitadoPorId: opts.usuarioId, criadoPor: opts.usuarioNome,
    },
    select: { id: true },
  });
  await prismaSemEscopo.$transaction([
    prismaSemEscopo.rhExperienciaDecisao.update({ where: { id: m.id }, data: { ...base, decisao: "ENCERRAR", desligamentoId: d.id } }),
    prismaSemEscopo.rhExperienciaDecisao.updateMany({ where: { colaboradorId: m.colaboradorId, admissaoId: m.admissaoId, marco: { gt: m.marco }, decisao: null }, data: { decisao: "NAO_SE_APLICA", decididoEm: new Date(), decididoPor: opts.usuarioNome, observacao: "Contrato encerrado no marco anterior" } }),
  ]);
  await iniciarDesligamento(d.id, opts.usuarioNome);
  return { ok: true, desligamentoId: d.id };
}
