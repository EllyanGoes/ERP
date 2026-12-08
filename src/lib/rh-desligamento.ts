// RH — desligamento (docs/rh-ciclo-vida-prd.md, fase 1).
// Pedido → aprovação (iniciativa da empresa) → checklist por área → efetivação
// (DEMISSAO no histórico, colaborador inativo) → conclusão. Nunca apaga nada.
// Decisão do dono 08/12: rescisão fora do ERP — só a DATA do pagamento, p/ o
// prazo legal (CLT art. 477 §6º: 10 dias do término).
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { invalidarCacheSessao } from "@/lib/auth";
import { aplicarEvento } from "@/lib/colaborador-eventos";
import { notificarUsuario } from "@/lib/notificacoes";
import { sendTelegramDM, escMD } from "@/lib/telegram";

type Tx = Prisma.TransactionClient;
const DIA = 86_400_000;
export const somaDias = (d: Date, n: number) => new Date(d.getTime() + n * DIA);
export const PROCESSO_DESLIGAMENTO = "DESLIGAMENTO";

export {
  TIPOS_DESLIGAMENTO, AVISO_PREVIO, STATUS_DESLIGAMENTO, MOTIVOS_SAIDA, DIMENSOES_ENTREVISTA, AREAS_TAREFA, ACOES_TAREFA, ACOES_POR_PROCESSO, TIPOS_CHECKLIST,
  PRAZO_RESCISAO_DIAS, avisoDiasSugerido,
} from "@/lib/rh-desligamento-const";
import { TIPOS_DESLIGAMENTO, PRAZO_RESCISAO_DIAS } from "@/lib/rh-desligamento-const";

export const ehFuncionario = (c: { tipoColaborador: string }) => c.tipoColaborador === "FUNCIONARIO";

// ── Checklist ────────────────────────────────────────────────────────────────

type ItemPadrao = { titulo: string; area: string; prazoDias: number; obrigatorio: boolean; somenteFuncionario: boolean; acao: string | null };

const ITENS_PADRAO_DESLIGAMENTO: { titulo: string; area: string; prazoDias: number; obrigatorio: boolean; somenteFuncionario: boolean; acao: string | null }[] = [
  { titulo: "Comunicar o desligamento e colher a assinatura do aviso", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "ASO demissional (agendar ou dispensar pela NR-07)", area: "SST", prazoDias: 10, obrigatorio: true, somenteFuncionario: true, acao: "ASO" },
  { titulo: "Recolher EPIs e uniforme em posse", area: "SST", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: "EPI" },
  { titulo: "Recolher ferramentas, crachá e chaves", area: "GESTOR", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: null },
  { titulo: "Desativar o acesso ao ERP e encerrar as sessões", area: "TI", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: "USUARIO_ERP" },
  { titulo: "Enviar ao contador para o cálculo da rescisão", area: "RH", prazoDias: 1, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "Rescisão paga (informar a data)", area: "RH", prazoDias: PRAZO_RESCISAO_DIAS, obrigatorio: true, somenteFuncionario: true, acao: "RESCISAO_PAGA" },
  { titulo: "Entrevista de desligamento", area: "RH", prazoDias: 7, obrigatorio: false, somenteFuncionario: false, acao: "ENTREVISTA" },
  { titulo: "Arquivar o termo de rescisão assinado", area: "RH", prazoDias: 15, obrigatorio: false, somenteFuncionario: true, acao: null },
];

/** Modelo de checklist de desligamento da empresa (cria o padrão na 1ª vez). */
export const garantirModeloDesligamento = (empresaId: string, usuarioNome?: string | null) =>
  garantirModeloChecklist(empresaId, PROCESSO_DESLIGAMENTO, usuarioNome);

/** Gera as tarefas do desligamento a partir do modelo (prazo relativo à data do desligamento). */
export async function gerarTarefasDesligamento(tx: Tx, d: { id: string; empresaId: string; colaboradorId: string; dataDesligamento: Date }, funcionario: boolean) {
  const ja = await tx.rhTarefa.count({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id } });
  if (ja > 0) return;
  const modelo = await garantirModeloDesligamento(d.empresaId);
  const itens = modelo.itens.filter((it) => funcionario || !it.somenteFuncionario);
  await tx.rhTarefa.createMany({
    data: itens.map((it) => ({
      processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id, colaboradorId: d.colaboradorId, ordem: it.ordem,
      titulo: it.titulo, area: it.area, prazo: somaDias(d.dataDesligamento, it.prazoDias), obrigatorio: it.obrigatorio, acao: it.acao,
    })),
  });
}

