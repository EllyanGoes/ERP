export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextRequest, NextResponse } from "next/server";
import { requireCaixa, comImap, erroEmail } from "@/lib/email/caixa";

// Marca como lidas: { uids: number[] } ou { todas: true } (toda a pasta).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const g = await requireCaixa(params.id);
  if (!g.ok) return g.response;
  const pasta = req.nextUrl.searchParams.get("pasta") || "INBOX";
  const body = (await req.json().catch(() => ({}))) as { uids?: number[]; todas?: boolean };
  const uids = (body.uids ?? []).filter((n) => Number.isInteger(n) && n > 0);
  if (!body.todas && !uids.length) return NextResponse.json({ error: "Nada a marcar." }, { status: 400 });
  try {
    await comImap(g.caixa, async (c) => {
      const lock = await c.getMailboxLock(pasta);
      try {
        if (body.todas) {
          const naoLidas = (await c.search({ seen: false }, { uid: true })) || [];
          if (naoLidas.length) await c.messageFlagsAdd(naoLidas.join(","), ["\\Seen"], { uid: true });
        } else {
          await c.messageFlagsAdd(uids.join(","), ["\\Seen"], { uid: true });
        }
      } finally { lock.release(); }
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: erroEmail(e) }, { status: 502 });
  }
}
