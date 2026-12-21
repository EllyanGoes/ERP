export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { requireCaixa, comImap, enderecos, pastaEspecial, erroEmail } from "@/lib/email/caixa";
import { lerMensagem, htmlComInline } from "@/lib/email/mensagem";
import { opcaoDescadastro } from "@/lib/email/descadastro";

type Ctx = { params: { id: string; uid: string } };

// Abre a mensagem (marca como lida).
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const pasta = req.nextUrl.searchParams.get("pasta") || "INBOX";
  try {
    const r = await comImap(g.caixa, (c) => lerMensagem(c, pasta, Number(params.uid), true));
    if (!r) return NextResponse.json({ error: "Mensagem não encontrada" }, { status: 404 });
    const p = r.parsed;
    const refs = Array.isArray(p.references) ? p.references : p.references ? [p.references] : [];
    return NextResponse.json({
      data: {
        uid: Number(params.uid), pasta,
        assunto: p.subject || "(sem assunto)",
        de: enderecos(p.from), para: enderecos(p.to), cc: enderecos(p.cc), responderPara: enderecos(p.replyTo),
        data: p.date?.toISOString() ?? null,
        messageId: p.messageId ?? null, references: refs,
        html: htmlComInline(p), texto: p.text ?? "",
        estrela: r.flags.has("\\Flagged"),
        descadastro: (() => { const o = opcaoDescadastro(p); return o ? { metodo: o.metodo } : null; })(),
        anexos: p.attachments
          .map((a, idx) => ({ idx, nome: a.filename || `anexo-${idx + 1}`, tipo: a.contentType, tamanho: a.size, inline: !!a.cid && a.contentDisposition === "inline" }))
          .filter((a) => !a.inline),
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: `Não foi possível abrir a mensagem: ${erroEmail(e)}` }, { status: 502 });
  }
}

// Marcar lida/não lida, estrela.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const pasta = req.nextUrl.searchParams.get("pasta") || "INBOX";
  const body = (await req.json()) as { lida?: boolean; estrela?: boolean };
  await comImap(g.caixa, async (c) => {
    const lock = await c.getMailboxLock(pasta);
    try {
      const uid = params.uid;
      if (body.lida !== undefined) await (body.lida ? c.messageFlagsAdd(uid, ["\\Seen"], { uid: true }) : c.messageFlagsRemove(uid, ["\\Seen"], { uid: true }));
      if (body.estrela !== undefined) await (body.estrela ? c.messageFlagsAdd(uid, ["\\Flagged"], { uid: true }) : c.messageFlagsRemove(uid, ["\\Flagged"], { uid: true }));
    } finally { lock.release(); }
  });
  return NextResponse.json({ ok: true });
}

// Excluir = mover para a Lixeira (na própria Lixeira não faz nada destrutivo).
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const pasta = req.nextUrl.searchParams.get("pasta") || "INBOX";
  const r = await comImap(g.caixa, async (c) => {
    const lixeira = await pastaEspecial(c, "\\Trash");
    if (!lixeira) return { error: "A caixa não tem pasta Lixeira." };
    if (lixeira === pasta) return { error: "A mensagem já está na Lixeira." };
    const lock = await c.getMailboxLock(pasta);
    try { await c.messageMove(params.uid, lixeira, { uid: true }); } finally { lock.release(); }
    return { ok: true };
  });
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}
