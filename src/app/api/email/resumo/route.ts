export const dynamic = "force-dynamic";
export const maxDuration = 30;
import { NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireSession } from "@/lib/auth";
import { comImap } from "@/lib/email/caixa";

// Resumo p/ o envelope do topo: não lidas da Caixa de entrada de cada caixa do
// usuário + as últimas não lidas (todas as caixas juntas).
export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const caixas = await prismaSemEscopo.caixaEmail.findMany({
    where: { ativo: true, usuariosIds: { has: auth.session.sub } },
    orderBy: { nome: "asc" },
  });
  const res = await Promise.all(caixas.map(async (cx) => {
    const base = { id: cx.id, nome: cx.nome, email: cx.email };
    if (!cx.senha) return { ...base, naoLidas: 0, erro: "sem senha", recentes: [] as any[] };
    try {
      return await comImap(cx, async (c) => {
        const lock = await c.getMailboxLock("INBOX", { readOnly: true });
        try {
          const uids = ((await c.search({ seen: false }, { uid: true })) || []).sort((a, b) => b - a);
          const recentes: any[] = [];
          const ult = uids.slice(0, 6);
          if (ult.length) {
            for await (const m of c.fetch(ult.join(","), { uid: true, envelope: true, internalDate: true }, { uid: true })) {
              const d = m.internalDate ?? m.envelope?.date;
              recentes.push({
                caixaId: cx.id, uid: m.uid,
                assunto: m.envelope?.subject || "(sem assunto)",
                de: m.envelope?.from?.[0]?.name || m.envelope?.from?.[0]?.address || "",
                data: d ? new Date(d as Date).toISOString() : null,
              });
            }
          }
          return { ...base, naoLidas: uids.length, recentes };
        } finally { lock.release(); }
      });
    } catch {
      return { ...base, naoLidas: 0, erro: "falha ao conectar", recentes: [] as any[] };
    }
  }));
  const recentes = res.flatMap((r) => r.recentes).sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "")).slice(0, 8);
  return NextResponse.json({
    caixas: res.map(({ recentes: _r, ...c }) => c),
    naoLidas: res.reduce((s, r) => s + r.naoLidas, 0),
    recentes,
  });
}