/** Prazos das tarefas acompanham a data do desligamento quando ela muda. */
export async function reprogramarTarefas(tx: Tx, desligamentoId: string, deltaDias: number) {
  if (!deltaDias) return;
  const tarefas = await tx.rhTarefa.findMany({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: desligamentoId }, select: { id: true, prazo: true } });
  for (const t of tarefas) await tx.rhTarefa.update({ where: { id: t.id }, data: { prazo: somaDias(t.prazo, deltaDias) } });
}

// Admissão/onboarding: prazo relativo à data prevista de início (negativo = antes).
const ITENS_PADRAO_ADMISSAO: ItemPadrao[] = [
  // Base: checklist "Medidas para admissão" do RH (2017), atualizado (CTPS digital, FGTS sem opção).
  { titulo: "Receber os documentos do candidato", area: "RH", prazoDias: -5, obrigatorio: true, somenteFuncionario: false, acao: "DOCUMENTOS" },
  { titulo: "Consulta de qualificação cadastral (eSocial)", area: "RH", prazoDias: -4, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "Encaminhar para o ASO admissional — apto antes do início (NR-07)", area: "SST", prazoDias: -2, obrigatorio: true, somenteFuncionario: true, acao: "ASO" },
  { titulo: "Enviar ao contador para o registro (eSocial S-2200)", area: "RH", prazoDias: -1, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "Assinar o contrato de trabalho / experiência", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "Assinar a ficha / livro de registro", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "Termo de opção de vale-transporte", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: true, acao: null },
  { titulo: "Declaração de dependentes e termo de responsabilidade (se tiver filhos)", area: "RH", prazoDias: 0, obrigatorio: false, somenteFuncionario: true, acao: null },
  { titulo: "Autorização ou não do desconto da contribuição sindical", area: "RH", prazoDias: 0, obrigatorio: false, somenteFuncionario: true, acao: null },
  { titulo: "Termos e normas internas assinados (conduta, limpeza, intervalo de descanso, celular, vestiário, endereço, recebimento de documentos)", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: null },
  { titulo: "Entregar EPIs e uniforme da função, com assinatura", area: "SST", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: "EPI" },
  { titulo: "Integração de saúde e segurança, com assinatura", area: "SST", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: "INTEGRACAO" },
  { titulo: "Assinar a Ordem de Serviço de segurança da função (NR-01)", area: "SST", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: null },
  { titulo: "Cadastrar a digital no ponto eletrônico", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: null },
  { titulo: "Encaminhar ao setor: crachá, armário e apresentação à equipe", area: "GESTOR", prazoDias: 0, obrigatorio: false, somenteFuncionario: false, acao: null },
  { titulo: "Acesso ao ERP (se o cargo usar)", area: "TI", prazoDias: 1, obrigatorio: false, somenteFuncionario: false, acao: "USUARIO_ERP" },
  { titulo: "Treinamentos exigidos pela função", area: "SST", prazoDias: 30, obrigatorio: false, somenteFuncionario: false, acao: "TREINAMENTOS_CARGO" },
  { titulo: "Conversa de acompanhamento — 30 dias", area: "GESTOR", prazoDias: 30, obrigatorio: false, somenteFuncionario: true, acao: null },
  { titulo: "Conversa de acompanhamento — 60 dias", area: "GESTOR", prazoDias: 60, obrigatorio: false, somenteFuncionario: true, acao: null },
];

const PADRAO: Record<string, { nome: string; itens: ItemPadrao[] }> = {
  DESLIGAMENTO: { nome: "Desligamento — padrão", itens: ITENS_PADRAO_DESLIGAMENTO },
  ADMISSAO: { nome: "Admissão e onboarding — padrão", itens: ITENS_PADRAO_ADMISSAO },
};

