export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prismaSemEscopo } from "@/lib/prisma";
import { chavePublicaPush } from "@/lib/push";

// Web Push do app mobile (docs/mobile-web-prd.md).
// GET    → chave pública VAPID (null = push não configurado no servidor)
// POST   { subscription }  → inscreve este aparelho para o usuário logado
// DELETE { endpoint }      → desinscreve este aparelho

export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  return NextResponse.json({ publicKey: chavePublicaPush() });
}

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const sub = b?.subscription;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const chave = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !chave) {
    return NextResponse.json({ error: "Inscrição inválida." }, { status: 400 });
  }
  const userAgent = req.headers.get("user-agent")?.slice(0, 300) ?? null;
  // O mesmo aparelho pode trocar de usuário (login de outra pessoa): o endpoint
  // passa a ser do usuário logado agora.
  await prismaSemEscopo.pushInscricao.upsert({
    where: { endpoint },
    create: { usuarioId: auth.session.sub, endpoint, p256dh, auth: chave, userAgent },
    update: { usuarioId: auth.session.sub, colaboradorId: null, aparelhoId: null, p256dh, auth: chave, userAgent },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const endpoint = typeof b?.endpoint === "string" ? b.endpoint : "";
  if (endpoint) await prismaSemEscopo.pushInscricao.deleteMany({ where: { endpoint, usuarioId: auth.session.sub } });
  return NextResponse.json({ ok: true });
}
