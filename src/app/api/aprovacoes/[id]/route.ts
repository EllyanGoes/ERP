export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { APROVACAO_INCLUDE, comNomeSolicitante } from "@/lib/aprovacoes-include";

// GET /api/aprovacoes/[id] — uma aprovação de compras, no mesmo formato da
// lista (detalhe do app mobile). Só o aprovador designado ou um ADMIN.
export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;

  const item = await prisma.aprovacaoSC.findUnique({ where: { id: params.id }, include: APROVACAO_INCLUDE });
  if (!item) return NextResponse.json({ error: "Aprovação não encontrada" }, { status: 404 });
  if (item.aprovadorId !== auth.session.sub && auth.session.perfil !== "ADMIN") {
    return NextResponse.json({ error: "Esta aprovação não é sua" }, { status: 403 });
  }
  const [data] = await comNomeSolicitante([item]);
  return NextResponse.json({ data });
}
