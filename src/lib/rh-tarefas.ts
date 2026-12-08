// Ações manuais nas tarefas de checklist do RH (admissão e desligamento).
// Tarefa com ação automática não se conclui à mão (conclui pela evidência) — só se dispensa com motivo.
import { prismaSemEscopo } from "@/lib/prisma";

export async function alterarTarefa(opts: {
  processoTipo: string; processoId: string; usuarioNome: string; sincronizar: () => Promise<unknown>;
  body: { tarefaId?: string; acao?: string; motivo?: string; observacao?: string; evidenciaDocumentoId?: string | null };
}): Promise<{ ok: true } | { ok: false; erro: string; status: number }> {
  const b = opts.body;
  const t = await prismaSemEscopo.rhTarefa.findFirst({ where: { id: String(b.tarefaId ?? ""), processoTipo: opts.processoTipo, processoId: opts.processoId } });
  if (!t) return { ok: false, erro: "Tarefa não encontrada", status: 404 };
  const extras = {
    ...(b.observacao !== undefined ? { observacao: String(b.observacao ?? "").trim() || null } : {}),
    ...(b.evidenciaDocumentoId !== undefined ? { evidenciaDocumentoId: b.evidenciaDocumentoId || null } : {}),
  };
  if (b.acao === "concluir") {
    if (t.acao) return { ok: false, erro: "Esta tarefa conclui sozinha quando a evidência aparece — ou dispense com motivo.", status: 409 };
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: new Date(), concluidaPor: opts.usuarioNome, automatica: false, dispensadaMotivo: null, ...extras } });
  } else if (b.acao === "dispensar") {
    const motivo = String(b.motivo ?? "").trim();
    if (!motivo) return { ok: false, erro: "Informe o motivo da dispensa.", status: 400 };
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: new Date(), concluidaPor: opts.usuarioNome, automatica: false, dispensadaMotivo: motivo, ...extras } });
  } else if (b.acao === "reabrir") {
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: { concluidaEm: null, concluidaPor: null, automatica: false, dispensadaMotivo: null, ...extras } });
    await opts.sincronizar(); // automática com evidência volta a concluir
  } else if (Object.keys(extras).length) {
    await prismaSemEscopo.rhTarefa.update({ where: { id: t.id }, data: extras });
  } else {
    return { ok: false, erro: "Ação inválida", status: 400 };
  }
  return { ok: true };
}
