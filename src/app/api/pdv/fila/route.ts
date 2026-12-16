export const dynamic = "force-dynamic";
// Fila de pagamento para o programa do PDV.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { filaDoCaixa } from "@/lib/pdv/fila";
import { terminalDaSessao } from "@/lib/pdv/servidor";

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.caixa.inserir");
  if (!auth.ok) return auth.response;
  const t = await terminalDaSessao(auth.session, new URL(req.url).searchParams.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  return NextResponse.json({ data: await filaDoCaixa(t.terminal.empresaId) });
}
