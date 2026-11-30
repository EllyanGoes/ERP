export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { indicadoresConfiabilidade } from "@/lib/manutencao/confiabilidade";
import { prisma } from "@/lib/prisma";

// GET /api/pcm/indicadores?de=YYYY-MM-DD&ate=YYYY-MM-DD&ativoId=&criticidade=A|B|C&horizonteDias=30
// MTBF, MTTR, Disponibilidade e Confiabilidade R(t) por ativo e no total, com
// tendência dos 12 meses (lib/manutencao/confiabilidade.ts). Padrão: últimos 12 meses.
function lerData(s: string | null): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const sp = req.nextUrl.searchParams;

  const hoje = new Date();
  const ate = lerData(sp.get("ate")) ?? hoje;
  const de = lerData(sp.get("de")) ?? new Date(ate.getFullYear(), ate.getMonth() - 11, 1);
  if (de > ate) return NextResponse.json({ error: "Período inválido: início depois do fim" }, { status: 400 });
  if ((ate.getTime() - de.getTime()) / 86_400_000 > 366 * 3) return NextResponse.json({ error: "Período máximo: 3 anos" }, { status: 400 });

  const crit = sp.get("criticidade");
  const horizonte = Number(sp.get("horizonteDias") ?? 30);
  const data = await indicadoresConfiabilidade({
    de, ate,
    ativoId: sp.get("ativoId") || null,
    incluirFilhos: sp.get("incluirFilhos") === "1",
    criticidade: crit === "A" || crit === "B" || crit === "C" ? crit : null,
    horizonteDias: Number.isFinite(horizonte) && horizonte > 0 ? Math.min(3650, Math.round(horizonte)) : 30,
  });
  // Resultados do ativo (aba do popup): custo e OS concluídas no período, por natureza.
  let custos: { total: number; os: number; porNatureza: { natureza: string; os: number; custo: number }[] } | null = null;
  if (sp.get("ativoId")) {
    const ids = data.porAtivo.map((a) => a.ativoId);
    const fim = new Date(ate.getFullYear(), ate.getMonth(), ate.getDate(), 23, 59, 59, 999);
    const os = ids.length ? await prisma.manutOrdem.findMany({
      where: { ativoId: { in: ids }, status: "CONCLUIDA", concluidaEm: { gte: de, lte: fim } },
      select: { custoMaoObra: true, custoMaterial: true, custoTerceiros: true, tipo: { select: { natureza: true } } },
    }) : [];
    const porNat = new Map<string, { os: number; custo: number }>();
    let total = 0;
    for (const o of os) {
      const c = Number(o.custoMaoObra) + Number(o.custoMaterial) + Number(o.custoTerceiros);
      total += c;
      const k = o.tipo.natureza; const acc = porNat.get(k) ?? { os: 0, custo: 0 };
      acc.os++; acc.custo += c; porNat.set(k, acc);
    }
    custos = { total: Math.round(total * 100) / 100, os: os.length, porNatureza: Array.from(porNat.entries()).map(([natureza, v]) => ({ natureza, os: v.os, custo: Math.round(v.custo * 100) / 100 })).sort((a, b) => b.custo - a.custo) };
  }
  return NextResponse.json({ data: { ...data, custos } });
}
