export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// Temas de DDS (banco de assuntos com roteiro). Excluir tema já usado = inativar.

// GET /api/sst/dds-temas — todos (ativos primeiro), com quantos DDS e o último uso.
export async function GET() {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const temas = await prisma.sstDdsTema.findMany({
    orderBy: [{ ativo: "desc" }, { titulo: "asc" }],
    include: { _count: { select: { dds: true } }, dds: { orderBy: { data: "desc" }, take: 1, select: { data: true } } },
  });
  const data = temas.map(({ dds, ...t }) => ({ ...t, ultimoUso: dds[0]?.data ?? null }));
  return NextResponse.json({ data });
}

// POST { titulo, conteudo? }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const titulo = String(b.titulo ?? "").trim();
  if (!titulo) return NextResponse.json({ error: "Informe o tema." }, { status: 400 });
  try {
    const t = await prisma.sstDdsTema.create({ data: { empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, titulo, conteudo: b.conteudo?.trim() || null } });
    return NextResponse.json({ data: t }, { status: 201 });
  } catch { return NextResponse.json({ error: "Já existe um tema com esse título." }, { status: 400 }); }
}

// PATCH ?id= { titulo?, conteudo?, ativo? }
export async function PATCH(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const b = await req.json().catch(() => ({}));
  const data: { titulo?: string; conteudo?: string | null; ativo?: boolean } = {};
  if (b.titulo !== undefined) { const t = String(b.titulo).trim(); if (!t) return NextResponse.json({ error: "Informe o tema." }, { status: 400 }); data.titulo = t; }
  if (b.conteudo !== undefined) data.conteudo = b.conteudo?.trim() || null;
  if (typeof b.ativo === "boolean") data.ativo = b.ativo;
  try {
    const t = await prisma.sstDdsTema.update({ where: { id }, data });
    return NextResponse.json({ data: t });
  } catch { return NextResponse.json({ error: "Não foi possível salvar (título repetido?)." }, { status: 400 }); }
}

// DELETE ?id= — tema sem DDS some; tema já usado é só inativado (histórico preservado).
export async function DELETE(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const usos = await prisma.sstDds.count({ where: { temaId: id } });
  if (usos > 0) {
    await prisma.sstDdsTema.update({ where: { id }, data: { ativo: false } });
    return NextResponse.json({ ok: true, inativado: true });
  }
  await prisma.sstDdsTema.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