/** Modelo de checklist da empresa por tipo (DESLIGAMENTO | ADMISSAO); cria o padrão na 1ª vez. */
export async function garantirModeloChecklist(empresaId: string, tipo: string, usuarioNome?: string | null) {
  const existente = await prismaSemEscopo.rhChecklistModelo.findFirst({
    where: { empresaId, tipo, ativo: true },
    include: { itens: { orderBy: { ordem: "asc" } } },
    orderBy: { createdAt: "asc" },
  });
  if (existente) return existente;
  const p = PADRAO[tipo];
  if (!p) throw new Error(`Checklist sem padrão: ${tipo}`);
  return prismaSemEscopo.rhChecklistModelo.create({
    data: {
      empresaId, nome: p.nome, tipo, criadoPor: usuarioNome ?? null,
      itens: { create: p.itens.map((it, i) => ({ ...it, ordem: i })) },
    },
    include: { itens: { orderBy: { ordem: "asc" } } },
  });
}

// ── Situação das ações automáticas ───────────────────────────────────────────

export type EpiEmPosse = { epiId: string; nome: string; desde: Date; quantidade: number; tamanho: string | null };
export type SituacaoAso = { feito: { id: string; data: Date } | null; dispensaAte: Date | null; ultimoAso: { data: Date; tipo: string } | null; grauRisco: number | null };

/** EPIs não descartáveis cujo último movimento não é devolução. */
export async function episEmPosse(colaboradorId: string): Promise<EpiEmPosse[]> {
  const entregas = await prismaSemEscopo.sstEpiEntrega.findMany({
    where: { colaboradorId, epi: { descartavel: false } },
    orderBy: [{ data: "desc" }, { createdAt: "desc" }],
    select: { epiId: true, tipo: true, data: true, quantidade: true, tamanho: true, epi: { select: { nome: true } } },
  });
  const vistos = new Set<string>();
  const out: EpiEmPosse[] = [];
  for (const e of entregas) {
    if (vistos.has(e.epiId)) continue;
    vistos.add(e.epiId);
    if (e.tipo !== "DEVOLUCAO") out.push({ epiId: e.epiId, nome: e.epi.nome, desde: e.data, quantidade: e.quantidade, tamanho: e.tamanho });
  }
  return out;
}

/**
 * ASO demissional (NR-07): até 10 dias do término; dispensado se o último exame
 * ocupacional foi há menos de 135 dias (grau de risco 1–2) ou 90 dias (3–4).
 * Sem grau cadastrado, usa 90 (o mais restritivo).
 */
export async function situacaoAsoDemissional(colaboradorId: string, comunicacao: Date, desligamento: Date): Promise<SituacaoAso> {
  const [asos, funcao] = await Promise.all([
    prismaSemEscopo.sstAso.findMany({ where: { colaboradorId }, orderBy: { data: "desc" }, select: { id: true, tipo: true, data: true } }),
    prismaSemEscopo.sstColaboradorFuncao.findFirst({ where: { colaboradorId }, orderBy: { inicio: "desc" }, select: { funcao: { select: { grauRisco: true } } } }),
  ]);
  const grauRisco = funcao?.funcao.grauRisco ?? null;
  const feito = asos.find((a) => a.tipo === "DEMISSIONAL" && a.data >= somaDias(comunicacao, -30)) ?? null;
  const ultimo = asos.find((a) => a.tipo !== "DEMISSIONAL") ?? null;
  const limite = grauRisco != null && grauRisco <= 2 ? 135 : 90;
  const dispensaAte = ultimo ? somaDias(ultimo.data, limite) : null;
  return {
    feito: feito ? { id: feito.id, data: feito.data } : null,
    dispensaAte: dispensaAte && dispensaAte >= desligamento ? dispensaAte : null,
    ultimoAso: ultimo ? { data: ultimo.data, tipo: ultimo.tipo } : null,
    grauRisco,
  };
}

/**
 * Reavalia as tarefas com ação automática (idempotente): conclui as que têm
 * evidência e reabre as automáticas que perderam a evidência. Devolve o contexto
 * (EPIs em posse, ASO, usuário) para a tela.
 */
