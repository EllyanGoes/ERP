export const dynamic = "force-dynamic";
// Consulta de estoque no PDV: saldo próprio por local e preço do balcão. Só
// leitura: entrada, ajuste e inventário são do ERP.
import { NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { vendidoAEntregar } from "@/lib/pdv/estoque-app";
import { empresaDaSessao, precosDoBalcao } from "@/lib/pdv/servidor";

export async function GET() {
  const auth = await requireModuloOuPermissao(null, "pdv.estoque.ver");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const config = await db.pdvConfig.findUnique({ where: { empresaId }, select: { tabelaPrecoId: true } });
  const [itens, locais, saldos, precos, vendido] = await Promise.all([
    db.item.findMany({
      where: { ativo: true, vendavel: true }, orderBy: { descricao: "asc" },
      select: { id: true, codigo: true, descricao: true, precoVenda: true, unidadeMedida: true, estoqueMinimo: true, unidade: { select: { sigla: true } } },
    }),
    db.localEstoque.findMany({ where: { empresaId, ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    db.estoqueItem.groupBy({ by: ["itemId", "localEstoqueId"], where: { empresaId, clienteDonoId: null, localEstoque: { ativo: true } }, _sum: { quantidadeAtual: true } }),
    precosDoBalcao(config?.tabelaPrecoId ?? null),
    vendidoAEntregar(empresaId),
  ]);
  const porItem = new Map<string, Record<string, number>>();
  for (const s of saldos) {
    if (!s.localEstoqueId) continue;
    const m = porItem.get(s.itemId) ?? {};
    m[s.localEstoqueId] = n(s._sum.quantidadeAtual);
    porItem.set(s.itemId, m);
  }
  // Só os locais que guardam algum produto de venda: os outros seriam colunas vazias.
  const vendaveis = new Set(itens.map((i) => i.id));
  const usados = new Set(saldos.filter((s) => vendaveis.has(s.itemId) && n(s._sum.quantidadeAtual) !== 0).map((s) => s.localEstoqueId));
  return NextResponse.json({
    data: {
      locais: locais.filter((l) => usados.has(l.id)),
      produtos: itens.map((i) => {
        const locaisDoItem = porItem.get(i.id);
        return {
          id: i.id, codigo: i.codigo, descricao: i.descricao, un: i.unidade?.sigla || i.unidadeMedida,
          preco: precos.get(i.id)?.preco ?? n(i.precoVenda), minimo: i.estoqueMinimo == null ? null : n(i.estoqueMinimo),
          total: locaisDoItem ? Math.round(Object.values(locaisDoItem).reduce((s, v) => s + v, 0) * 1000) / 1000 : null,
          locais: locaisDoItem ?? {}, vendido: vendido.get(i.id) ?? 0,
        };
      }),
      atualizadoEm: new Date().toISOString(),
    },
  });
}
