export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { sincronizarTarefasAdmissao } from "@/lib/rh-admissao";

async function carregar(id: string) {
  return prisma.rhAdmissao.findUnique({ where: { id }, select: { id: true, status: true } });
}

// POST { nome, obrigatorio? } — documento extra.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await carregar(params.id);
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim();
  if (!nome) return NextResponse.json({ error: "Informe o nome do documento." }, { status: 400 });
  const ult = await prismaSemEscopo.rhAdmissaoDocumento.findFirst({ where: { admissaoId: a.id }, orderBy: { ordem: "desc" }, select: { ordem: true } });
  await prismaSemEscopo.rhAdmissaoDocumento.create({ data: { admissaoId: a.id, tipo: "OUTRO", nome, obrigatorio: b.obrigatorio !== false, ordem: (ult?.ordem ?? 0) + 1 } });
  await sincronizarTarefasAdmissao(a.id);
  return NextResponse.json({ ok: true }, { status: 201 });
}

// PATCH { docId, acao: "receber" (documentoId? — arquivo opcional) | "dispensar" (motivo) | "reabrir" | "remover" }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await carregar(params.id);
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const doc = await prismaSemEscopo.rhAdmissaoDocumento.findFirst({ where: { id: String(b.docId ?? ""), admissaoId: a.id } });
  if (!doc) return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });
  if (b.acao === "receber") {
    await prismaSemEscopo.rhAdmissaoDocumento.update({ where: { id: doc.id }, data: { status: "RECEBIDO", documentoId: b.documentoId ?? doc.documentoId, recebidoEm: new Date(), recebidoPor: auth.session.nome, observacao: null } });
  } else if (b.acao === "anexar") {
    await prismaSemEscopo.rhAdmissaoDocumento.update({ where: { id: doc.id }, data: { documentoId: b.documentoId || null } });
  } else if (b.acao === "dispensar") {
    const motivo = String(b.motivo ?? "").trim();
    if (!motivo) return NextResponse.json({ error: "Informe o motivo." }, { status: 400 });
    await prismaSemEscopo.rhAdmissaoDocumento.update({ where: { id: doc.id }, data: { status: "DISPENSADO", observacao: motivo, recebidoEm: new Date(), recebidoPor: auth.session.nome } });
  } else if (b.acao === "reabrir") {
    await prismaSemEscopo.rhAdmissaoDocumento.update({ where: { id: doc.id }, data: { status: "PENDENTE", observacao: null, recebidoEm: null, recebidoPor: null } });
  } else if (b.acao === "remover") {
    if (doc.tipo !== "OUTRO") return NextResponse.json({ error: "Documento padrão não se remove — dispense com motivo." }, { status: 409 });
    await prismaSemEscopo.rhAdmissaoDocumento.delete({ where: { id: doc.id } });
  } else {
    return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
  }
  await sincronizarTarefasAdmissao(a.id);
  return NextResponse.json({ ok: true });
}
