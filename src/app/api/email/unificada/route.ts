export const dynamic = "force-dynamic";
export const maxDuration = 45;
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireSession } from "@/lib/auth";
import { comImap, erroEmail } from "@/lib/email/caixa";
import { buscarUids, cabecalhos, type ItemLista } from "@/lib/email/lista";

const POR_PAGINA = 50;

// Caixa de entrada UNIFICADA: INBOX de todas as caixas do usuário, mescladas
// pela data de chegada; cada item diz de qual caixa veio.
export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const sp = req.nextUrl.searchParams;
  const pagina = Math.max(1, Number(sp.get("pagina")) || 1);
  const caixas = await prismaSemEscopo.caixaEmail.findMany({
    where: { ativo: true, senha: { not: null }, usuariosIds: { has: auth.session.sub } },
    orderBy: { nome: "asc" },
  });
  const erros: string[] = [];
  const porCaixa = await Promise.all(caixas.map(async (cx) => {
    try {
      return await comImap(cx, async (c) => {
        const lock = await c.getMailboxLock("INBOX", { readOnly: true });
        try {
          const uids = await buscarUids(c, sp.get("busca")?.trim(), sp.get("filtro"));
          // Para a página N da mescla bastam os N×50 mais novos de cada caixa.
          const itens = await cabecalhos(c, uids.slice(0, pagina * POR_PAGINA));
          const st = await c.status("INBOX", { unseen: true });
          const naoLidas = st ? st.unseen ?? 0 : 0;
          return { total: uids.length, naoLidas, itens: itens.map((i) => ({ ...i, caixaId: cx.id })) };
        } finally { lock.release(); }
      });
    } catch (e) {
      erros.push(`${cx.nome}: ${erroEmail(e)}`);
      return { total: 0, naoLidas: 0, itens: [] as (ItemLista & { caixaId: string })[] };
    }
  }));
  const todos = porCaixa.flatMap((p) => p.itens).sort((a, b) => (b.data ?? "").localeCompare(a.data ?? ""));
  return NextResponse.json({
    data: todos.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA),
    total: porCaixa.reduce((s, p) => s + p.total, 0),
    naoLidas: Object.fromEntries(caixas.map((cx, i) => [cx.id, porCaixa[i].naoLidas])),
    pagina, porPagina: POR_PAGINA,
    erro: erros.length ? erros.join(" · ") : null,
  });
}
