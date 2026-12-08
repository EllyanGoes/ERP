export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { PROCESSO_DESLIGAMENTO, sincronizarTarefasAutomaticas } from "@/lib/rh-desligamento";

// PATCH /api/rh/desligamentos/[id]/tarefas { tarefaId, acao: "concluir" | "reabrir" | "dispensar", motivo?, observacao?, evidenciaDocumentoId? }
// Tarefa com ação automática não se conclui à mão (conclui pela evidência) — só se dispensa com motivo.
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const d = await prisma.rhDesligamento.findUnique({ where: { id: params.id }, select: { id: true, status: true } }); // escopo da empresa
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  if (d.status !== "EM_ANDAMENTO") return NextResponse.json({ error: "Checklist só muda com o desligamento em andamento." }, { status: 409 });
  const b = await req.json().catch(() => ({}));
  const t = await prismaSemEscopo.rhTarefa.findFirst({ where: { id: String(b.tarefaId ?? ""), processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id } });
  if (!t) return NextResponse.json({ error: "Tarefa não encontrada" }, { status: 404 });
  const extras = {
    ...(b.observacao !== undefined ? { observacao: String(b.observacao ?? "").trim() || null } : {}),
    ...(b.evidenciaDocumentoId !== undefined ? { evidenciaDocumentoId: b.evidenciaDocumentoId || null } : {}),
  };
  if (b.acao === "concluir") {
    if (t.acao) return NextResponse.json({ error: "Esta tarefa conclui sozinha quando a evidência aparece — ou dispense com motivo." }, { status: 409 });
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: new Date(), concluidaPor: auth.session.nome, automatica: false, dispensadaMotivo: null, ...extras } });
  } else if (b.acao === "dispensar") {
    const motivo = String(b.motivo ?? "").trim();
    if (!motivo) return NextResponse.json({ error: "Informe o motivo da dispensa." }, { status: 400 });
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: new Date(), concluidaPor: auth.session.nome, automatica: false, dispensadaMotivo: motivo, ...extras } });
  } else if (b.acao === "reabrir") {
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: null, concluidaPor: null, automatica: false, dispensadaMotivo: null, ...extras } });
    await sincronizarTarefasAutomaticas(d.id); // automática com evidência volta a concluir
  } else if (Object.keys(extras).length) {
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: extras });
  } else {
    return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
