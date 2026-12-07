export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";

// GET ?tipo=danfe|xml — arquivos da nota autorizada (guardados no blob).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const n = await db.notaFiscal.findFirst({ where: { id, empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID }, select: { modelo: true, chave: true, numero: true, xmlUrl: true, danfeUrl: true } });
  const xml = req.nextUrl.searchParams.get("tipo") === "xml";
  const url = xml ? n?.xmlUrl : n?.danfeUrl;
  if (!url) return NextResponse.json({ error: "Arquivo ainda não disponível." }, { status: 404 });
  const s = await streamBlob(url);
  if (!s) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  const nome = `${n!.modelo === "NFSE" ? "NFSe" : "NFe"}-${n!.numero}${xml ? ".xml" : ".pdf"}`;
  return new NextResponse(s.stream, { headers: { "Content-Type": xml ? "application/xml" : "application/pdf", "Content-Disposition": `${xml ? "attachment" : "inline"}; filename="${nome}"` } });
}
