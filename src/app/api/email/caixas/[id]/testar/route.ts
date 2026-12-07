export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { comImap, smtpDe, erroEmail } from "@/lib/email/caixa";

// Testa leitura (IMAP) e envio (SMTP) com a senha gravada.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const caixa = await prismaSemEscopo.caixaEmail.findUnique({ where: { id: params.id } });
  if (!caixa) return NextResponse.json({ error: "Caixa não encontrada" }, { status: 404 });
  if (!caixa.senha) return NextResponse.json({ imap: { ok: false, erro: "Senha não informada" }, smtp: { ok: false, erro: "Senha não informada" } });
  const imap = await comImap(caixa, async (c) => {
    const s = await c.status("INBOX", { messages: true, unseen: true });
    return { ok: true as const, mensagens: s ? s.messages : 0, naoLidas: s ? s.unseen : 0 };
  }).catch((e: any) => ({ ok: false as const, erro: erroEmail(e) }));
  const smtp = await smtpDe(caixa).verify().then(() => ({ ok: true as const })).catch((e: any) => ({ ok: false as const, erro: erroEmail(e) }));
  return NextResponse.json({ imap, smtp });
}
