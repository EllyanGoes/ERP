export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModuloAny } from "@/lib/permissions";
import { ACESSO_CONSULTA, num } from "@/lib/mobile-consulta";

// GET /api/m/estoque?q=&filtro=todos|baixo&local=<id>
// Posição de estoque enxuta para o app: um registro por produto com o saldo
// próprio (sem mercadoria de terceiros) somado nos locais da empresa ativa.
// `baixo` = abaixo do estoque mínimo do cadastro. Sem `q`, lista só quem tem
// saldo (ou está baixo), até 60 linhas.
export async function GET(req: NextRequest) {
  const auth = await requireModuloAny([...ACESSO_CONSULTA.estoque]);
  if (!auth.ok) return auth.response;

  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") || "").trim();
  const baixo = sp.get("filtro") === "baixo";
  const local = sp.get("local") || "";

  const ci = { contains: q, mode: "insensitive" as const };
  const whereItem: Prisma.ItemWhereInput = {
    ativo: true,
    ...(q ? { OR: [{ codigo: ci }, { descricao: ci }, { gtin: q }] } : {}),
    ...(baixo ? { estoqueMinimo: { gt: 0 } } : {}),
  };

  const [saldos, locais] = await Promise.all([
    prisma.estoqueItem.findMany({
      where: {
        clienteDonoId: null,
        ...(local ? { localEstoqueId: local } : {}),
        item: whereItem,
      },
      select: {
        quantidadeAtual: true,
        item: { select: { id: true, codigo: true, descricao: true, unidadeMedida: true, estoqueMinimo: true, unidade: { select: { sigla: true } } } },
      },
      take: 4000,
    }),
    prisma.localEstoque.findMany({ where: { ativo: true }, select: { id: true, nome: true }, orderBy: { nome: "asc" } }),
  ]);

  const porItem = new Map<string, { id: string; codigo: string; descricao: string; un: string; saldo: number; minimo: number | null; locais: number }>();
  for (const s of saldos) {
    const it = s.item;
    const cur = porItem.get(it.id) ?? {
      id: it.id, codigo: it.codigo, descricao: it.descricao, un: it.unidade?.sigla ?? it.unidadeMedida,
      saldo: 0, minimo: it.estoqueMinimo != null ? num(it.estoqueMinimo) : null, locais: 0,
    };
    const qtd = num(s.quantidadeAtual);
    cur.saldo += qtd;
    if (qtd !== 0) cur.locais += 1;
    porItem.set(it.id, cur);
  }

  let linhas = Array.from(porItem.values()).map((l) => ({ ...l, saldo: Math.round(l.saldo * 1000) / 1000, baixo: l.minimo != null && l.minimo > 0 && l.saldo < l.minimo }));
  if (baixo) linhas = linhas.filter((l) => l.baixo);
  else if (!q) linhas = linhas.filter((l) => l.saldo !== 0);

  // Produtos buscados (ou com mínimo) que nunca tiveram saldo também aparecem (com zero).
  if ((q || baixo) && !local) {
    const semSaldo = await prisma.item.findMany({
      where: { ...whereItem, id: { notIn: Array.from(porItem.keys()) } },
      select: { id: true, codigo: true, descricao: true, unidadeMedida: true, estoqueMinimo: true, unidade: { select: { sigla: true } } },
      take: q ? 20 : 200,
      orderBy: { codigo: "asc" },
    });
    for (const it of semSaldo) {
      const minimo = it.estoqueMinimo != null ? num(it.estoqueMinimo) : null;
      linhas.push({ id: it.id, codigo: it.codigo, descricao: it.descricao, un: it.unidade?.sigla ?? it.unidadeMedida, saldo: 0, minimo, locais: 0, baixo: minimo != null && minimo > 0 });
    }
  }

  linhas.sort((a, b) => (baixo ? (a.saldo / (a.minimo || 1)) - (b.saldo / (b.minimo || 1)) : a.descricao.localeCompare(b.descricao, "pt-BR")));
  const total = linhas.length;
  return NextResponse.json({ data: linhas.slice(0, 60), total, locais });
}
