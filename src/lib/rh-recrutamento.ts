// Recrutamento e seleção (docs/rh-ciclo-vida-prd.md, fase 3): banco de talentos
// do grupo (RhCandidato, não escopado), vagas por empresa, candidaturas em funil.
// LGPD: consentimento + retenção de 12 meses do último contato; vencido, o cron
// anonimiza o candidato e apaga o currículo de verdade (sem lixeira).
import { createHash, randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { notificarUsuario } from "@/lib/notificacoes";
import { sendTelegramDM, escMD } from "@/lib/telegram";
import { deleteBlob } from "@/lib/blob";
import { driveAtivo, moverParaLixeira } from "@/lib/drive";
import { colaboradorPorCpf } from "@/lib/rh-admissao";
import { soDigitos } from "@/lib/rh-admissao-const";
import { MOTIVOS_VAGA, RETENCAO_MESES, soDigitosTel } from "@/lib/rh-recrutamento-const";

export { aprovadorDoProcessoRh } from "@/lib/rh-desligamento";

export const retencaoNova = (de = new Date()) => { const d = new Date(de); d.setMonth(d.getMonth() + RETENCAO_MESES); return d; };

export function slugVaga(titulo: string) {
  const base = titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "vaga";
  return `${base}-${randomBytes(3).toString("hex")}`;
}

export const hashIp = (ip: string) => createHash("sha256").update(`${ip}|${process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "rh-vagas"}`).digest("hex").slice(0, 32);

export type DadosCandidato = {
  nome: string; cpf?: string | null; email?: string | null; telefone?: string | null; cidade?: string | null; bairro?: string | null;
  dataNascimento?: Date | null; origem?: string | null; indicadoPorId?: string | null; cargoInteresse?: string | null;
  pretensaoSalarial?: number | null; observacoes?: string | null; curriculoDocumentoId?: string | null; consentimento?: boolean;
};

const normCpf = (v?: string | null) => { const d = soDigitos(v ?? ""); return d.length === 11 ? d : null; };
const normEmail = (v?: string | null) => (v ?? "").trim().toLowerCase() || null;
const normTel = (v?: string | null) => { const d = soDigitosTel(v); return d.length >= 10 ? d : null; };

/** Deduplicação: CPF → e-mail → telefone (só candidatos não anonimizados). */
export async function acharCandidato(d: { cpf?: string | null; email?: string | null; telefone?: string | null }) {
  const cpf = normCpf(d.cpf), email = normEmail(d.email), tel = normTel(d.telefone);
  if (cpf) { const c = await prismaSemEscopo.rhCandidato.findUnique({ where: { cpf } }); if (c) return c; }
  if (email) { const c = await prismaSemEscopo.rhCandidato.findFirst({ where: { email, anonimizadoEm: null }, orderBy: { updatedAt: "desc" } }); if (c) return c; }
  if (tel) { const c = await prismaSemEscopo.rhCandidato.findFirst({ where: { telefone: tel, anonimizadoEm: null }, orderBy: { updatedAt: "desc" } }); if (c) return c; }
  return null;
}

/** Cria ou atualiza (campos vazios não apagam o que já existe) e renova a retenção. */
export async function salvarCandidato(d: DadosCandidato, autor: string | null) {
  const existente = await acharCandidato(d);
  const cpf = normCpf(d.cpf);
  const ex = cpf ? await colaboradorPorCpf(cpf) : null;
  const agora = new Date();
  const dados = {
    nome: d.nome.trim(),
    ...(cpf ? { cpf } : {}),
    ...(normEmail(d.email) ? { email: normEmail(d.email) } : {}),
    ...(normTel(d.telefone) ? { telefone: normTel(d.telefone) } : {}),
    ...(d.cidade?.trim() ? { cidade: d.cidade.trim() } : {}),
    ...(d.bairro?.trim() ? { bairro: d.bairro.trim() } : {}),
    ...(d.dataNascimento ? { dataNascimento: d.dataNascimento } : {}),
    ...(d.indicadoPorId ? { indicadoPorId: d.indicadoPorId } : {}),
    ...(d.cargoInteresse?.trim() ? { cargoInteresse: d.cargoInteresse.trim() } : {}),
    ...(d.pretensaoSalarial ? { pretensaoSalarial: d.pretensaoSalarial } : {}),
    ...(d.observacoes?.trim() ? { observacoes: d.observacoes.trim() } : {}),
    ...(d.curriculoDocumentoId ? { curriculoDocumentoId: d.curriculoDocumentoId } : {}),
    ...(d.consentimento ? { consentimentoEm: agora } : {}),
    ...(ex ? { colaboradorId: ex.id } : {}),
    retencaoAte: retencaoNova(agora),
    anonimizadoEm: null,
  };
  if (existente) {
    // Currículo novo substitui o antigo: o antigo é apagado.
    if (d.curriculoDocumentoId && existente.curriculoDocumentoId && existente.curriculoDocumentoId !== d.curriculoDocumentoId) {
      await apagarDocumentoDefinitivo(existente.curriculoDocumentoId).catch(() => {});
    }
    return prismaSemEscopo.rhCandidato.update({ where: { id: existente.id }, data: { ...dados, atualizadoPor: autor } });
  }
  return prismaSemEscopo.rhCandidato.create({ data: { ...dados, origem: d.origem || "OUTRO", criadoPor: autor } });
}

/** Selo de ex-colaborador e alerta de não elegível (motivo só p/ quem tem o módulo rh). */
export async function situacaoExColaborador(candidato: { cpf: string | null; colaboradorId: string | null }) {
  const ex = candidato.cpf ? await colaboradorPorCpf(candidato.cpf) : null;
  if (!ex) return null;
  const ult = ex.rhDesligamentos[0];
  return {
    colaboradorId: ex.id, nome: ex.nome, ativo: ex.ativo, dataDemissao: ex.dataDemissao,
    naoElegivel: ult ? !ult.elegivelRecontratacao : false, motivoNaoElegivel: ult?.motivoNaoElegivel ?? null, desligamento: ult?.numero ?? null,
  };
}

/** Apaga o documento do GED de verdade (binário + registro) — LGPD, sem lixeira. */
export async function apagarDocumentoDefinitivo(documentoId: string) {
  const doc = await prismaSemEscopo.documento.findUnique({ where: { id: documentoId }, select: { id: true, versoes: { select: { provider: true, url: true, driveFileId: true } } } });
  if (!doc) return;
  for (const v of doc.versoes) {
    if (v.provider === "DRIVE" && v.driveFileId && driveAtivo()) await moverParaLixeira(v.driveFileId).catch(() => {});
    else if (v.url) await deleteBlob(v.url);
  }
  await prismaSemEscopo.documento.update({ where: { id: doc.id }, data: { versaoVigenteId: null } }).catch(() => {});
  await prismaSemEscopo.documento.delete({ where: { id: doc.id } }).catch(() => {});
}

/** Anonimiza (a pedido do titular ou por retenção vencida). Mantém o histórico do funil sem dados pessoais. */
export async function anonimizarCandidato(id: string) {
  const c = await prismaSemEscopo.rhCandidato.findUnique({ where: { id }, select: { curriculoDocumentoId: true } });
  if (!c) return;
  if (c.curriculoDocumentoId) await apagarDocumentoDefinitivo(c.curriculoDocumentoId);
  await prismaSemEscopo.$transaction([
    prismaSemEscopo.rhCandidato.update({
      where: { id },
      data: { nome: "Candidato anonimizado", cpf: null, email: null, telefone: null, bairro: null, dataNascimento: null, observacoes: null, pretensaoSalarial: null, curriculoDocumentoId: null, indicadoPorId: null, anonimizadoEm: new Date(), retencaoAte: null },
    }),
    prismaSemEscopo.rhCandidaturaEvento.updateMany({ where: { candidatura: { candidatoId: id } }, data: { texto: null, proposta: Prisma.DbNull } }),
  ]);
}

/** Cron: retenção vencida e sem processo em andamento → anonimiza. Contratados ficam (o dado vive no cadastro). */
export async function anonimizarCandidatosVencidos(): Promise<number> {
  const vencidos = await prismaSemEscopo.rhCandidato.findMany({
    where: { anonimizadoEm: null, retencaoAte: { lt: new Date() }, colaboradorId: null, candidaturas: { none: { situacao: "EM_ANDAMENTO" } } },
    select: { id: true }, take: 200,
  });
  for (const c of vencidos) await anonimizarCandidato(c.id).catch((e) => console.error("[rh] anonimizar", c.id, e));
  return vencidos.length;
}

/** Candidatura vira CONTRATADO ao criar a admissão; fecha a vaga se completou. */
export async function vincularCandidaturaAdmissao(candidaturaId: string, admissaoId: string, colaboradorId: string, autor: string | null) {
  const c = await prismaSemEscopo.rhCandidatura.update({
    where: { id: candidaturaId },
    data: { situacao: "CONTRATADO", admissaoId, eventos: { create: { tipo: "CONTRATADO", texto: "Admissão aberta", autor } } },
    select: { vagaId: true, candidatoId: true },
  });
  await prismaSemEscopo.rhCandidato.update({ where: { id: c.candidatoId }, data: { colaboradorId } }).catch(() => {});
  await fecharVagaSeCompleta(c.vagaId, autor);
}

export async function fecharVagaSeCompleta(vagaId: string, autor: string | null) {
  const v = await prismaSemEscopo.rhVaga.findUnique({ where: { id: vagaId }, select: { quantidade: true, status: true, _count: { select: { candidaturas: { where: { situacao: "CONTRATADO" } } } } } });
  if (!v || v.status === "PREENCHIDA" || v._count.candidaturas < v.quantidade) return false;
  const abertas = await prismaSemEscopo.rhCandidatura.findMany({ where: { vagaId, situacao: "EM_ANDAMENTO" }, select: { id: true } });
  await prismaSemEscopo.$transaction([
    prismaSemEscopo.rhVaga.update({ where: { id: vagaId }, data: { status: "PREENCHIDA", publicada: false, fechadaEm: new Date(), atualizadoPor: autor } }),
    ...abertas.map((a) => prismaSemEscopo.rhCandidatura.update({
      where: { id: a.id },
      data: { situacao: "REPROVADO", motivoReprovacao: "VAGA_PREENCHIDA", eventos: { create: { tipo: "REPROVADO", texto: "Vaga preenchida — volta ao banco de talentos", autor } } },
    })),
  ]);
  return true;
}

export async function avisarAprovadorRequisicao(aprovadorId: string, r: { numero: string; quantidade: number; motivo: string }, cargo: string, solicitante: string, foraDaFaixa: boolean) {
  const txt = `${solicitante} pediu ${r.quantidade} vaga(s) de ${cargo} (${MOTIVOS_VAGA[r.motivo] ?? r.motivo}) — ${r.numero}${foraDaFaixa ? " · salário FORA da faixa do cargo" : ""}.`;
  await notificarUsuario({ usuarioId: aprovadorId, tipo: "REQUISICAO_VAGA_SOLICITADA", titulo: "Requisição de vaga aguardando aprovação", mensagem: txt, link: "/aprovacoes#requisicoes" });
  try {
    const u = await prismaSemEscopo.usuario.findUnique({ where: { id: aprovadorId }, select: { colaborador: { select: { telegramChatId: true } } } });
    const chat = u?.colaborador?.telegramChatId;
    if (chat) await sendTelegramDM(chat, { text: `👋 *Requisição de vaga aguardando aprovação*\n${escMD(txt)}\nAprove ou reprove em Minhas Aprovações\\.` });
  } catch { /* best-effort */ }
}

/** Avisa o entrevistador (sino + Telegram). */
export async function avisarEntrevistador(usuarioId: string, candidato: string, vaga: string, quando: Date, link: string) {
  const dt = quando.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  await notificarUsuario({ usuarioId, tipo: "RH_ENTREVISTA", titulo: "Entrevista agendada", mensagem: `${candidato} — ${vaga}, ${dt}.`, link });
  try {
    const u = await prismaSemEscopo.usuario.findUnique({ where: { id: usuarioId }, select: { colaborador: { select: { telegramChatId: true } } } });
    const chat = u?.colaborador?.telegramChatId;
    if (chat) await sendTelegramDM(chat, { text: `🗓 *Entrevista agendada*\n${escMD(`${candidato} — ${vaga}, ${dt}.`)}` });
  } catch { /* best-effort */ }
}
