export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { planosDoAtivo } from "@/lib/manutencao/preventivas-horizonte";

// GET /api/pcm/preventivas/ativo?ativoId= — planos aplicados ao ativo, cada um com a
// próxima ocorrência sem OS (o que a Nova OS com plano vai assumir).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const ativoId = req.nextUrl.searchParams.get("ativoId");
  if (!ativoId) return NextResponse.json({ data: [] });
  return NextResponse.json({ data: await planosDoAtivo(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, ativoId) });
}
