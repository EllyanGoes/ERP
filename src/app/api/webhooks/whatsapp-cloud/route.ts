// Webhook da WhatsApp Cloud API (Meta) — espelho SOMENTE LEITURA.
// Público no middleware (/api/webhooks/*): GET = verificação (hub.verify_token),
// POST = eventos assinados com X-Hub-Signature-256 (App Secret). Fail-closed.
export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { assinaturaValida, processarWebhook } from "@/lib/whatsapp-cloud/espelho";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const esperado = process.env.WA_CLOUD_VERIFY_TOKEN;
  if (esperado && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === esperado) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200 });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

export async function POST(req: NextRequest) {
  const corpo = await req.text();
  if (!assinaturaValida(corpo, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });
  }
  try {
    await processarWebhook(JSON.parse(corpo));
  } catch (e) {
    // 500 faz a Meta reenviar (idempotente por metaId).
    console.error("[whatsapp-cloud] erro ao processar", e);
    return NextResponse.json({ error: "Falha ao processar" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
