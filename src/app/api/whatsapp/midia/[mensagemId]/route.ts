// Mídia de uma mensagem: baixa da Meta na 1ª vez (Blob privado) e serve pelo proxy.
export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { baixarMidiaMeta } from "@/lib/whatsapp-cloud/config";

export async function GET(req: NextRequest, { params }: { params: { mensagemId: string } }) {
  const auth = await requireModulo("pdv.whatsapp");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const m = await db.waMensagem.findFirst({ where: { id: params.mensagemId, conversa: { empresaId } } });
  if (!m?.midiaId) return NextResponse.json({ error: "Sem mídia" }, { status: 404 });
  if (!m.midiaPath) {
    const arq = await baixarMidiaMeta(empresaId, m.midiaId);
    if (!arq) return NextResponse.json({ error: "Mídia indisponível na Meta (expira em ~30 dias) ou conexão sem token." }, { status: 404 });
    const ext = (arq.mime.split("/")[1] ?? "bin").split(";")[0].replace(/[^a-z0-9]/gi, "").slice(0, 5) || "bin";
    const salvo = await uploadBlob(`whatsapp/${empresaId}/${m.id}.${ext}`, Buffer.from(arq.bytes), arq.mime);
    await db.waMensagem.update({ where: { id: m.id }, data: { midiaPath: salvo.url, midiaMime: arq.mime } });
    m.midiaPath = salvo.url;
  }
  return NextResponse.redirect(new URL(m.midiaPath, req.url));
}
