export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { requireCaixa, comImap, erroEmail } from "@/lib/email/caixa";

const POR_PAGINA = 50;

// Lista de mensagens da pasta (mais recentes primeiro), paginada, com busca.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const sp = req.nextUrl.searchParams;
  const pasta = sp.get("pasta") || "INBOX";
  const pagina = Math.max(1, Number(sp.get("pagina")) || 1);
  const busca = sp.get("busca")?.trim();
  const filtro = sp.get("filtro"); // "naoLidas"
  try {
    const r = await comImap(g.caixa, async (c) => {
      const lock = await c.getMailboxLock(pasta, { readOnly: true });
      try {
        const query: Record<string, unknown> = { all: true };
        if (busca) Object.assign(query, { all: undefined, or: [{ subject: busca }, { from: busca }, { to: busca }, { body: busca }] });
        if (filtro === "naoLidas") Object.assign(query, { all: undefined, seen: false });
        const uids = ((await c.search(query as any, { uid: true })) || []).sort((a, b) => b - a);
        const total = uids.length;
        const fatia = uids.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
        const msgs: any[] = [];
        if (fatia.length) {
          for await (const m of c.fetch(fatia.join(","), { uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true, size: true }, { uid: true })) {
            const temAnexo = JSON.stringify(m.bodyStructure ?? {}).includes('"disposition":"attachment"');
            msgs.push({
              uid: m.uid,
              assunto: m.envelope?.subject || "(sem assunto)",
              de: (m.envelope?.from ?? []).map((a) => ({ nome: a.name || "", email: a.address || "" })),
              para: (m.envelope?.to ?? []).map((a) => ({ nome: a.name || "", email: a.address || "" })),
              data: (m.envelope?.date ?? m.internalDate)?.toString() ? new Date((m.envelope?.date ?? m.internalDate) as Date).toISOString() : null,
              lida: m.flags?.has("\\Seen") ?? false,
              estrela: m.flags?.has("\\Flagged") ?? false,
              respondida: m.flags?.has("\\Answered") ?? false,
              temAnexo, tamanho: m.size,
            });
          }
        }
        msgs.sort((a, b) => b.uid - a.uid);
        return { data: msgs, total, pagina, porPagina: POR_PAGINA };
      } finally { lock.release(); }
    });
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: `Não foi possível ler a caixa: ${erroEmail(e)}` }, { status: 502 });
  }
}
