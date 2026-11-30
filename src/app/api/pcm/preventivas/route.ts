export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { gerarPreventivas } from "@/lib/manutencao/preventivas";

/** Horizonte "gerar o que vence até": fim do dia escolhido (vazio/passado = agora). */
function horizonte(iso: unknown): Date | undefined {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const d = new Date(`${iso}T23:59:59`);
  return d.getTime() > Date.now() ? d : undefined;
}
const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : undefined);

// GET /api/pcm/preventivas?ate=YYYY-MM-DD&planos=id,id — SIMULAÇÃO: o que seria
// gerado (data programada, prazo) e o que fica de fora, com motivo.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const sp = req.nextUrl.searchParams;
  const planos = sp.get("planos");
  const r = await gerarPreventivas({
    empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, previa: true,
    ate: horizonte(sp.get("ate")), planoIds: planos ? planos.split(",").filter(Boolean) : undefined,
  });
  return NextResponse.json({ data: r.previa ?? [] });
}

// POST /api/pcm/preventivas { planoAtivoIds: string[], ate?: YYYY-MM-DD } — gera
// só as escolhidas na simulação, no MESMO horizonte (o cron diário gera todas).
export async function POST(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const somente = lista(b.planoAtivoIds) ?? [];
  if (!somente.length) return NextResponse.json({ error: "Escolha ao menos uma preventiva." }, { status: 400 });
  const r = await gerarPreventivas({ empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, usuario: auth.session.nome, somente, ate: horizonte(b.ate) });
  return NextResponse.json({ data: r });
}
