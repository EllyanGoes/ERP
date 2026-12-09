export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";

// GET /api/sst/assinaturas/telefone?colaboradorId= — celular sugerido p/ o link:
// { cadastro, ultimo } (ultimo = último usado num link p/ esse colaborador).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("colaboradorId") ?? "";
  const [c, ult] = await Promise.all([
    prismaSemEscopo.colaborador.findUnique({ where: { id }, select: { telefone: true } }),
    prismaSemEscopo.assinaturaEletronica.findFirst({ where: { colaboradorId: id, canal: "LINK", telefone: { not: null } }, orderBy: { createdAt: "desc" }, select: { telefone: true } }),
  ]);
  if (!c) return NextResponse.json({ error: "Colaborador não encontrado" }, { status: 404 });
  return NextResponse.json({ data: { cadastro: c.telefone ?? null, ultimo: ult?.telefone ?? null } });
}
