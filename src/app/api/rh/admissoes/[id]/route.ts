export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { TIPOS_CONTRATO } from "@/lib/rh-admissao-const";
import { PROCESSO_ADMISSAO, reprogramarTarefasAdmissao, sincronizarTarefasAdmissao } from "@/lib/rh-admissao";

type Ctx = { params: { id: string } };

// GET — detalhe c/ documentos, tarefas, marcos de experiência e a situação (ASO, EPIs, bloqueios).
export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const existe = await prisma.rhAdmissao.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!existe) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  const situacao = await sincronizarTarefasAdmissao(params.id);
  const a = await prismaSemEscopo.rhAdmissao.findUnique({
    where: { id: params.id },
    include: {
      cargo: { select: { id: true, nome: true, salarioMin: true, salarioMax: true } },
      documentos: { orderBy: { ordem: "asc" } },
      experiencias: { orderBy: { marco: "asc" } },
      colaborador: { select: { id: true, nome: true, ativo: true, telefone: true, email: true, usuarioId: true } },
    },
  });
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  const [tarefas, setor, funcao, horario, gestor] = await Promise.all([
    prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_ADMISSAO, processoId: a.id }, orderBy: [{ ordem: "asc" }, { prazo: "asc" }] }),
    a.setorId ? prismaSemEscopo.setor.findUnique({ where: { id: a.setorId }, select: { nome: true } }) : null,
    a.sstFuncaoId ? prismaSemEscopo.sstFuncao.findUnique({ where: { id: a.sstFuncaoId }, select: { id: true, nome: true } }) : null,
    a.horarioId ? prismaSemEscopo.horarioTrabalho.findUnique({ where: { id: a.horarioId }, select: { nome: true } }) : null,
    a.gestorId ? prismaSemEscopo.usuario.findUnique({ where: { id: a.gestorId }, select: { nome: true } }) : null,
  ]);
  return NextResponse.json({
    data: { ...a, tarefas, situacao, setorNome: setor?.nome ?? null, funcao, horarioNome: horario?.nome ?? null, gestorNome: gestor?.nome ?? null, souAdmin: auth.session.perfil === "ADMIN" },
  });
}

// PATCH — dados da admissão enquanto em andamento.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await prisma.rhAdmissao.findUnique({ where: { id: params.id } });
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  if (a.status !== "EM_ANDAMENTO" && Object.keys(b).some((k) => !["observacoes", "gestorId", "escolaridade", "valeTransporte", "numeroCalcado", "primeiroEmprego"].includes(k))) {
    return NextResponse.json({ error: "Admissão já encerrada — só observações e gestor podem mudar." }, { status: 409 });
  }
  const data: Record<string, unknown> = { atualizadoPor: auth.session.nome };
  if (b.cargoId !== undefined) {
    const cargo = b.cargoId ? await prisma.rhCargo.findUnique({ where: { id: b.cargoId } }) : null;
    if (b.cargoId && !cargo) return NextResponse.json({ error: "Cargo não encontrado" }, { status: 400 });
    data.cargoId = cargo?.id ?? null; data.sstFuncaoId = cargo?.sstFuncaoId ?? null;
    if (cargo && b.setorId === undefined && !a.setorId) data.setorId = cargo.setorId;
  }
  if (b.setorId !== undefined) data.setorId = b.setorId || null;
  if (b.tipoContrato !== undefined) {
    const c = TIPOS_CONTRATO[b.tipoContrato];
    if (!c) return NextResponse.json({ error: "Tipo de contrato inválido." }, { status: 400 });
    if (c.funcionario !== (a.tipoColaborador === "FUNCIONARIO")) return NextResponse.json({ error: "Para trocar entre CLT e diarista/prestador, cancele e abra outra admissão." }, { status: 400 });
    data.tipoContrato = b.tipoContrato;
  }
  if (b.salario !== undefined) data.salario = b.salario === "" || b.salario == null ? null : Number(b.salario);
  if (b.horarioId !== undefined) data.horarioId = b.horarioId || null;
  if (b.gestorId !== undefined) data.gestorId = b.gestorId || null;
  if (b.observacoes !== undefined) data.observacoes = String(b.observacoes ?? "").trim() || null;
  if (b.escolaridade !== undefined) data.escolaridade = b.escolaridade || null;
  if (b.valeTransporte !== undefined) data.valeTransporte = typeof b.valeTransporte === "boolean" ? b.valeTransporte : null;
  if (b.numeroCalcado !== undefined) data.numeroCalcado = String(b.numeroCalcado ?? "").trim() || null;
  if (b.primeiroEmprego !== undefined) data.primeiroEmprego = typeof b.primeiroEmprego === "boolean" ? b.primeiroEmprego : null;
  const d1 = b.experienciaDias1 !== undefined ? Number(b.experienciaDias1) : a.experienciaDias1;
  const d2 = b.experienciaDias2 !== undefined ? Number(b.experienciaDias2) : a.experienciaDias2;
  if (b.experienciaDias1 !== undefined || b.experienciaDias2 !== undefined) {
    if (d1 + d2 > 90 || d1 < 0 || d2 < 0) return NextResponse.json({ error: "Experiência: até 90 dias no total (CLT art. 445)." }, { status: 400 });
    data.experienciaDias1 = d1; data.experienciaDias2 = d2;
  }
  let delta = 0;
  if (b.dataPrevistaInicio) {
    const nova = new Date(b.dataPrevistaInicio);
    delta = Math.round((nova.getTime() - a.dataPrevistaInicio.getTime()) / 86_400_000);
    data.dataPrevistaInicio = nova;
  }
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.rhAdmissao.update({ where: { id: a.id }, data });
    await reprogramarTarefasAdmissao(tx, a.id, delta);
  });
  await sincronizarTarefasAdmissao(a.id);
  return NextResponse.json({ ok: true });
}
