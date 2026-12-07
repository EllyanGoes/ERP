export const dynamic = "force-dynamic";
export const maxDuration = 300;

import { NextRequest, NextResponse } from "next/server";
import { gerarCobrancasDeContratos } from "@/lib/asaas/contratos";

/**
 * Cron diário: gera as parcelas dos contratos de receita que vencem dentro da
 * antecedência configurada e manda cobrança + NFS-e pela Asaas (empresas com a
 * integração ativa). Protegido por CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const resumo = await gerarCobrancasDeContratos();
  return NextResponse.json({ ok: true, resumo });
}
