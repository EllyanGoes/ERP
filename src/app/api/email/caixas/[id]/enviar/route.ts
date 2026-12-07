export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import MailComposer from "nodemailer/lib/mail-composer";
import type Mail from "nodemailer/lib/mailer";
import { requireCaixa, comImap, smtpDe, pastaEspecial, erroEmail } from "@/lib/email/caixa";
import { lerMensagem } from "@/lib/email/mensagem";

const lista = (v: FormDataEntryValue | null) =>
  String(v ?? "").split(/[,;]\s*/).map((s) => s.trim()).filter(Boolean);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Envia pelo SMTP da caixa e guarda uma cópia em Enviados (IMAP).
 * multipart: para, cc, cco, assunto, corpo (texto), inReplyTo, references,
 * citacaoHtml (mensagem original citada), encaminharPasta+encaminharUid
 * (anexa os anexos da original), arquivos (novos anexos).
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const fd = await req.formData();
  const para = lista(fd.get("para")), cc = lista(fd.get("cc")), cco = lista(fd.get("cco"));
  if (!para.length && !cc.length && !cco.length) return NextResponse.json({ error: "Informe ao menos um destinatário." }, { status: 400 });
  const assunto = String(fd.get("assunto") ?? "").trim();
  const corpo = String(fd.get("corpo") ?? "");
  const citacao = String(fd.get("citacaoHtml") ?? "");
  const assinatura = g.caixa.assinatura?.trim();

  const corpoHtml = `<div style="font-family:Arial,sans-serif;font-size:14px">${esc(corpo).replace(/\n/g, "<br>")}${assinatura ? `<br><br>--<br>${esc(assinatura).replace(/\n/g, "<br>")}` : ""}</div>`;
  const html = citacao ? `${corpoHtml}<br><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${citacao}</blockquote>` : corpoHtml;
  const texto = `${corpo}${assinatura ? `\n\n--\n${assinatura}` : ""}`;

  const attachments: Mail.Attachment[] = [];
  for (const f of fd.getAll("arquivos")) {
    if (f instanceof File && f.size > 0) attachments.push({ filename: f.name, content: Buffer.from(await f.arrayBuffer()), contentType: f.type || undefined });
  }
  const tot = attachments.reduce((s, a) => s + (a.content as Buffer).length, 0);
  if (tot > 4_000_000) return NextResponse.json({ error: "Anexos acima de 4 MB não passam pelo ERP — envie pelo webmail." }, { status: 413 });

  const encPasta = fd.get("encaminharPasta"), encUid = fd.get("encaminharUid");
  if (encPasta && encUid) {
    const orig = await comImap(g.caixa, (c) => lerMensagem(c, String(encPasta), Number(encUid)));
    for (const a of orig?.parsed.attachments ?? []) {
      if (a.cid && a.contentDisposition === "inline") continue;
      attachments.push({ filename: a.filename, content: a.content, contentType: a.contentType });
    }
  }

  const inReplyTo = String(fd.get("inReplyTo") ?? "") || undefined;
  const references = String(fd.get("references") ?? "") || undefined;
  const msg: Mail.Options = {
    from: { name: g.caixa.nome, address: g.caixa.email },
    to: para, cc, bcc: cco, subject: assunto, text: texto, html, attachments,
    inReplyTo, references,
  };

  try {
    await smtpDe(g.caixa).sendMail(msg);
  } catch (e: any) {
    return NextResponse.json({ error: `O servidor recusou o envio: ${erroEmail(e)}` }, { status: 502 });
  }

  // Cópia em Enviados + marca a original como respondida (melhor esforço).
  const respUid = fd.get("respondendoUid"), respPasta = fd.get("respondendoPasta");
  await comImap(g.caixa, async (c) => {
    const enviados = await pastaEspecial(c, "\\Sent");
    if (enviados) {
      const raw = await new MailComposer({ ...msg, bcc: undefined }).compile().build();
      await c.append(enviados, raw, ["\\Seen"]);
    }
    if (respUid && respPasta) {
      const lock = await c.getMailboxLock(String(respPasta));
      try { await c.messageFlagsAdd(String(respUid), ["\\Answered"], { uid: true }); } finally { lock.release(); }
    }
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
