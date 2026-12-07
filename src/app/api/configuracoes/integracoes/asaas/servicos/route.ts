export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { asaas, type ListaAsaas } from "@/lib/asaas/api";
import { integracaoAsaas } from "@/lib/asaas/config";

// Serviços municipais (lista da prefeitura via Asaas) para a NFS-e.
export async function GET(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const empresaId = req.nextUrl.searchParams.get("empresaId") ?? "";
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const integ = await integracaoAsaas(empresaId, false);
  if (!integ) return NextResponse.json({ error: "Salve a chave de API primeiro." }, { status: 422 });
  try {
    const r = await asaas<ListaAsaas<{ id: string; description: string; issTax?: number }>>(integ.cred, "/fiscalInfo/services", { query: { description: q, limit: 50 } });
    return NextResponse.json({ data: r.data.map((s) => ({ id: s.id, descricao: s.description, iss: s.issTax ?? null })) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
