// Cancelar inscrição (List-Unsubscribe, RFC 2369 + RFC 8058) pelo leitor do ERP.
//
// O destino SEMPRE sai do cabeçalho da mensagem relida no servidor (nunca do
// cliente). Ordem de preferência:
//   1. UM_CLIQUE — https + "List-Unsubscribe-Post: List-Unsubscribe=One-Click":
//      o servidor faz o POST e pronto.
//   2. EMAIL     — mailto: envia o pedido pelo SMTP da própria caixa.
//   3. LINK      — só https sem um clique: devolve a URL para o usuário abrir
//      (a página do remetente pede confirmação lá).
// O POST de um clique só vai para https em host público (sem IP privado/local).
import { lookup } from "dns/promises";
import { isIP } from "net";
import type { ParsedMail } from "mailparser";

export type OpcaoDescadastro =
  | { metodo: "UM_CLIQUE"; destino: string }
  | { metodo: "EMAIL"; destino: string; para: string; assunto: string; corpo: string }
  | { metodo: "LINK"; destino: string };

function cabecalho(p: ParsedMail, nome: string): string | null {
  const l = p.headerLines.find((h) => h.key.toLowerCase() === nome);
  if (!l) return null;
  // headerLines traz a linha crua ("List-Unsubscribe: <...>"), possivelmente dobrada.
  return l.line.replace(/^[^:]+:\s*/, "").replace(/\r?\n[ \t]+/g, " ").trim();
}

/** Lê List-Unsubscribe e escolhe o melhor método. null = o remetente não oferece. */
export function opcaoDescadastro(p: ParsedMail): OpcaoDescadastro | null {
  const v = cabecalho(p, "list-unsubscribe");
  if (!v) return null;
  const uris = Array.from(v.matchAll(/<\s*([^>]+?)\s*>/g)).map((m) => m[1].trim());
  const https = uris.find((u) => /^https:\/\//i.test(u));
  const mailto = uris.find((u) => /^mailto:/i.test(u));
  const umClique = /list-unsubscribe\s*=\s*one-click/i.test(cabecalho(p, "list-unsubscribe-post") ?? "");
  if (https && umClique) return { metodo: "UM_CLIQUE", destino: https };
  if (mailto) {
    const [end, qs] = mailto.slice(7).split("?");
    const q = new URLSearchParams(qs ?? "");
    const para = decodeURIComponent(end || "").trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) {
      return { metodo: "EMAIL", destino: mailto, para, assunto: q.get("subject") || "unsubscribe", corpo: q.get("body") || "unsubscribe" };
    }
  }
  if (https) return { metodo: "LINK", destino: https };
  return null;
}

function ipPrivado(ip: string): boolean {
  if (isIP(ip) === 6) {
    const x = ip.toLowerCase();
    if (x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80")) return true;
    const v4 = x.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return v4 ? ipPrivado(v4[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** POST de um clique (RFC 8058). Lança erro legível. */
export async function descadastrarUmClique(url: string): Promise<void> {
  const u = new URL(url);
  if (u.protocol !== "https:") throw new Error("Endereço de descadastro inválido.");
  if (isIP(u.hostname) || /^localhost$/i.test(u.hostname)) throw new Error("Endereço de descadastro recusado.");
  const ips = await lookup(u.hostname, { all: true }).catch(() => []);
  if (!ips.length) throw new Error("O site de descadastro não foi encontrado.");
  if (ips.some((i) => ipPrivado(i.address))) throw new Error("Endereço de descadastro recusado.");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12_000);
  try {
    const r = await fetch(u, {
      method: "POST", redirect: "manual", signal: ctl.signal,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    // 2xx ou redirecionamento = aceito (alguns respondem 302 para uma página de "pronto").
    if (r.status >= 400) throw new Error(`O remetente respondeu ${r.status}.`);
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("O site do remetente não respondeu.");
    throw e;
  } finally { clearTimeout(t); }
}
