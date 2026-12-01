export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET — buracos na numeração das NF-e emitidas (por modelo/série, produção):
// números entre o menor e o maior já guardados que não estão no arquivo —
// XML ainda não importado, nota inutilizada ou emitida por outro sistema.
export async function GET() {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const notas = await db.notaFiscal.findMany({ where: { empresaId, ambiente: "PRODUCAO", numero: { gt: 0 } }, select: { modelo: true, serie: true, numero: true, dataEmissao: true } });
  const inut = await db.inutilizacaoNumeracao.findMany({ where: { empresaId }, select: { modelo: true, serie: true, numeroInicial: true, numeroFinal: true } }).catch(() => []);
  const grupos = new Map<string, { modelo: string; serie: number; nums: Map<number, Date> }>();
  for (const n of notas) {
    const k = `${n.modelo}-${n.serie}`;
    if (!grupos.has(k)) grupos.set(k, { modelo: n.modelo, serie: n.serie, nums: new Map() });
    grupos.get(k)!.nums.set(n.numero, n.dataEmissao);
  }
  const data = Array.from(grupos.values()).map((g) => {
    const ord = Array.from(g.nums.keys()).sort((a, b) => a - b);
    const inutilizado = (x: number) => inut.some((i) => i.modelo === g.modelo && i.serie === g.serie && x >= i.numeroInicial && x <= i.numeroFinal);
    const faixas: { de: number; ate: number; entre: [string, string] }[] = [];
    for (let i = 1; i < ord.length; i++) {
      const a = ord[i - 1], b = ord[i];
      if (b - a <= 1) continue;
      const livres: number[] = [];
      for (let x = a + 1; x < b; x++) if (!inutilizado(x)) livres.push(x);
      if (livres.length) faixas.push({ de: livres[0], ate: livres[livres.length - 1], entre: [g.nums.get(a)!.toISOString(), g.nums.get(b)!.toISOString()] });
    }
    return { modelo: g.modelo, serie: g.serie, menor: ord[0], maior: ord[ord.length - 1], total: ord.length, faltam: faixas.reduce((t, f) => t + (f.ate - f.de + 1), 0), faixas: faixas.slice(0, 200) };
  });
  return NextResponse.json({ data });
}
