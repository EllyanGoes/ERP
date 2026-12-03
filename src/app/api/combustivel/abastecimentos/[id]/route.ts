export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { excluirAbastecimento, ErroAbastecimento } from "@/lib/abastecimento";

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloAny(["almoxarifado", "compras", "financeiro"]);
  if (!auth.ok) return auth.response;
  try {
    await excluirAbastecimento(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, params.id, req);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroAbastecimento) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
