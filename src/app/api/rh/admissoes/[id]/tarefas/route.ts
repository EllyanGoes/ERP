export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { PROCESSO_ADMISSAO, sincronizarTarefasAdmissao } from "@/lib/rh-admissao";
import { alterarTarefa } from "@/lib/rh-tarefas";

// PATCH /api/rh/admissoes/[id]/tarefas { tarefaId, acao: "concluir" | "reabrir" | "dispensar", motivo? }
// O onboarding continua depois de concluída a admissão (tarefas de D+30/D+60).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await prisma.rhAdmissao.findUnique({ where: { id: params.id }, select: { id: true, status: true } });
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  if (a.status === "CANCELADA") return NextResponse.json({ error: "Admissão cancelada." }, { status: 409 });
  const r = await alterarTarefa({
    processoTipo: PROCESSO_ADMISSAO, processoId: a.id, usuarioNome: auth.session.nome, body: await req.json().catch(() => ({})),
    sincronizar: () => sincronizarTarefasAdmissao(a.id),
  });
  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: r.status });
  return NextResponse.json({ ok: true });
}
