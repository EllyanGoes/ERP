export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { ORIGENS_CANDIDATO } from "@/lib/rh-recrutamento-const";
import { anonimizarCandidato, apagarDocumentoDefinitivo, situacaoExColaborador } from "@/lib/rh-recrutamento";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const c = await prismaSemEscopo.rhCandidato.findUnique({
    where: { id: params.id },
    include: { candidaturas: { orderBy: { createdAt: "desc" }, select: { id: true, etapa: true, situacao: true, motivoReprovacao: true, createdAt: true, admissaoId: true, vaga: { select: { id: true, numero: true, titulo: true, status: true } } } } },
  });
  if (!c) return NextResponse.json({ error: "Candidato não encontrado." }, { status: 404 });
  const [ex, indicadoPor] = await Promise.all([
    situacaoExColaborador(c),
    c.indicadoPorId ? prismaSemEscopo.colaborador.findUnique({ where: { id: c.indicadoPorId }, select: { nome: true } }) : null,
  ]);
  return NextResponse.json({ data: { ...c, exColaborador: ex, indicadoPorNome: indicadoPor?.nome ?? null } });
}

// PATCH { nome?, email?, telefone?, cidade?, bairro?, cargoInteresse?, pretensaoSalarial?, observacoes?, origem?, curriculoDocumentoId? }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const c = await prismaSemEscopo.rhCandidato.findUnique({ where: { id: params.id }, select: { id: true, anonimizadoEm: true, curriculoDocumentoId: true } });
  if (!c || c.anonimizadoEm) return NextResponse.json({ error: "Candidato não encontrado." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const txt = (v: unknown) => String(v ?? "").trim() || null;
  const data: Record<string, unknown> = { atualizadoPor: auth.session.nome };
  if (b.nome !== undefined) { if (!txt(b.nome)) return NextResponse.json({ error: "Nome obrigatório." }, { status: 400 }); data.nome = txt(b.nome); }
  if (b.email !== undefined) data.email = txt(b.email)?.toLowerCase() ?? null;
  if (b.telefone !== undefined) data.telefone = String(b.telefone ?? "").replace(/\D/g, "") || null;
  for (const k of ["cidade", "bairro", "cargoInteresse", "observacoes"]) if (b[k] !== undefined) data[k] = txt(b[k]);
  if (b.pretensaoSalarial !== undefined) data.pretensaoSalarial = b.pretensaoSalarial ? Number(b.pretensaoSalarial) : null;
  if (b.origem !== undefined && ORIGENS_CANDIDATO[b.origem]) data.origem = b.origem;
  if (b.curriculoDocumentoId !== undefined) {
    data.curriculoDocumentoId = b.curriculoDocumentoId || null;
    if (c.curriculoDocumentoId && c.curriculoDocumentoId !== b.curriculoDocumentoId) await apagarDocumentoDefinitivo(c.curriculoDocumentoId).catch(() => {});
  }
  await prismaSemEscopo.rhCandidato.update({ where: { id: c.id }, data });
  return NextResponse.json({ ok: true });
}

// DELETE — LGPD: pedido do titular → anonimiza e apaga o currículo (irreversível).
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const c = await prismaSemEscopo.rhCandidato.findUnique({ where: { id: params.id }, select: { id: true, candidaturas: { where: { situacao: "EM_ANDAMENTO" }, select: { id: true } } } });
  if (!c) return NextResponse.json({ error: "Candidato não encontrado." }, { status: 404 });
  if (c.candidaturas.length) return NextResponse.json({ error: "Tire o candidato dos processos em andamento antes (reprovar/desistiu)." }, { status: 409 });
  await anonimizarCandidato(c.id);
  return NextResponse.json({ ok: true });
}
