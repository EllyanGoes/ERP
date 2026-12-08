export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { DIMENSOES_ENTREVISTA, MOTIVOS_SAIDA, sincronizarTarefasAutomaticas } from "@/lib/rh-desligamento";

// Entrevista de desligamento — confidencial: só quem tem o módulo rh (decisão
// aberta no PRD: agregados p/ gestor numa fase futura).

const SIM_NAO = ["SIM", "NAO", "TALVEZ"];

// PUT { realizadaEm, formato, recusou?, motivoPrincipal?, motivosSecundarios?, notas?, voltaria?, recomendaria?, oQueManter?, oQueMudar?, comentarios? }
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const d = await prisma.rhDesligamento.findUnique({ where: { id: params.id }, select: { id: true, status: true } });
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  if (["CANCELADO", "REPROVADO", "SOLICITADO"].includes(d.status)) return NextResponse.json({ error: "Registre a entrevista com o desligamento em andamento ou concluído." }, { status: 409 });
  const b = await req.json().catch(() => ({}));
  const recusou = b.recusou === true;
  if (!recusou && !MOTIVOS_SAIDA[b.motivoPrincipal]) return NextResponse.json({ error: "Escolha o motivo principal da saída." }, { status: 400 });
  const notas: Record<string, number> = {};
  if (b.notas && typeof b.notas === "object") {
    for (const k of Object.keys(DIMENSOES_ENTREVISTA)) {
      const v = Number(b.notas[k]);
      if (v >= 1 && v <= 5) notas[k] = Math.round(v);
    }
  }
  const txt = (v: unknown) => String(v ?? "").trim() || null;
  const dados = {
    realizadaEm: b.realizadaEm ? new Date(b.realizadaEm) : new Date(),
    conduzidaPor: txt(b.conduzidaPor) ?? auth.session.nome,
    formato: ["PRESENCIAL", "TELEFONE", "FORMULARIO"].includes(b.formato) ? b.formato : "PRESENCIAL",
    recusou,
    motivoPrincipal: recusou ? null : b.motivoPrincipal,
    motivosSecundarios: recusou || !Array.isArray(b.motivosSecundarios) ? [] : b.motivosSecundarios.filter((m: string) => MOTIVOS_SAIDA[m] && m !== b.motivoPrincipal),
    notas: recusou ? undefined : notas,
    voltaria: !recusou && SIM_NAO.includes(b.voltaria) ? b.voltaria : null,
    recomendaria: !recusou && SIM_NAO.includes(b.recomendaria) ? b.recomendaria : null,
    oQueManter: recusou ? null : txt(b.oQueManter),
    oQueMudar: recusou ? null : txt(b.oQueMudar),
    comentarios: txt(b.comentarios),
    atualizadoPor: auth.session.nome,
  };
  await prismaSemEscopo.rhEntrevistaDesligamento.upsert({
    where: { desligamentoId: d.id },
    create: { desligamentoId: d.id, ...dados, criadoPor: auth.session.nome },
    update: dados,
  });
  if (d.status === "EM_ANDAMENTO") await sincronizarTarefasAutomaticas(d.id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const d = await prisma.rhDesligamento.findUnique({ where: { id: params.id }, select: { id: true, status: true } });
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  await prismaSemEscopo.rhEntrevistaDesligamento.deleteMany({ where: { desligamentoId: d.id } });
  if (d.status === "EM_ANDAMENTO") await sincronizarTarefasAutomaticas(d.id);
  return NextResponse.json({ ok: true });
}