export async function sincronizarTarefasAutomaticas(desligamentoId: string) {
  const d = await prismaSemEscopo.rhDesligamento.findUnique({
    where: { id: desligamentoId },
    select: {
      id: true, colaboradorId: true, dataComunicacao: true, dataDesligamento: true, rescisaoPagaEm: true, status: true,
      entrevista: { select: { id: true, recusou: true } },
      colaborador: { select: { usuarioId: true, usuario: { select: { id: true, ativo: true, email: true } } } },
    },
  });
  if (!d) return null;
  const [epis, aso] = await Promise.all([episEmPosse(d.colaboradorId), situacaoAsoDemissional(d.colaboradorId, d.dataComunicacao, d.dataDesligamento)]);
  const usuario = d.colaborador.usuario;
  const tarefas = await prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id, acao: { not: null } } });
  const agora = new Date();
  for (const t of tarefas) {
    if (t.dispensadaMotivo && !t.automatica) continue; // dispensa manual manda
    let ok = false; let motivo: string | null = null;
    switch (t.acao) {
      case "ASO": ok = !!aso.feito || !!aso.dispensaAte; if (!aso.feito && aso.dispensaAte) motivo = `Dispensado pela NR-07: último ASO em ${aso.ultimoAso!.data.toLocaleDateString("pt-BR", { timeZone: "UTC" })} (grau ${aso.grauRisco ?? "não informado"})`; break;
      case "EPI": ok = epis.length === 0; break;
      case "USUARIO_ERP": ok = !usuario || !usuario.ativo; if (!usuario) motivo = "Colaborador sem usuário no ERP"; break;
      case "RESCISAO_PAGA": ok = !!d.rescisaoPagaEm; break;
      case "ENTREVISTA": ok = !!d.entrevista; break;
      default: continue;
    }
    if (ok && !t.concluidaEm) {
      await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: agora, concluidaPor: "automático", automatica: true, dispensadaMotivo: motivo } });
    } else if (!ok && t.concluidaEm && t.automatica) {
      await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: null, concluidaPor: null, automatica: false, dispensadaMotivo: null } });
    }
  }
  return { epis, aso, usuario: usuario ? { id: usuario.id, ativo: usuario.ativo, email: usuario.email } : null };
}

/** Desativa o usuário do ERP do colaborador e encerra todas as sessões dele. */
export async function desativarUsuarioDoColaborador(colaboradorId: string): Promise<{ desativado: boolean; sessoes: number }> {
  const c = await prismaSemEscopo.colaborador.findUnique({ where: { id: colaboradorId }, select: { usuarioId: true } });
  if (!c?.usuarioId) return { desativado: false, sessoes: 0 };
  const sessoes = await prismaSemEscopo.usuarioSessao.findMany({ where: { usuarioId: c.usuarioId, revogadoEm: null }, select: { id: true } });
  await prismaSemEscopo.$transaction([
    prismaSemEscopo.usuario.update({ where: { id: c.usuarioId }, data: { ativo: false } }),
    prismaSemEscopo.usuarioSessao.updateMany({ where: { usuarioId: c.usuarioId, revogadoEm: null }, data: { revogadoEm: new Date() } }),
  ]);
  for (const s of sessoes) invalidarCacheSessao(s.id);
  return { desativado: true, sessoes: sessoes.length };
}

// ── Aprovação ────────────────────────────────────────────────────────────────

