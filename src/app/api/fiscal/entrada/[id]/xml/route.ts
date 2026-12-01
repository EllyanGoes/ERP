export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";

// GET — XML da NF-e recebida (guardado no blob).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const nota = await db.documentoFiscalRecebido.findFirst({ where: { id, empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID }, select: { chave: true, xmlUrl: true } });
  if (!nota?.xmlUrl) return NextResponse.json({ error: "XML ainda não disponível (aguarde a Ciência / próxima consulta)." }, { status: 404 });
  const s = await streamBlob(nota.xmlUrl);
  if (!s) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  return new NextResponse(s.stream, { headers: { "Content-Type": "application/xml", "Content-Disposition": `attachment; filename="NFe${nota.chave}.xml"` } });
}
