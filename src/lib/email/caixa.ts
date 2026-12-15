// Caixas de e-mail (IMAP/SMTP) dentro do ERP — módulo /email.
// Acesso: só quem está em CaixaEmail.usuariosIds lê/envia; ADMIN configura.
// Senha cifrada pelo cofre (processos-cofre) e NUNCA devolvida ao cliente.
import { NextResponse } from "next/server";
import { ImapFlow, type ListResponse } from "imapflow";
import nodemailer from "nodemailer";
import type { CaixaEmail } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireSession } from "@/lib/auth";
import { cifrar, decifrar, cofreConfigurado } from "@/lib/processos-cofre";

/** Senha de e-mail SÓ é gravada cifrada (sem o cofre a gravação é recusada). */
export const guardarSenha = (v: string) => cifrar(v);
export { cofreConfigurado };
const lerSenha = (v: string) => (v.startsWith("v1.") && cofreConfigurado() ? decifrar(v) : v);

/** Visão segura da caixa (sem senha). */
export function caixaPublica(c: CaixaEmail) {
  const { senha, ...resto } = c;
  return { ...resto, temSenha: !!senha };
}

type Guard =
  | { ok: true; caixa: CaixaEmail; userId: string; userNome: string; admin: boolean }
  | { ok: false; response: NextResponse };

/** Guard das rotas de uma caixa: sessão + estar entre os usuários da caixa. */
export async function requireCaixa(id: string): Promise<Guard> {
  const auth = await requireSession();
  if (!auth.ok) return auth;
  const caixa = await prismaSemEscopo.caixaEmail.findUnique({ where: { id } });
  if (!caixa || !caixa.ativo) return { ok: false, response: NextResponse.json({ error: "Caixa não encontrada" }, { status: 404 }) };
  if (!caixa.usuariosIds.includes(auth.session.sub)) {
    return { ok: false, response: NextResponse.json({ error: "Você não tem acesso a esta caixa." }, { status: 403 }) };
  }
  if (!caixa.senha) return { ok: false, response: NextResponse.json({ error: "Senha da caixa ainda não informada (Configurar caixas)." }, { status: 409 }) };
  return { ok: true, caixa, userId: auth.session.sub, userNome: auth.session.nome, admin: auth.session.perfil === "ADMIN" };
}

/** Abre a conexão IMAP, roda fn e fecha (serverless: uma conexão por request). */
export async function comImap<T>(caixa: Pick<CaixaEmail, "imapHost" | "imapPorta" | "usuario" | "senha">, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const client = new ImapFlow({
    host: caixa.imapHost, port: caixa.imapPorta, secure: caixa.imapPorta === 993,
    auth: { user: caixa.usuario, pass: lerSenha(caixa.senha ?? "") },
    logger: false, socketTimeout: 30_000, connectionTimeout: 15_000,
  });
  client.on("error", () => {});
  await client.connect();
  try { return await fn(client); }
  finally { await client.logout().catch(() => client.close()); }
}

export function smtpDe(caixa: CaixaEmail) {
  return nodemailer.createTransport({
    host: caixa.smtpHost, port: caixa.smtpPorta, secure: caixa.smtpPorta === 465,
    auth: { user: caixa.usuario, pass: lerSenha(caixa.senha ?? "") },
    connectionTimeout: 15_000,
  });
}

export type Pasta = { path: string; nome: string; especial: string | null; naoLidas?: number; total?: number };

const NOMES_ESPECIAIS: Record<string, string> = {
  "\\Inbox": "Caixa de entrada", "\\Sent": "Enviados", "\\Drafts": "Rascunhos",
  "\\Trash": "Lixeira", "\\Junk": "Spam", "\\Archive": "Arquivo",
};
const ORDEM = ["\\Inbox", "\\Sent", "\\Drafts", "\\Archive", "\\Junk", "\\Trash"];

/** Pastas da caixa, com especiais traduzidas e na ordem de um cliente de e-mail. */
export async function listarPastas(c: ImapFlow, comStatus = false): Promise<Pasta[]> {
  const lista: ListResponse[] = await c.list(comStatus ? { statusQuery: { unseen: true, messages: true } } : undefined);
  const pastas = lista
    .filter((p) => !p.flags.has("\\Noselect"))
    .map((p) => {
      const especial = p.path.toUpperCase() === "INBOX" ? "\\Inbox" : (p.specialUse ?? null);
      return {
        path: p.path,
        nome: (especial && NOMES_ESPECIAIS[especial]) || p.name,
        especial,
        naoLidas: p.status?.unseen, total: p.status?.messages,
      };
    });
  return pastas.sort((a, b) => {
    const ia = a.especial ? ORDEM.indexOf(a.especial) : 99, ib = b.especial ? ORDEM.indexOf(b.especial) : 99;
    return ia - ib || a.nome.localeCompare(b.nome);
  });
}

export async function pastaEspecial(c: ImapFlow, uso: "\\Sent" | "\\Trash" | "\\Drafts"): Promise<string | null> {
  const lista = await c.list();
  const achada = lista.find((p) => p.specialUse === uso);
  if (achada) return achada.path;
  const nomes = { "\\Sent": ["sent", "enviados", "sent items"], "\\Trash": ["trash", "lixeira", "deleted items"], "\\Drafts": ["drafts", "rascunhos"] }[uso];
  return lista.find((p) => nomes.includes(p.name.toLowerCase()))?.path ?? null;
}

export function enderecos(a: { value?: { name?: string; address?: string }[] } | { value?: { name?: string; address?: string }[] }[] | undefined | null) {
  const arr = Array.isArray(a) ? a.flatMap((x) => x.value ?? []) : (a?.value ?? []);
  return arr.map((v) => ({ nome: v.name || "", email: v.address || "" }));
}

/** Erro de IMAP/SMTP em português. */
export function erroEmail(e: any): string {
  if (e?.authenticationFailed || /authentication|invalid login|535/i.test(e?.message ?? "")) return "Usuário ou senha da caixa inválidos.";
  if (/ENOTFOUND|EAI_AGAIN/.test(e?.code ?? e?.message ?? "")) return "Servidor de e-mail não encontrado (confira o endereço).";
  if (/ETIMEDOUT|ECONNREFUSED|timeout/i.test(e?.code ?? e?.message ?? "")) return "O servidor de e-mail não respondeu (porta/servidor).";
  return e?.responseText || e?.response || e?.message || "Falha no servidor de e-mail.";
}
