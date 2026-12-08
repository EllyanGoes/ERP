export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { criarAnexoSst } from "@/lib/sst-anexo";
import { carregarDocumentoCompleto, excluirDocumentoParaLixeira } from "@/lib/documentos";

type Ctx = { params: Promise<{ id: string }> };

// POST multipart { file (1..n), legenda? } — registro fotográfico do DDS.
// Cada foto vira Documento no GED (pasta "DDS — registro fotográfico").
export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const dds = await prisma.sstDds.findUnique({ where: { id }, select: { id: true, numero: true, tema: true, empresaId: true, _count: { select: { fotos: true } } } });
  if (!dds) return NextResponse.json({ error: "DDS não encontrado" }, { status: 404 });
  const form = await req.formData();
  const arquivos = form.getAll("file").filter((f): f is File => typeof f === "object" && !!f && "arrayBuffer" in f);
  if (arquivos.length === 0) return NextResponse.json({ error: "Escolha ao menos uma foto." }, { status: 400 });
  const naoImagem = arquivos.find((f) => f.type && !f.type.startsWith("image/"));
  if (naoImagem) return NextResponse.json({ error: `"${naoImagem.name}" não é uma imagem.` }, { status: 400 });
  const legenda = String(form.get("legenda") ?? "").trim() || null;

  const criadas: { id: string; documentoId: string; legenda: string | null }[] = [];
  let n = dds._count.fotos;
  for (const file of arquivos) {
    n += 1;
    const r = await criarAnexoSst({
      file, tipo: "dds-foto", titulo: `${dds.numero} — ${dds.tema} — foto ${n}`,
      empresaId: dds.empresaId, usuarioNome: auth.session.nome,
    });
    if ("erro" in r) {
      return NextResponse.json({ error: `${file.name}: ${r.erro}`, data: criadas }, { status: criadas.length ? 207 : r.status });
    }
    const foto = await prismaSemEscopo.sstDdsFoto.create({ data: { ddsId: dds.id, documentoId: r.documentoId, legenda }, select: { id: true, documentoId: true, legenda: true } });
    criadas.push(foto);
  }
  return NextResponse.json({ data: criadas }, { status: 201 });
}

// PATCH ?fotoId= { legenda }
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const fotoId = new URL(req.url).searchParams.get("fotoId") ?? "";
  const b = await req.json().catch(() => ({}));
  const dds = await prisma.sstDds.findUnique({ where: { id }, select: { id: true } }); // escopo da empresa
  const foto = dds ? await prismaSemEscopo.sstDdsFoto.findFirst({ where: { id: fotoId, ddsId: dds.id } }) : null;
  if (!foto) return NextResponse.json({ error: "Foto não encontrada" }, { status: 404 });
  await prismaSemEscopo.sstDdsFoto.update({ where: { id: foto.id }, data: { legenda: String(b.legenda ?? "").trim() || null } });
  return NextResponse.json({ ok: true });
}

// DELETE ?fotoId= — tira a foto do DDS e manda o arquivo para a lixeira do GED.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const fotoId = new URL(req.url).searchParams.get("fotoId") ?? "";
  const dds = await prisma.sstDds.findUnique({ where: { id }, select: { id: true } });
  const foto = dds ? await prismaSemEscopo.sstDdsFoto.findFirst({ where: { id: fotoId, ddsId: dds.id } }) : null;
  if (!foto) return NextResponse.json({ error: "Foto não encontrada" }, { status: 404 });
  await prismaSemEscopo.sstDdsFoto.delete({ where: { id: foto.id } });
  const doc = await carregarDocumentoCompleto(foto.documentoId);
  if (doc) await excluirDocumentoParaLixeira(doc, auth.session).catch((e) => console.error("[sst/dds/fotos] lixeira:", e));
  return NextResponse.json({ ok: true });
}
