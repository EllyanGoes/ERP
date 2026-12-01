export const dynamic = "force-dynamic";
// Regera a GRADE de duplicatas de um Documento de Entrada CONCLUÍDO pela
// condição de pagamento atual do DE (mesma soma) — lógica em
// lib/compras-regerar-grade.ts. Chamado pela tela do DE quando a condição muda
// depois da conclusão.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { ErroGrade, regerarGradeDocumento } from "@/lib/compras-regerar-grade";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloAny(["compras", "financeiro"]);
  if (!auth.ok) return auth.response;
  const body = await req.json().catch(() => ({} as { condicaoPagamentoId?: string | null }));
  try {
    const r = await regerarGradeDocumento(params.id, { condicaoPagamentoId: body.condicaoPagamentoId });
    return NextResponse.json({ data: { removidos: r.removidos, criados: r.criados } });
  } catch (e) {
    if (e instanceof ErroGrade) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao regerar a grade." }, { status: 400 });
  }
}
