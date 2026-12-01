export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { manifestarNota } from "@/lib/fiscal/entrada";
import { FiscalConfigError, type TipoManifestacao } from "@/lib/fiscal/provider";

const EVENTOS: TipoManifestacao[] = ["CIENCIA", "CONFIRMACAO", "DESCONHECIMENTO", "NAO_REALIZADA"];

// POST { evento: CIENCIA|CONFIRMACAO|DESCONHECIMENTO|NAO_REALIZADA, justificativa? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const nota = await db.documentoFiscalRecebido.findFirst({ where: { id, empresaId }, select: { chave: true } });
  if (!nota) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  if (!EVENTOS.includes(b.evento)) return NextResponse.json({ error: "Evento inválido." }, { status: 400 });
  try {
    const ev = await manifestarNota(empresaId, nota.chave, b.evento, b.justificativa);
    return NextResponse.json({ data: ev });
  } catch (e) {
    if (e instanceof FiscalConfigError) return NextResponse.json({ error: e.message }, { status: 422 });
    return NextResponse.json({ error: e instanceof Error ? e.message : "Falha na manifestação." }, { status: 502 });
  }
}
