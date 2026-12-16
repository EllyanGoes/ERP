// Apoio das rotas /api/pdv. O aparelho pertence a UMA empresa (a ativa quando
// foi registrado); as rotas usam essa empresa, e não a ativa na sessão, porque
// um pedido offline pode ser enviado depois de o usuário trocar de empresa.
import { NextResponse } from "next/server";
import type { PdvTerminal } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth";
import { requireSession, type RequireSessionResult } from "@/lib/auth";
import { temPermissao } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID, prismaSemEscopo } from "@/lib/prisma";
import { decimalToNumber } from "@/lib/utils";
import { diaSP, round2 } from "./calculo";
import type { PdvCentralDados } from "./tipos";

export const erro = (msg: string, status: number) => NextResponse.json({ error: msg }, { status });

/** Passa quem tem ao menos uma das permissões. */
export async function requireUmaDe(chaves: string[]): Promise<RequireSessionResult> {
  const auth = await requireSession();
  if (!auth.ok || auth.session.perfil === "ADMIN") return auth;
  for (const c of chaves) if (await temPermissao(auth.session.sub, c)) return auth;
  return { ok: false, response: erro("Sem permissão para esta ação", 403) };
}
/** Quem pode ter o programa do PDV no aparelho: vende ou recebe. */
export const USA_O_APARELHO = ["pdv.vendas.inserir", "pdv.caixa.inserir"];

export const empresaDaSessao = (s: SessionPayload) => s.activeEmpresaId ?? EMPRESA_PADRAO_ID;

export async function terminalDaSessao(
  session: SessionPayload, terminalId: string,
): Promise<{ ok: true; terminal: PdvTerminal } | { ok: false; response: NextResponse }> {
  const terminal = await prismaSemEscopo.pdvTerminal.findUnique({ where: { id: terminalId } });
  const permitidas = session.empresaIds ?? [empresaDaSessao(session)];
  if (!terminal || !permitidas.includes(terminal.empresaId)) {
    return { ok: false, response: erro("Este aparelho não está registrado para a sua empresa.", 404) };
  }
  if (!terminal.ativo) return { ok: false, response: erro("Este aparelho foi desativado pelo gerente.", 403) };
  return { ok: true, terminal };
}

export async function centralDaLoja(empresaId: string): Promise<PdvCentralDados | null> {
  const c = await prismaSemEscopo.pdvCentral.findUnique({ where: { empresaId }, include: { empresa: { select: { razaoSocial: true, nomeFantasia: true } } } });
  return c && { lojaId: empresaId, loja: c.empresa.nomeFantasia || c.empresa.razaoSocial, chave: c.chave, computador: c.computador, enderecos: c.enderecos };
}

/** Preço e desconto de cada item: tabela do balcão; fora dela, o preço do produto. */
export async function precosDoBalcao(tabelaPrecoId: string | null, itemIds?: string[]) {
  const mapa = new Map<string, { preco: number; descontoPct: number }>();
  if (!tabelaPrecoId) return mapa;
  const linhas = await prismaSemEscopo.tabelaPrecoItem.findMany({
    where: { tabelaPrecoId, ativo: true, itemId: itemIds ? { in: itemIds } : { not: null } },
    orderBy: { sequencia: "asc" },
    select: { itemId: true, precoVenda: true, vlrDesconto: true },
  });
  for (const l of linhas) {
    if (l.itemId && !mapa.has(l.itemId)) {
      mapa.set(l.itemId, { preco: round2(decimalToNumber(l.precoVenda)), descontoPct: decimalToNumber(l.vlrDesconto) });
    }
  }
  return mapa;
}

/** Tabelas de preço que o balcão pode usar: ativas e na vigência. */
export function whereTabelasVigentes(empresaId: string) {
  const hoje = new Date();
  return { empresaId, ativa: true, dataInicial: { lte: hoje }, OR: [{ dataFinal: null }, { dataFinal: { gte: hoje } }] };
}

export const DESCONTO_PADRAO_PCT = 5; // mesmo default de PdvConfig.descontoMaxPct

/** Limite de desconto (%) do usuário: o da empresa, ou 100 para quem pode passar dele. */
export async function limiteDesconto(session: SessionPayload, config: { descontoMaxPct: unknown } | null): Promise<number> {
  if (session.perfil === "ADMIN" || (await temPermissao(session.sub, "pdv.desconto.inserir"))) return 100;
  return config ? decimalToNumber(config.descontoMaxPct) : DESCONTO_PADRAO_PCT;
}

/**
 * ?de&ate (YYYY-MM-DD, padrão hoje) e ?loja, limitados às empresas do usuário.
 * `de`/`ate` servem para campos só de data (meia-noite UTC); `inicio`/`fim`,
 * para instantes, no fuso de Brasília.
 */
export function periodoDaUrl(req: Request, session: SessionPayload) {
  const sp = new URL(req.url).searchParams;
  const hoje = diaSP(new Date());
  const ler = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : v ? null : hoje);
  const de = ler(sp.get("de")), ate = ler(sp.get("ate"));
  if (!de || !ate || de > ate) return null;
  const todas = session.empresaIds ?? [empresaDaSessao(session)];
  const loja = sp.get("loja");
  if (loja && !todas.includes(loja)) return null;
  return {
    todas, lojas: loja ? [loja] : todas, de: new Date(`${de}T00:00:00.000Z`), ate: new Date(`${ate}T00:00:00.000Z`),
    inicio: new Date(`${de}T00:00:00-03:00`), fim: new Date(Date.parse(`${ate}T00:00:00-03:00`) + 86_400_000),
  };
}
