export const dynamic = "force-dynamic";
// Anexos do Documento de Entrada: foto/scan do comprovante da compra (cupom,
// NF em papel, orçamento, recibo). Sem o XML da NF-e, a conclusão da entrada
// exige ao menos um (ver ../concluir). Arquivos no Blob privado (lib/blob).
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { uploadBlob, deleteBlob } from "@/lib/blob";
import { prisma } from "@/lib/prisma";
import { temXmlNfe } from "@/lib/comprovante-entrada";

type Params = { params: { id: string } };
const TIPOS = ["CUPOM", "NF", "ORCAMENTO", "RECIBO", "OUTRO"];

export async function GET(_: NextRequest, { params }: Params) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const anexos = await prisma.anexoConferencia.findMany({ where: { conferenciaId: params.id }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({ data: anexos });
}

/** POST multipart: campo "file" + "tipoDocumento". */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const de = await prisma.conferenciaCompra.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!de) return NextResponse.json({ error: "Documento de entrada não encontrado" }, { status: 404 });

  const fd = await req.formData();
  const file = fd.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "Nenhum arquivo enviado" }, { status: 400 });
  // Limite do corpo na Vercel (~4,5 MB): a tela já reduz as fotos antes de enviar.
  if (file.size > 4.4 * 1024 * 1024) return NextResponse.json({ error: "Arquivo muito grande (máx. 4,4 MB). Envie a foto pela câmera da tela ou um PDF menor." }, { status: 413 });
  const tipoDocumento = TIPOS.includes(String(fd.get("tipoDocumento"))) ? String(fd.get("tipoDocumento")) : "OUTRO";

  const blob = await uploadBlob(`conferencias/${params.id}/${Date.now()}-${file.name}`, file, file.type || undefined);
  const anexo = await prisma.anexoConferencia.create({
    data: {
      conferenciaId: params.id, tipoDocumento, nome: file.name, url: blob.url, tamanho: file.size,
      tipo: file.type || "application/octet-stream", criadoPor: auth.session.nome ?? null,
    },
  });
  return NextResponse.json({ data: anexo }, { status: 201 });
}

/** DELETE ?anexoId= */
export async function DELETE(req: NextRequest, { params }: Params) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const anexoId = req.nextUrl.searchParams.get("anexoId") ?? "";
  const a = await prisma.anexoConferencia.findFirst({ where: { id: anexoId, conferenciaId: params.id } });
  if (!a) return NextResponse.json({ error: "Anexo não encontrado" }, { status: 404 });
  // Entrada concluída sem XML não pode ficar sem comprovante.
  const de = await prisma.conferenciaCompra.findUnique({ where: { id: params.id }, select: { status: true, chaveNFe: true, _count: { select: { anexos: true } } } });
  if (de && de.status !== "PENDENTE" && de.status !== "EM_CONFERENCIA" && !temXmlNfe(de.chaveNFe) && de._count.anexos <= 1) {
    return NextResponse.json({ error: "Esta entrada foi concluída sem XML da NF-e: o comprovante é obrigatório. Envie o novo arquivo antes de excluir este." }, { status: 422 });
  }
  await prisma.anexoConferencia.delete({ where: { id: a.id } });
  await deleteBlob(a.url).catch(() => {});
  return NextResponse.json({ ok: true });
}
