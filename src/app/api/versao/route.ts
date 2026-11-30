export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";

// GET /api/versao — versão do deploy que está no ar (o cliente compara com a
// dele para mostrar "Nova versão disponível · Atualizar").
export function GET() {
  return NextResponse.json(
    { versao: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "dev" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
