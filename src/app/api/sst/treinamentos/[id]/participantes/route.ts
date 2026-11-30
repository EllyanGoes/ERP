export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/sst/treinamentos/[id]/participantes — fluxo do certificado:
//   { acao: "solicitar", colaboradorIds }          marca "emissão solicitada" (hoje, por quem)
//   { acao: "desfazer-solicitacao", colaboradorIds }
//   { acao: "certificado", colaboradorId, documentoId|null }   anexa/remove o certificado (GED)
//   { acao: "aprovado", colaboradorId, aprovado }   reprovado não conta p/ conformidade nem certificado
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const turma = await prisma.sstTreinamento.findUnique({ where: { id }, select: { id: true } });
  if (!turma) return NextResponse.json({ error: "Turma não encontrada" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(b.colaboradorIds) ? b.colaboradorIds.filter((x: unknown) => typeof x === "string") : [];
  const where = (colaboradorId: string | { in: string[] }) => ({ treinamentoId: id, colaboradorId });

  switch (b.acao) {
    case "solicitar": {
      if (!ids.length) return NextResponse.json({ error: "Escolha os participantes." }, { status: 400 });
      // Só quem ainda não tem certificado nem solicitação.
      const r = await prismaSemEscopo.sstTreinamentoParticipante.updateMany({
        where: { ...where({ in: ids }), certificadoDocumentoId: null, certificadoSolicitadoEm: null, aprovado: true },
        data: { certificadoSolicitadoEm: new Date(), certificadoSolicitadoPor: auth.session.nome },
      });
      return NextResponse.json({ data: { atualizados: r.count } });
    }
    case "desfazer-solicitacao": {
      if (!ids.length) return NextResponse.json({ error: "Escolha os participantes." }, { status: 400 });
      const r = await prismaSemEscopo.sstTreinamentoParticipante.updateMany({
        where: { ...where({ in: ids }), certificadoDocumentoId: null },
        data: { certificadoSolicitadoEm: null, certificadoSolicitadoPor: null },
      });
      return NextResponse.json({ data: { atualizados: r.count } });
    }
    case "certificado": {
      if (typeof b.colaboradorId !== "string") return NextResponse.json({ error: "Participante obrigatório." }, { status: 400 });
      const documentoId = typeof b.documentoId === "string" && b.documentoId ? b.documentoId : null;
      if (documentoId) {
        const doc = await prisma.documento.findUnique({ where: { id: documentoId }, select: { id: true } });
        if (!doc) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
      }
      await prismaSemEscopo.sstTreinamentoParticipante.update({ where: { treinamentoId_colaboradorId: { treinamentoId: id, colaboradorId: b.colaboradorId } }, data: { certificadoDocumentoId: documentoId } });
      return NextResponse.json({ ok: true });
    }
    case "aprovado": {
      if (typeof b.colaboradorId !== "string" || typeof b.aprovado !== "boolean") return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
      await prismaSemEscopo.sstTreinamentoParticipante.update({ where: { treinamentoId_colaboradorId: { treinamentoId: id, colaboradorId: b.colaboradorId } }, data: { aprovado: b.aprovado } });
      return NextResponse.json({ ok: true });
    }
    default:
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  }
}
