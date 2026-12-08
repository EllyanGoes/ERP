export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { cadeiaIntegra, ipDaRequisicao, registrarEvento } from "@/lib/assinatura/core";

async function carregar(id: string, empresaId: string | null | undefined) {
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id }, include: { eventos: { orderBy: { seq: "asc" } } } });
  return a && (!empresaId || a.empresaId === empresaId) ? a : null;
}

// GET — provas da assinatura (tela interna do SST).
export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const a = await carregar(params.id, auth.session.activeEmpresaId);
  if (!a) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  return NextResponse.json({ data: { ...a, otpHash: undefined, cadeiaIntegra: await cadeiaIntegra(a.id) } });
}

// DELETE — cancela a assinatura PENDENTE (a assinada nunca se apaga: é prova).
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const a = await carregar(params.id, auth.session.activeEmpresaId);
  if (!a) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  if (a.status !== "PENDENTE") return NextResponse.json({ ok: true });
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.assinaturaEletronica.update({ where: { id: a.id }, data: { status: "CANCELADA", canceladoEm: new Date(), canceladoMotivo: "Cancelada pelo operador" } });
    await registrarEvento(tx, a.id, "CANCELADA", { motivo: "Cancelada pelo operador", por: auth.session.nome }, ipDaRequisicao(req.headers));
  });
  return NextResponse.json({ ok: true });
}
