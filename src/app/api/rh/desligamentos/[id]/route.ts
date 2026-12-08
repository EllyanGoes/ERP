export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getUserModulos, hasModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import {
  AVISO_PREVIO, PRAZO_RESCISAO_DIAS, PROCESSO_DESLIGAMENTO, TIPOS_DESLIGAMENTO, avisoDiasSugerido, somaDias,
  efetivarDesligamento, reprogramarTarefas, sincronizarTarefasAutomaticas,
} from "@/lib/rh-desligamento";

type Ctx = { params: { id: string } };

/** Acesso: módulo rh (empresa ativa) ou ser o aprovador do pedido. Entrevista só p/ rh. */
async function acesso(id: string) {
  const auth = await requireSession();
  if (!auth.ok) return { erro: auth.response } as const;
  const d = await prismaSemEscopo.rhDesligamento.findUnique({ where: { id }, select: { id: true, empresaId: true, aprovadorId: true } });
  if (!d) return { erro: NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 }) } as const;
  const modulos = await getUserModulos(auth.session.sub);
  const rh = hasModulo(modulos, "rh") && d.empresaId === (auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
  if (!rh && d.aprovadorId !== auth.session.sub) return { erro: NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 }) } as const;
  return { auth, rh } as const;
}

// GET — detalhe c/ tarefas e o contexto das ações automáticas (EPIs em posse, ASO, usuário).
export async function GET(_req: NextRequest, { params }: Ctx) {
  const a = await acesso(params.id);
  if ("erro" in a) return a.erro;
  // Efetiva se a data já chegou (idempotente; data futura aguarda).
  const d0 = await prismaSemEscopo.rhDesligamento.findUnique({ where: { id: params.id }, select: { dataDesligamento: true } });
  if (d0 && d0.dataDesligamento <= new Date()) await efetivarDesligamento(params.id, "automático").catch(() => {});
  const contexto = await sincronizarTarefasAutomaticas(params.id);
  const d = await prismaSemEscopo.rhDesligamento.findUnique({
    where: { id: params.id },
    include: {
      colaborador: {
        select: {
          id: true, nome: true, cpf: true, cargo: true, tipoColaborador: true, dataAdmissao: true, dataDemissao: true, ativo: true, usuarioId: true,
          setor: { select: { nome: true } }, cargoCadastro: { select: { nome: true } },
        },
      },
      entrevista: true,
    },
  });
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  const tarefas = await prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id }, orderBy: [{ ordem: "asc" }, { prazo: "asc" }] });
  const usuarios = await prismaSemEscopo.usuario.findMany({ where: { id: { in: [d.solicitadoPorId, d.aprovadorId].filter((x): x is string => !!x) } }, select: { id: true, nome: true } });
  const nome = (id: string | null) => usuarios.find((u) => u.id === id)?.nome ?? null;
  return NextResponse.json({
    data: {
      ...d,
      entrevista: a.rh ? d.entrevista : (d.entrevista ? { id: d.entrevista.id } : null),
      solicitadoPorNome: nome(d.solicitadoPorId), aprovadorNome: nome(d.aprovadorId),
      souAprovador: d.aprovadorId === a.auth.session.sub, temModuloRh: a.rh,
      avisoDiasSugerido: avisoDiasSugerido(d.colaborador.dataAdmissao, d.dataComunicacao),
      tarefas, contexto,
    },
  });
}

// PATCH — dados do pedido (enquanto não concluído) e a data da rescisão paga.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const a = await acesso(params.id);
  if ("erro" in a) return a.erro;
  if (!a.rh) return NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const d = await prismaSemEscopo.rhDesligamento.findUnique({ where: { id: params.id }, include: { colaborador: { select: { tipoColaborador: true } } } });
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  if (["CONCLUIDO", "CANCELADO", "REPROVADO"].includes(d.status) && Object.keys(b).some((k) => k !== "rescisaoPagaEm" && k !== "observacoes")) {
    return NextResponse.json({ error: `Desligamento ${d.status.toLowerCase()} — não dá para alterar os dados.` }, { status: 409 });
  }
  const data: Record<string, unknown> = { atualizadoPor: a.auth.session.nome };
  if (b.tipo !== undefined) { if (!TIPOS_DESLIGAMENTO[b.tipo]) return NextResponse.json({ error: "Tipo inválido." }, { status: 400 }); data.tipo = b.tipo; }
  if (b.iniciativa !== undefined) data.iniciativa = b.iniciativa;
  if (b.avisoPrevio !== undefined) { if (b.avisoPrevio && !AVISO_PREVIO[b.avisoPrevio]) return NextResponse.json({ error: "Aviso prévio inválido." }, { status: 400 }); data.avisoPrevio = b.avisoPrevio || null; }
  if (b.avisoDias !== undefined) data.avisoDias = b.avisoDias ? Number(b.avisoDias) : null;
  if (b.dataComunicacao) data.dataComunicacao = new Date(b.dataComunicacao);
  if (b.ultimoDiaTrabalhado !== undefined) data.ultimoDiaTrabalhado = b.ultimoDiaTrabalhado ? new Date(b.ultimoDiaTrabalhado) : null;
  let delta = 0;
  if (b.dataDesligamento) {
    const nova = new Date(b.dataDesligamento);
    if (d.efetivadoEm && nova.toISOString().slice(0, 10) !== d.dataDesligamento.toISOString().slice(0, 10)) {
      return NextResponse.json({ error: "Já efetivado no histórico — para mudar a data, cancele e registre de novo." }, { status: 409 });
    }
    delta = Math.round((nova.getTime() - d.dataDesligamento.getTime()) / 86_400_000);
    data.dataDesligamento = nova;
    if (d.colaborador.tipoColaborador === "FUNCIONARIO") data.prazoRescisao = somaDias(nova, PRAZO_RESCISAO_DIAS);
  }
  const comunic = (data.dataComunicacao as Date | undefined) ?? d.dataComunicacao;
  const deslig = (data.dataDesligamento as Date | undefined) ?? d.dataDesligamento;
  if (deslig < comunic) return NextResponse.json({ error: "O desligamento não pode ser antes da comunicação." }, { status: 400 });
  if (b.rescisaoPagaEm !== undefined) data.rescisaoPagaEm = b.rescisaoPagaEm ? new Date(b.rescisaoPagaEm) : null;
  if (b.motivoResumo !== undefined) data.motivoResumo = String(b.motivoResumo ?? "").trim() || null;
  if (b.elegivelRecontratacao !== undefined) {
    if (b.elegivelRecontratacao === false && !String(b.motivoNaoElegivel ?? "").trim()) return NextResponse.json({ error: "Informe por que não é elegível à recontratação." }, { status: 400 });
    data.elegivelRecontratacao = b.elegivelRecontratacao !== false;
    data.motivoNaoElegivel = b.elegivelRecontratacao === false ? String(b.motivoNaoElegivel).trim() : null;
  }
  if (b.cartaDocumentoId !== undefined) data.cartaDocumentoId = b.cartaDocumentoId || null;
  if (b.observacoes !== undefined) data.observacoes = String(b.observacoes ?? "").trim() || null;
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.rhDesligamento.update({ where: { id: d.id }, data });
    await reprogramarTarefas(tx, d.id, delta);
  });
  if (deslig <= new Date()) await efetivarDesligamento(d.id, a.auth.session.nome).catch(() => {});
  await sincronizarTarefasAutomaticas(d.id);
  return NextResponse.json({ ok: true });
}
