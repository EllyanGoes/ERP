export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { listarContasPagarTela } from "@/lib/contas-pagar-lista";

// GET /api/contas-pagar/[id]/detalhe — o título no MESMO formato da tela de
// Contas a Pagar, para abrir o detalhe (pagar, editar, anexos…) fora dela
// (ex.: popup na ficha do fornecedor).
export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const [row] = await listarContasPagarTela({ id: params.id });
  if (!row) return NextResponse.json({ error: "Título não encontrado" }, { status: 404 });
  return NextResponse.json({ data: row });
}
