export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prismaSemEscopo } from "@/lib/prisma";
import { registrarAcessoCertificado } from "@/lib/assinatura/certificado";
import { ipDaRequisicao } from "@/lib/assinatura/core";

// PATCH { ativo: true|false } — usar (ou não) p/ selar os documentos da empresa.
// Um só ativo por empresa. Nada é apagado: o certificado fica no gerenciador.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const c = await prismaSemEscopo.certificadoDigital.findUnique({ where: { id: params.id }, select: { id: true, empresaId: true, validoAte: true } });
  if (!c) return NextResponse.json({ error: "Certificado não encontrado" }, { status: 404 });
  const ativo = !!b.ativo;
  if (ativo && c.validoAte.getTime() < Date.now()) return NextResponse.json({ error: "Certificado vencido não pode ser usado para selar." }, { status: 400 });
  await prismaSemEscopo.$transaction(async (tx) => {
    if (ativo) await tx.certificadoDigital.updateMany({ where: { empresaId: c.empresaId, ativo: true, id: { not: c.id } }, data: { ativo: false } });
    await tx.certificadoDigital.update({ where: { id: c.id }, data: { ativo } });
  });
  await registrarAcessoCertificado({ certificadoId: c.id, usuarioId: auth.session.sub, usuarioNome: auth.session.nome, acao: ativo ? "ATIVOU" : "DESATIVOU", ip: ipDaRequisicao(req.headers) });
  return NextResponse.json({ ok: true });
}
