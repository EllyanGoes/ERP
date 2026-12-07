export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { requireCaixa, comImap, erroEmail } from "@/lib/email/caixa";
import { buscarUids, cabecalhos } from "@/lib/email/lista";

const POR_PAGINA = 50;

// Lista de mensagens da pasta (mais recentes primeiro), paginada, com busca.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const sp = req.nextUrl.searchParams;
  const pasta = sp.get("pasta") || "INBOX";
  const pagina = Math.max(1, Number(sp.get("pagina")) || 1);
  try {
    const r = await comImap(g.caixa, async (c) => {
      const lock = await c.getMailboxLock(pasta, { readOnly: true });
      try {
        const uids = await buscarUids(c, sp.get("busca")?.trim(), sp.get("filtro"));
        const data = await cabecalhos(c, uids.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA));
        return { data, total: uids.length, pagina, porPagina: POR_PAGINA };
      } finally { lock.release(); }
    });
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: `Não foi possível ler a caixa: ${erroEmail(e)}` }, { status: 502 });
  }
}
