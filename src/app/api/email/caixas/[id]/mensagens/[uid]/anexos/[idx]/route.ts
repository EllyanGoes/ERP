export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { requireCaixa, comImap } from "@/lib/email/caixa";
import { lerMensagem } from "@/lib/email/mensagem";

// Baixa/visualiza um anexo (inline p/ o popup; ?download=1 força download).
export async function GET(req: NextRequest, { params }: { params: { id: string; uid: string; idx: string } }) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const pasta = req.nextUrl.searchParams.get("pasta") || "INBOX";
  const r = await comImap(g.caixa, (c) => lerMensagem(c, pasta, Number(params.uid)));
  const a = r?.parsed.attachments[Number(params.idx)];
  if (!a) return NextResponse.json({ error: "Anexo não encontrado" }, { status: 404 });
  const nome = a.filename || `anexo-${Number(params.idx) + 1}`;
  // Inline só p/ tipos inofensivos (PDF/imagem/texto): HTML/SVG de e-mail nunca
  // roda no domínio do ERP.
  const seguro = /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)$/i.test(a.contentType || "");
  const disp = req.nextUrl.searchParams.get("download") || !seguro ? "attachment" : "inline";
  return new NextResponse(new Uint8Array(a.content), {
    headers: {
      "Content-Type": seguro ? a.contentType : "application/octet-stream",
      "Content-Disposition": `${disp}; filename*=UTF-8''${encodeURIComponent(nome)}`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
