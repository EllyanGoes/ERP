import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import changelog from "@/data/changelog.json";

// GET /api/atualizacoes — Histórico de atualizações do sistema (gerado do git
// log por scripts/gerar-changelog.mjs no prebuild). Paginado e com busca.
//   ?q=texto  ?tipo=novo|correcao|melhoria  ?offset=0  ?limit=200
type Entrada = { h: string; d: string; t: "novo" | "correcao" | "melhoria"; s: string; m: string };
const TODAS = changelog as Entrada[];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const q = norm(sp.get("q")?.trim() ?? "");
  const tipo = sp.get("tipo") ?? "";
  const offset = Math.max(0, Number(sp.get("offset")) || 0);
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit")) || 200));

  let lista = TODAS;
  if (tipo) lista = lista.filter((e) => e.t === tipo);
  if (q) lista = lista.filter((e) => norm(`${e.s} ${e.m}`).includes(q));

  return NextResponse.json({
    data: lista.slice(offset, offset + limit),
    total: lista.length,
    ultimo: TODAS[0]?.h ?? null,
  });
}
