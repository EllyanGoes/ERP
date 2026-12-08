export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { streamBlob } from "@/lib/blob";
import { assinaturaPorToken } from "@/lib/assinatura/epi";

// GET — cópia do PDF assinado p/ o colaborador, enquanto o link valer.
export async function GET(_: NextRequest, { params }: { params: { token: string } }) {
  const a = await assinaturaPorToken(params.token);
  if (!a || a.status !== "ASSINADA" || !a.pdfUrl) return NextResponse.json({ error: "Documento indisponível." }, { status: 404 });
  if (!a.linkExpiraEm || a.linkExpiraEm.getTime() < Date.now()) return NextResponse.json({ error: "O link expirou." }, { status: 410 });
  const s = await streamBlob(a.pdfUrl);
  if (!s) return NextResponse.json({ error: "Documento indisponível." }, { status: 404 });
  return new NextResponse(s.stream, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="termo-epi-${a.codigo}.pdf"`, "Cache-Control": "no-store" } });
}