/** Aprovador do processo de RH: 1ª etapa do fluxo ativo; sem fluxo, o ADMIN mais antigo. */
export const aprovadorDesligamento = () => aprovadorDoProcessoRh("DESLIGAMENTO");
export async function aprovadorDoProcessoRh(processo: "DESLIGAMENTO" | "REQUISICAO_VAGA"): Promise<string | null> {
  const fluxo = await prismaSemEscopo.aprovacaoFluxo.findFirst({
    where: { processo, ativo: true },
    orderBy: { createdAt: "asc" },
    select: { etapas: { orderBy: { ordem: "asc" }, take: 1, select: { aprovadorId: true } } },
  });
  const id = fluxo?.etapas[0]?.aprovadorId;
  if (id) return id;
  const admin = await prismaSemEscopo.usuario.findFirst({ where: { perfil: "ADMIN", ativo: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return admin?.id ?? null;
}

export async function avisarAprovadorDesligamento(aprovadorId: string, d: { id: string; numero: string }, colaborador: string, solicitante: string, tipo: string) {
  const link = `/rh/desligamentos/${d.id}`;
  await notificarUsuario({
    usuarioId: aprovadorId, tipo: "DESLIGAMENTO_SOLICITADO",
    titulo: "Desligamento aguardando aprovação",
    mensagem: `${solicitante} pediu o desligamento de ${colaborador} (${TIPOS_DESLIGAMENTO[tipo]?.label ?? tipo}) — ${d.numero}.`,
    link,
  });
  try {
    const u = await prismaSemEscopo.usuario.findUnique({ where: { id: aprovadorId }, select: { colaborador: { select: { telegramChatId: true } } } });
    const chat = u?.colaborador?.telegramChatId;
    if (chat) await sendTelegramDM(chat, { text: `👋 *Desligamento aguardando aprovação*\n${escMD(solicitante)} pediu o desligamento de *${escMD(colaborador)}* — ${escMD(TIPOS_DESLIGAMENTO[tipo]?.label ?? tipo)}\nAprove ou reprove em Minhas Aprovações\\.` });
  } catch { /* best-effort */ }
}

// ── Efetivação ───────────────────────────────────────────────────────────────

/**
 * Lança o DEMISSAO no histórico (data = desligamento): inativa o colaborador e
 * encerra a função SST (aplicarEvento). Idempotente; reaproveita um DEMISSAO
 * já lançado na mesma data.
 */
export async function efetivarDesligamento(desligamentoId: string, usuarioNome: string | null): Promise<boolean> {
  return prismaSemEscopo.$transaction(async (tx) => {
    const d = await tx.rhDesligamento.findUnique({ where: { id: desligamentoId } });
    if (!d || d.efetivadoEm || d.status !== "EM_ANDAMENTO") return false;
    const dia = d.dataDesligamento.toISOString().slice(0, 10);
    const existente = (await tx.colaboradorEvento.findMany({ where: { colaboradorId: d.colaboradorId, tipo: "DEMISSAO" }, select: { id: true, data: true } }))
      .find((e) => e.data.toISOString().slice(0, 10) === dia);
    const ev = existente ?? await tx.colaboradorEvento.create({
      data: {
        colaboradorId: d.colaboradorId, tipo: "DEMISSAO", data: d.dataDesligamento,
        motivo: TIPOS_DESLIGAMENTO[d.tipo]?.motivoEvento ?? "OUTRO",
        detalhes: { desligamentoId: d.id, numero: d.numero, avisoPrevio: d.avisoPrevio, avisoDias: d.avisoDias },
        observacao: `${d.numero} — ${TIPOS_DESLIGAMENTO[d.tipo]?.label ?? d.tipo}`, criadoPor: usuarioNome,
      },
    });
    await aplicarEvento(tx, { colaboradorId: d.colaboradorId, tipo: "DEMISSAO", data: d.dataDesligamento });
    await tx.rhDesligamento.update({ where: { id: d.id }, data: { efetivadoEm: new Date(), colaboradorEventoId: ev.id } });
    return true;
  });
}

/** Efetiva os desligamentos em andamento cuja data já chegou (lista, detalhe e cron). */
export async function efetivarDesligamentosVencidos(empresaId?: string | null) {
  const hoje = new Date();
  const pendentes = await prismaSemEscopo.rhDesligamento.findMany({
    where: { status: "EM_ANDAMENTO", efetivadoEm: null, dataDesligamento: { lte: hoje }, ...(empresaId ? { empresaId } : {}) },
    select: { id: true },
  });
  for (const p of pendentes) await efetivarDesligamento(p.id, "automático").catch((e) => console.error("[rh] efetivar", p.id, e));
  return pendentes.length;
}

/** Ao aprovar (ou ao nascer aprovado): gera as tarefas e efetiva se a data já passou. */
export async function iniciarDesligamento(desligamentoId: string, usuarioNome: string | null) {
  const d = await prismaSemEscopo.rhDesligamento.findUnique({ where: { id: desligamentoId }, include: { colaborador: { select: { tipoColaborador: true } } } });
  if (!d) return;
  await prismaSemEscopo.$transaction(async (tx) => {
    await gerarTarefasDesligamento(tx, d, ehFuncionario(d.colaborador));
  });
  if (d.dataDesligamento <= new Date()) await efetivarDesligamento(d.id, usuarioNome);
  await sincronizarTarefasAutomaticas(d.id);
}
