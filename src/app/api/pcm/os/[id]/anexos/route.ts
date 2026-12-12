export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { deleteBlobSeSolto } from "@/lib/manutencao/ss-anexos";
import { salvarAnexoOS } from "@/lib/manutencao/os-anexos";

type Ctx = { params: Promise<{ id: string }> };

// POST multipart (campo "file") — anexa documento/registro à OS.
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const os = await prisma.manutOrdem.findUnique({ where: { id }, select: { id: true } });
  if (!os) return NextResponse.json({ error: "OS não encontrada." }, { status: 404 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Nenhum arquivo enviado." }, { status: 400 });
  try {
    const a = await salvarAnexoOS(id, file, { criadoPor: auth.session.nome ?? auth.session.email ?? "ERP" });
    return NextResponse.json({ data: a }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao enviar." }, { status: 422 });
  }
}

// DELETE ?anexoId=
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const os = await prisma.manutOrdem.findUnique({ where: { id }, select: { id: true } });
  if (!os) return NextResponse.json({ error: "OS não encontrada." }, { status: 404 });
  const a = await prismaSemEscopo.manutOrdemAnexo.findFirst({ where: { id: req.nextUrl.searchParams.get("anexoId") ?? "", ordemId: id } });
  if (!a) return NextResponse.json({ error: "Anexo não encontrado." }, { status: 404 });
  await prismaSemEscopo.manutOrdemAnexo.delete({ where: { id: a.id } });
  await deleteBlobSeSolto(a.url);
  return NextResponse.json({ ok: true });
}
