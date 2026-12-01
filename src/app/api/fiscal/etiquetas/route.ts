export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET — etiquetas já usadas na empresa (sugestões). POST — aplica/remove em lote.
export async function GET() {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const rows = await db.$queryRaw<{ e: string }[]>`
    SELECT DISTINCT unnest("etiquetas") AS e FROM "DocumentoFiscalRecebido" WHERE "empresaId" = ${empresaId}
    UNION SELECT DISTINCT unnest("etiquetas") FROM "NotaFiscal" WHERE "empresaId" = ${empresaId}
    ORDER BY 1`;
  return NextResponse.json({ data: rows.map((r) => r.e) });
}

// POST { tipo: "emitida"|"recebida"|"cte", ids: string[], adicionar?: string[], remover?: string[] }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const b = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(b.ids) ? b.ids.slice(0, 5000) : [];
  const limpa = (l: unknown) => (Array.isArray(l) ? l : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
  const add = limpa(b.adicionar), rem = new Set(limpa(b.remover));
  if (!ids.length || (!add.length && !rem.size)) return NextResponse.json({ error: "Nada para alterar." }, { status: 400 });
  const ajusta = (atual: string[]) => Array.from(new Set([...atual.filter((e) => !rem.has(e)), ...add])).sort();
  if (b.tipo === "emitida") {
    const rows = await db.notaFiscal.findMany({ where: { id: { in: ids }, empresaId }, select: { id: true, etiquetas: true } });
    await db.$transaction(rows.map((r) => db.notaFiscal.update({ where: { id: r.id }, data: { etiquetas: ajusta(r.etiquetas) } })));
    return NextResponse.json({ ok: true, alterados: rows.length });
  }
  const rows = await db.documentoFiscalRecebido.findMany({ where: { id: { in: ids }, empresaId }, select: { id: true, etiquetas: true } });
  await db.$transaction(rows.map((r) => db.documentoFiscalRecebido.update({ where: { id: r.id }, data: { etiquetas: ajusta(r.etiquetas) } })));
  return NextResponse.json({ ok: true, alterados: rows.length });
}
