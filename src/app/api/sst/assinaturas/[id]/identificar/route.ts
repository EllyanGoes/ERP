export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { ipDaRequisicao } from "@/lib/assinatura/core";
import { identificarSignatario } from "@/lib/assinatura/epi";

// POST { cpf } — presencial: o colaborador digita o próprio CPF no aparelho.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({ where: { id: params.id }, select: { empresaId: true } });
  if (!a || (auth.session.activeEmpresaId && a.empresaId !== auth.session.activeEmpresaId)) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const erro = await identificarSignatario(params.id, String(b.cpf ?? ""), ipDaRequisicao(req.headers));
  return erro ? NextResponse.json({ error: erro }, { status: 400 }) : NextResponse.json({ ok: true });
}
