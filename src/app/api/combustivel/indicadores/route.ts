export const dynamic = "force-dynamic";
// Indicadores de combustível no período: consumo por veículo/máquina
// (rendimento pela leitura de hodômetro/horímetro), custo por centro × mês e
// preço por litro por posto × mês.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function GET(req: NextRequest) {
  const auth = await requireModuloAny(["almoxarifado", "compras", "financeiro"]);
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  const de = sp.get("de"), ate = sp.get("ate");
  // Uma linha por veículo abastecido (item), com os dados do lançamento.
  const itens = await prismaSemEscopo.abastecimentoItem.findMany({
    where: {
      abastecimento: {
        empresaId,
        ...(de || ate ? { data: { ...(de ? { gte: new Date(`${de}T00:00:00.000Z`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59.999Z`) } : {}) } } : {}),
      },
    },
    orderBy: [{ abastecimento: { data: "asc" } }, { ordem: "asc" }],
    select: {
      veiculo: true, litros: true, valor: true, leitura: true,
      ativo: { select: { id: true, tag: true, nome: true } },
      centroCusto: { select: { id: true, codigo: true, nome: true } },
      abastecimento: { select: { data: true, origem: true, fornecedor: { select: { id: true, razaoSocial: true, nomeFantasia: true } } } },
    },
  });
  const rows = itens.map((i) => ({ ...i, data: i.abastecimento.data, origem: i.abastecimento.origem, fornecedor: i.abastecimento.fornecedor }));
  const lancamentos = await prismaSemEscopo.abastecimento.count({
    where: {
      empresaId,
      ...(de || ate ? { data: { ...(de ? { gte: new Date(`${de}T00:00:00.000Z`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59.999Z`) } : {}) } } : {}),
    },
  });

  const mes = (d: Date) => d.toISOString().slice(0, 7);
  const meses = Array.from(new Set(rows.map((r) => mes(r.data)))).sort();

  // ── Consumo por veículo/máquina ──
  type V = { chave: string; nome: string; ativo: boolean; n: number; litros: number; valor: number; leituras: { l: number; litros: number }[]; semLitros: number };
  const porV = new Map<string, V>();
  for (const r of rows) {
    const chave = r.ativo?.id ?? `t:${(r.veiculo ?? "—").trim().toUpperCase()}`;
    const v = porV.get(chave) ?? { chave, nome: r.ativo ? `${r.ativo.tag} · ${r.ativo.nome}` : (r.veiculo ?? "—"), ativo: !!r.ativo, n: 0, litros: 0, valor: 0, leituras: [], semLitros: 0 };
    v.n++; v.valor += Number(r.valor);
    const lt = r.litros == null ? 0 : Number(r.litros);
    if (lt > 0) v.litros += lt; else v.semLitros++;
    if (r.leitura != null && lt > 0) v.leituras.push({ l: Number(r.leitura), litros: lt });
    porV.set(chave, v);
  }
  const veiculos = Array.from(porV.values()).map((v) => {
    // Rendimento: (última leitura − primeira) ÷ litros abastecidos depois do 1º.
    let rendimento: number | null = null;
    if (v.leituras.length >= 2) {
      const ls = v.leituras.sort((a, b) => a.l - b.l);
      const delta = ls[ls.length - 1].l - ls[0].l;
      const litros = ls.slice(1).reduce((s, x) => s + x.litros, 0);
      if (delta > 0 && litros > 0) rendimento = Math.round((delta / litros) * 100) / 100;
    }
    return { nome: v.nome, ativo: v.ativo, abastecimentos: v.n, litros: Math.round(v.litros * 10) / 10, valor: r2(v.valor),
      precoLitro: v.litros > 0 ? Math.round((v.valor / v.litros) * 1000) / 1000 : null, rendimento, semLitros: v.semLitros };
  }).sort((a, b) => b.valor - a.valor);

  // ── Custo por centro × mês ──
  const porC = new Map<string, { nome: string; meses: Record<string, number>; total: number }>();
  for (const r of rows) {
    const k = r.centroCusto?.id ?? "-";
    const c = porC.get(k) ?? { nome: r.centroCusto ? `${r.centroCusto.codigo} ${r.centroCusto.nome}` : "Sem centro", meses: {}, total: 0 };
    c.meses[mes(r.data)] = r2((c.meses[mes(r.data)] ?? 0) + Number(r.valor)); c.total = r2(c.total + Number(r.valor));
    porC.set(k, c);
  }

  // ── Preço por litro por posto × mês (só abastecimentos com litros) ──
  const porP = new Map<string, { nome: string; meses: Record<string, { litros: number; valor: number }>; litros: number; valor: number }>();
  for (const r of rows) {
    if (r.origem !== "POSTO" || r.litros == null || Number(r.litros) <= 0) continue;
    const k = r.fornecedor?.id ?? "-";
    const p = porP.get(k) ?? { nome: r.fornecedor?.nomeFantasia || r.fornecedor?.razaoSocial || "—", meses: {}, litros: 0, valor: 0 };
    const m = p.meses[mes(r.data)] ?? { litros: 0, valor: 0 };
    m.litros += Number(r.litros); m.valor += Number(r.valor); p.meses[mes(r.data)] = m;
    p.litros += Number(r.litros); p.valor += Number(r.valor);
    porP.set(k, p);
  }
  const postos = Array.from(porP.values()).map((p) => ({
    nome: p.nome, litros: Math.round(p.litros), valor: r2(p.valor), precoMedio: p.litros > 0 ? Math.round((p.valor / p.litros) * 1000) / 1000 : null,
    meses: Object.fromEntries(Object.entries(p.meses).map(([k, m]) => [k, m.litros > 0 ? Math.round((m.valor / m.litros) * 1000) / 1000 : null])),
  })).sort((a, b) => b.valor - a.valor);

  const total = r2(rows.reduce((s, r) => s + Number(r.valor), 0));
  const litros = Math.round(rows.reduce((s, r) => s + (r.litros == null ? 0 : Number(r.litros)), 0));
  return NextResponse.json({
    meses, total, litros, abastecimentos: lancamentos, veiculosAbastecidos: rows.length,
    veiculos, centros: Array.from(porC.values()).sort((a, b) => b.total - a.total), postos,
  });
}
