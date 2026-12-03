export const dynamic = "force-dynamic";
// Vercel: cada chamada processa um LOTE; re-chamar continua pela idempotência.
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { executarConciliacaoPassivoDexion, type LinhaConciliacaoDexion } from "@/lib/conciliacao-passivo-dexion";

// POST /api/admin/conciliacao-passivo-dexion { dry?: boolean, linhas: [...] }
// Rota DESCARTÁVEL (uso único, 03/12/2026): lança no Contas a Pagar da Tramontin
// o passivo do Dexion que falta no ERP. Restrita a ADMIN. Remover após rodar.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || session.perfil !== "ADMIN") {
    return NextResponse.json({ error: "Acesso negado" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { dry?: boolean; linhas?: LinhaConciliacaoDexion[] };
  if (!Array.isArray(body.linhas) || body.linhas.length === 0) {
    return NextResponse.json({ error: "Envie as linhas" }, { status: 400 });
  }
  try {
    return NextResponse.json(await executarConciliacaoPassivoDexion(body.linhas, { dry: body.dry === true, budgetMs: 40_000 }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro" }, { status: 500 });
  }
}
