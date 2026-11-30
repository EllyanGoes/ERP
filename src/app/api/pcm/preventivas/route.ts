export const dynamic = "force-dynamic";
export const maxDuration = 60;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { criarHorizonte, ErroHorizonte, simularHorizonte } from "@/lib/manutencao/preventivas-horizonte";

/** Horizonte "gerar o que vence até": fim do dia escolhido (vazio = hoje). */
function horizonte(iso: unknown): Date {
  if (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return new Date(`${iso}T23:59:59`);
  const d = new Date(); d.setHours(23, 59, 59, 0); return d;
}
const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : undefined);

// GET /api/pcm/preventivas?ate=YYYY-MM-DD&planos=id,id — SIMULAÇÃO por horizonte:
// todas as ocorrências até a data (uma OS por ocorrência), as já criadas (com o
// número da OS) e o próximo número da sequência p/ os códigos.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const sp = req.nextUrl.searchParams;
  const planos = sp.get("planos");
  const data = await simularHorizonte({
    empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID,
    ate: horizonte(sp.get("ate")), planoIds: planos ? planos.split(",").filter(Boolean) : undefined,
  });
  return NextResponse.json({ data });
}

// POST /api/pcm/preventivas { ate, planoIds?, itens: [{ chave, numero, responsavelId? }] } — cria
// as OS escolhidas com os códigos da simulação (reserva atômica da numeração).
export async function POST(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const itens = (Array.isArray(b.itens) ? b.itens : [])
    .filter((i: { chave?: unknown; numero?: unknown }) => typeof i?.chave === "string" && typeof i?.numero === "string")
    .map((i: { chave: string; numero: string; responsavelId?: unknown }) => ({ chave: i.chave, numero: i.numero, responsavelId: typeof i.responsavelId === "string" && i.responsavelId ? i.responsavelId : null }));
  try {
    const data = await criarHorizonte({
      empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, usuario: auth.session.nome,
      ate: horizonte(b.ate), planoIds: lista(b.planoIds), itens,
    });
    return NextResponse.json({ data });
  } catch (e) {
    if (e instanceof ErroHorizonte) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
