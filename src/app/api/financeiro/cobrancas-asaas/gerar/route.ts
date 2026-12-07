export const dynamic = "force-dynamic";
export const maxDuration = 300;

import { NextResponse } from "next/server";
import { empresasDoEscopo } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { gerarCobrancasDeContratos } from "@/lib/asaas/contratos";

// "Gerar agora": roda na hora a mesma rotina do cron diário, só para as
// empresas do escopo atual. Idempotente (não duplica parcela de contrato).
export async function POST() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const resumo = await gerarCobrancasDeContratos(new Date(), await empresasDoEscopo());
  return NextResponse.json({ data: resumo });
}
