// Apoio das rotas /api/pdv. O aparelho pertence a UMA empresa (a ativa quando
// foi registrado); as rotas usam essa empresa, e não a ativa na sessão, porque
// um pedido offline pode ser enviado depois de o usuário trocar de empresa.
import { NextResponse } from "next/server";
import type { PdvTerminal } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth";
import { temPermissao } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID, prismaSemEscopo } from "@/lib/prisma";
import { decimalToNumber } from "@/lib/utils";
import { round2 } from "./calculo";

export const erro = (msg: string, status: number) => NextResponse.json({ error: msg }, { status });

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

export const DESCONTO_PADRAO_PCT = 5; // mesmo default de PdvConfig.descontoMaxPct

/** Limite de desconto (%) do usuário: o da empresa, ou 100 para quem pode passar dele. */
export async function limiteDesconto(session: SessionPayload, config: { descontoMaxPct: unknown } | null): Promise<number> {
  if (session.perfil === "ADMIN" || (await temPermissao(session.sub, "pdv.desconto.inserir"))) return 100;
  return config ? decimalToNumber(config.descontoMaxPct) : DESCONTO_PADRAO_PCT;
}
