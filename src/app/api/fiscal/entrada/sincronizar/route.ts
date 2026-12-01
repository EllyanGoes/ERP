export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { sincronizarNotasRecebidas } from "@/lib/fiscal/entrada";
import { FiscalConfigError } from "@/lib/fiscal/provider";

// POST /api/fiscal/entrada/sincronizar — "Buscar agora" (empresa ativa).
export async function POST() {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  try {
    const r = await sincronizarNotasRecebidas(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
    return NextResponse.json({ data: r });
  } catch (e) {
    if (e instanceof FiscalConfigError) return NextResponse.json({ error: e.message }, { status: 422 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Falha ao consultar as notas." }, { status: 502 });
  }
}
