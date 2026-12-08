export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { ORIGENS_CANDIDATO } from "@/lib/rh-recrutamento-const";
import { retencaoNova, salvarCandidato } from "@/lib/rh-recrutamento";

// POST { candidatoId } | { nome, cpf?, email?, telefone?, cidade?, bairro?, origem, indicadoPorId?, pretensaoSalarial?, observacoes?, curriculoDocumentoId? }
// Põe o candidato (do banco ou novo — deduplicado por CPF/e-mail/telefone) na 1ª etapa da vaga.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const vaga = await prisma.rhVaga.findUnique({ where: { id: params.id }, select: { id: true, status: true, etapas: true } });
  if (!vaga) return NextResponse.json({ error: "Vaga não encontrada." }, { status: 404 });
  if (vaga.status === "PREENCHIDA" || vaga.status === "CANCELADA") return NextResponse.json({ error: "Vaga encerrada." }, { status: 409 });

  let candidatoId = b.candidatoId ? String(b.candidatoId) : null;
  let origem: string | null = null;
  if (candidatoId) {
    const c = await prismaSemEscopo.rhCandidato.findUnique({ where: { id: candidatoId }, select: { id: true, anonimizadoEm: true, origem: true } });
    if (!c || c.anonimizadoEm) return NextResponse.json({ error: "Candidato não encontrado." }, { status: 404 });
    origem = "BANCO";
  } else {
    const nome = String(b.nome ?? "").trim();
    if (!nome) return NextResponse.json({ error: "Informe o nome." }, { status: 400 });
    if (!b.telefone && !b.email) return NextResponse.json({ error: "Informe telefone ou e-mail." }, { status: 400 });
    origem = ORIGENS_CANDIDATO[b.origem] ? b.origem : "OUTRO";
    const c = await salvarCandidato({ ...b, nome, origem, pretensaoSalarial: b.pretensaoSalarial ? Number(b.pretensaoSalarial) : null, consentimento: !!b.consentimento }, auth.session.nome);
    candidatoId = c.id;
  }
  const ja = await prismaSemEscopo.rhCandidatura.findUnique({ where: { vagaId_candidatoId: { vagaId: vaga.id, candidatoId } } });
  if (ja) return NextResponse.json({ error: "Este candidato já está nesta vaga.", candidaturaId: ja.id }, { status: 409 });
  const ultimo = await prismaSemEscopo.rhCandidatura.aggregate({ where: { vagaId: vaga.id, etapa: vaga.etapas[0] }, _max: { ordem: true } });
  const nova = await prismaSemEscopo.rhCandidatura.create({
    data: {
      vagaId: vaga.id, candidatoId, etapa: vaga.etapas[0] ?? "Triagem", ordem: (ultimo._max.ordem ?? 0) + 1, origem, criadoPor: auth.session.nome,
      eventos: { create: { tipo: "CRIADA", texto: origem === "BANCO" ? "Trazido do banco de talentos" : `Cadastrado pelo RH (${ORIGENS_CANDIDATO[origem ?? "OUTRO"] ?? origem})`, autor: auth.session.nome } },
    },
    select: { id: true },
  });
  // Entrar numa vaga renova o prazo de retenção.
  await prismaSemEscopo.rhCandidato.update({ where: { id: candidatoId }, data: { retencaoAte: retencaoNova() } });
  return NextResponse.json({ data: nova }, { status: 201 });
}
