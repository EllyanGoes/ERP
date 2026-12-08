export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { PROCESSO_DESLIGAMENTO, sincronizarTarefasAutomaticas } from "@/lib/rh-desligamento";
import { alterarTarefa } from "@/lib/rh-tarefas";

// PATCH /api/rh/desligamentos/[id]/tarefas { tarefaId, acao: "concluir" | "reabrir" | "dispensar", motivo?, observacao?, evidenciaDocumentoId? }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const d = await prisma.rhDesligamento.findUnique({ where: { id: params.id }, select: { id: true, status: true } }); // escopo da empresa
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  if (d.status !== "EM_ANDAMENTO") return NextResponse.json({ error: "Checklist só muda com o desligamento em andamento." }, { status: 409 });
  const r = await alterarTarefa({
    processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id, usuarioNome: auth.session.nome, body: await req.json().catch(() => ({})),
    sincronizar: () => sincronizarTarefasAutomaticas(d.id),
  });
  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: r.status });
  return NextResponse.json({ ok: true });
}
