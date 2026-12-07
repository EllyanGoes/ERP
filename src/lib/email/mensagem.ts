import { simpleParser, type ParsedMail } from "mailparser";
import type { ImapFlow } from "imapflow";

/** Baixa e interpreta a mensagem (uid) da pasta. Retorna null se não existir. */
export async function lerMensagem(c: ImapFlow, pasta: string, uid: number, marcarLida = false): Promise<{ parsed: ParsedMail; flags: Set<string> } | null> {
  const lock = await c.getMailboxLock(pasta);
  try {
    const m = await c.fetchOne(String(uid), { uid: true, source: true, flags: true }, { uid: true });
    if (!m || !m.source) return null;
    if (marcarLida && !m.flags?.has("\\Seen")) await c.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    return { parsed: await simpleParser(m.source), flags: m.flags ?? new Set() };
  } finally { lock.release(); }
}

/** HTML com as imagens inline (cid:) trocadas por data: URI. */
export function htmlComInline(p: ParsedMail): string | null {
  let html = typeof p.html === "string" ? p.html : null;
  if (!html) return null;
  for (const a of p.attachments) {
    if (!a.cid || a.size > 3_000_000) continue;
    const uri = `data:${a.contentType};base64,${a.content.toString("base64")}`;
    html = html.split(`cid:${a.cid}`).join(uri);
  }
  return html;
}
