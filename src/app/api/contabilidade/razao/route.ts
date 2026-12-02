export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { razaoDaConta } from "@/lib/razao-conta";

function parseDate(value: string | null, fallback: Date): Date {
  if (!value) return fallback;
  const d = new Date(value);
  return isNaN(d.getTime()) ? fallback : d;
}

// GET /api/contabilidade/razao?contaId=...&from=YYYY-MM-DD&to=YYYY-MM-DD
// Razão de uma conta: saldo inicial + movimentos (com saldo acumulado). Se a
// conta for sintética, agrega os descendentes (por prefixo de código) — isso dá
// o razão auxiliar (ex.: 1.1.2 Clientes mostra os movimentos de todos os clientes).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("contabilidade");
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const contaId = searchParams.get("contaId");
  if (!contaId) return NextResponse.json({ error: "Informe a conta" }, { status: 400 });

  const hoje = new Date();
  const from = parseDate(searchParams.get("from"), new Date(hoje.getFullYear(), hoje.getMonth(), 1));
  const to = parseDate(searchParams.get("to"), hoje);
  from.setUTCHours(0, 0, 0, 0);
  to.setUTCHours(23, 59, 59, 999);

  const r = await razaoDaConta(contaId, from, to);
  if (!r) return NextResponse.json({ error: "Conta não encontrada" }, { status: 404 });
  return NextResponse.json(r);
}
