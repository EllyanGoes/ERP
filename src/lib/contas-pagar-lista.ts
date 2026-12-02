import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Linhas do Contas a Pagar no formato que a ContasPagarTable (tabela + detalhe
// do título) espera. Fonte única: a página /contas-pagar e o detalhe avulso do
// título (popup na ficha do fornecedor, rota /api/contas-pagar/[id]/detalhe).

const ITENS_ORIGEM = {
  select: { tes: { select: { codigo: true, nome: true, naturezaSugerida: { select: { id: true, codigo: true } } } }, centroCusto: { select: { codigo: true, nome: true } } },
} as const;

const INCLUDE_TELA = {
  fornecedor: { select: { id: true, razaoSocial: true } },
  contaBancaria: { select: { id: true, nome: true } },
  // Linhas do PAGAMENTO (popup de detalhes e edição das contas de origem).
  lancamentos: { select: { id: true, valor: true, dataLancamento: true, descricao: true, contaBancaria: { select: { id: true, nome: true } } } },
  // Split de naturezas COM código/nome (coluna e filtro de natureza na tabela)
  // + natureza única do título (legado sem split).
  naturezas: { select: { naturezaFinanceiraId: true, detalhamento: true, valor: true, naturezaFinanceira: { select: { codigo: true, nome: true } } } },
  naturezaFinanceira: { select: { id: true, codigo: true, nome: true } },
  formaPagamentoPrevista: { select: { id: true, nome: true, tipo: true } },
  centroCusto: { select: { codigo: true, nome: true } },
  // Processo externo ligado (custas/honorários/multas) — origem "PRC-0001" sem compra.
  processo: { select: { id: true, codigo: true, titulo: true } },
  // DE de origem (pedido OU avulsa): número clicável + TES/centro dos itens
  // do documento — a fonte real da classificação (o pedido raramente tem).
  // naturezaSugerida do TES alimenta o alerta "Sem centro de custo" (grupo 2).
  conferencia: { select: { id: true, numero: true, dtEmissao: true, numeroCompra: true, numeroNF: true, empresaId: true, itens: ITENS_ORIGEM } },
  pedidoCompra: { select: { id: true, numero: true, numeroCompra: true, empresaId: true,
    conferencia: { select: { id: true, numero: true, dtEmissao: true, numeroCompra: true, numeroNF: true, empresaId: true, itens: ITENS_ORIGEM } },
    itens: ITENS_ORIGEM } },
} satisfies Prisma.ContaPagarInclude;

export async function listarContasPagarTela(where: Prisma.ContaPagarWhereInput) {
  const contasRaw = await prisma.contaPagar.findMany({ where, include: INCLUDE_TELA, orderBy: { dataVencimento: "asc" } });

  // Conta razão do fornecedor: a analítica de passivo dele (2.1.1.x) — vira o
  // link "nome do fornecedor → razão" na tabela e no detalhe.
  const fornIds = Array.from(new Set(contasRaw.map((c) => c.fornecedor?.id).filter((x): x is string => !!x)));
  const contasForn = fornIds.length
    ? await prisma.contaContabil.findMany({
        where: { fornecedorId: { in: fornIds }, codigo: { startsWith: "2." } },
        select: { id: true, fornecedorId: true },
      })
    : [];
  const contaPorFornecedor = new Map(contasForn.map((cc) => [cc.fornecedorId as string, cc.id]));

  // Conta de contrapartida: onde o título saiu (lançamentos) ou, sem baixa, a
  // conta designada do título.
  return contasRaw.map((c) => {
    const lancContas = c.lancamentos.map((l) => l.contaBancaria).filter((x): x is { id: string; nome: string } => !!x);
    const base = lancContas.length > 0 ? lancContas : (c.contaBancaria ? [c.contaBancaria] : []);
    const distinta = Array.from(new Map(base.map((x) => [x.id, x])).values());
    return {
      ...c,
      contasContrapartida: distinta,
      // Normaliza o DE: vínculo direto (avulsa e novos) ou o DE do pedido (legado).
      conferencia: c.conferencia ?? c.pedidoCompra?.conferencia ?? null,
      fornecedorContaId: c.fornecedor ? (contaPorFornecedor.get(c.fornecedor.id) ?? null) : null,
    };
  });
}
