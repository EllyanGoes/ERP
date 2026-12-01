// Regera a GRADE de contas a pagar de um Documento de Entrada CONCLUÍDO:
// apaga os títulos ABERTOS sem pagamento (rateio, lançamentos contábeis e o
// título) e recria as parcelas pela condição de pagamento. Parcelas pagas ou
// parciais são história financeira — ficam intocadas.
//  • sem `valorAlvo`: a nova grade parcela a MESMA soma (só muda a condição);
//  • com `valorAlvo` (correção pela NF/XML): a grade passa a somar
//    valorAlvo − Σ(títulos que ficam), ou seja, o total dos títulos do DE vira o
//    valor da entrada (o que a entrada credita ao fornecedor).
// Usado pela tela do DE (condição mudou) e pela correção via XML.
import { prismaSemEscopo as prisma } from "@/lib/prisma";
import { calcularParcelas } from "@/lib/parcelas";
import { criarRateioInicialCp, distribuicaoNaturezas } from "@/lib/contas-pagar";
import { apagarLancamentosContabeis, recontabilizarTituloPagar } from "@/lib/contabilidade";
import { recomputarStatusFinanceiroCompra } from "@/lib/pedido-totais";
import { generateSimpleDocNumber } from "@/lib/utils";

const num = (d: unknown) => parseFloat(String(d ?? 0)) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;

export class ErroGrade extends Error { constructor(msg: string, public status = 422) { super(msg); } }

export async function regerarGradeDocumento(conferenciaId: string, opts: {
  /** undefined = mantém; null = sem condição (à vista na emissão). */
  condicaoPagamentoId?: string | null;
  valorAlvo?: number;
  formaPagamentoPrevistaId?: string | null;
  notaFiscal?: string | null;
} = {}) {
  const conferencia = await prisma.conferenciaCompra.findUnique({
    where: { id: conferenciaId },
    select: { id: true, empresaId: true, status: true, dtEmissao: true, condicaoPagamentoId: true },
  });
  if (!conferencia) throw new ErroGrade("Documento não encontrado", 404);
  if (conferencia.status !== "CONCLUIDA" && conferencia.status !== "DIVERGENCIA") {
    throw new ErroGrade("Só documentos concluídos têm grade de títulos para regerar.");
  }
  const condicaoId = opts.condicaoPagamentoId !== undefined ? (opts.condicaoPagamentoId || null) : conferencia.condicaoPagamentoId;
  const condicao = condicaoId ? await prisma.condicaoPagamento.findUnique({ where: { id: condicaoId } }) : null;

  // PA (nasce no pedido) não tem conferenciaId e fica naturalmente de fora.
  const titulos = await prisma.contaPagar.findMany({ where: { conferenciaId: conferencia.id }, orderBy: { parcelaNumero: "asc" } });
  const abertos = titulos.filter((t) => t.status === "ABERTA" && num(t.valorPago) <= 0.005);
  const ficam = titulos.filter((t) => !abertos.includes(t) && t.status !== "CANCELADA");
  const modelo = abertos[0] ?? titulos[0];
  if (!modelo) throw new ErroGrade("O documento não tem títulos — conclua a entrada para gerar o contas a pagar.");

  const soma = opts.valorAlvo != null
    ? r2(opts.valorAlvo - ficam.reduce((s, t) => s + num(t.valorOriginal), 0))
    : r2(abertos.reduce((s, t) => s + num(t.valorOriginal), 0));
  if (opts.valorAlvo == null && abertos.length === 0) throw new ErroGrade("Nenhuma parcela em aberto (sem pagamento) para regerar.");
  if (soma < -0.005) throw new ErroGrade(`Os títulos já pagos somam mais que o valor da entrada (excesso de ${(-soma).toFixed(2)}) — ajuste manualmente.`);

  const hojeUTC = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  const parcelas = soma > 0.005 ? calcularParcelas(condicao, soma, conferencia.dtEmissao ?? hojeUTC) : [];
  if (soma > 0.005 && parcelas.length === 0) throw new ErroGrade("A condição não gerou parcelas para o valor em aberto.");

  // Classificação da grade antiga (rateio agregado) — a nova nasce igual.
  const rateios = await prisma.contaPagarNatureza.findMany({
    where: { contaPagarId: { in: (abertos.length ? abertos : [modelo]).map((t) => t.id) } },
    select: { naturezaFinanceiraId: true, valor: true },
  });
  const dist = distribuicaoNaturezas(rateios.map((r) => ({ naturezaFinanceiraId: r.naturezaFinanceiraId, valor: num(r.valor) })), modelo.naturezaFinanceiraId);
  const baseDesc = (modelo.descricao ?? "").replace(/ \(\d+\/\d+\)$/, "");

  const criados = await prisma.$transaction(async (tx) => {
    if (opts.condicaoPagamentoId !== undefined && condicaoId !== conferencia.condicaoPagamentoId) {
      await tx.conferenciaCompra.update({ where: { id: conferencia.id }, data: { condicaoPagamentoId: condicaoId } });
    }
    for (const t of abertos) {
      await tx.contaPagarNatureza.deleteMany({ where: { contaPagarId: t.id } });
      await apagarLancamentosContabeis({ origemTipo: { in: ["COMPRA", "PAGAMENTO"] }, origemId: t.id }, tx);
      await tx.contaPagar.delete({ where: { id: t.id } });
    }
    const ids: string[] = [];
    for (const p of parcelas) {
      const seq = await tx.sequencia.upsert({
        where: { empresaId_prefixo: { empresaId: conferencia.empresaId, prefixo: "CP" } },
        create: { empresaId: conferencia.empresaId, prefixo: "CP", ultimo: 1 },
        update: { ultimo: { increment: 1 } },
      });
      const cp = await tx.contaPagar.create({
        data: {
          empresaId: conferencia.empresaId,
          numero: generateSimpleDocNumber("CP", seq.ultimo),
          conferenciaId: conferencia.id,
          pedidoCompraId: modelo.pedidoCompraId,
          fornecedorId: modelo.fornecedorId,
          naturezaFinanceiraId: modelo.naturezaFinanceiraId,
          centroCustoId: modelo.centroCustoId,
          formaPagamentoPrevistaId: opts.formaPagamentoPrevistaId !== undefined ? opts.formaPagamentoPrevistaId : modelo.formaPagamentoPrevistaId,
          dataCompetencia: modelo.dataCompetencia,
          semProvisao: modelo.semProvisao,
          notaFiscal: opts.notaFiscal !== undefined ? opts.notaFiscal : modelo.notaFiscal,
          descricao: p.parcelaTotal ? `${baseDesc} (${p.parcelaNumero}/${p.parcelaTotal})` : baseDesc,
          valorOriginal: p.valor,
          dataVencimento: p.dataVencimento,
          status: "ABERTA",
          ...(p.grupoParcelamentoId ? { grupoParcelamentoId: p.grupoParcelamentoId, parcelaNumero: p.parcelaNumero, parcelaTotal: p.parcelaTotal } : {}),
        },
      });
      await criarRateioInicialCp(tx, cp.id, dist, Number(p.valor));
      ids.push(cp.id);
    }
    if (modelo.pedidoCompraId) await recomputarStatusFinanceiroCompra(tx, modelo.pedidoCompraId);
    return ids;
  });
  // Pós-commit: contabiliza os títulos novos (mesmo padrão da conclusão).
  for (const id of criados) await recontabilizarTituloPagar(id).catch(() => null);
  return { removidos: abertos.length, criados: criados.length, soma };
}
