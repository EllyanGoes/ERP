export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { notifyMovimentacao } from "@/lib/notify-estoque";
import { aplicarCmpmEmpresa } from "@/lib/custo-empresa";
import { gerarContasPagarDoDocumento, classificacaoSugeridaDaEntrada, criarRateioInicialCp, distribuicaoNaturezas } from "@/lib/contas-pagar";
import { calcularParcelas, type Parcela } from "@/lib/parcelas";
import { baixarTitulo } from "@/lib/baixa-titulo";
import { generateSimpleDocNumber } from "@/lib/utils";
import { contabilizarPedidoCompra, contabilizarEntradaEstoque, recontabilizarTituloPagar } from "@/lib/contabilidade";
import { recomputarStatusFinanceiroCompra } from "@/lib/pedido-totais";
import { assertItensPermitidosNosLocais, CategoriaLocalInvalidaError, respostaCategoriaInvalida } from "@/lib/estoque-categoria";
import { encargosConferencia } from "@/lib/pedido-compra-de";
import { detalheItens } from "@/lib/detalhe-itens";
import { comprovanteFaltando } from "@/lib/comprovante-entrada";

const num = (d: unknown) => parseFloat(String(d ?? 0));
const r2 = (n: number) => Math.round(n * 100) / 100;

// Grade de parcelas divergente do valor a parcelar → 422 (a UI pede ajuste).
class GradeDivergenteError extends Error {
  constructor(public soma: number, public esperado: number) {
    super(`A grade de duplicatas soma R$ ${soma.toFixed(2)}, mas o valor a parcelar é R$ ${esperado.toFixed(2)}. Ajuste a grade na aba Duplicatas.`);
  }
}

// Grade EDITADA manualmente (ConferenciaCompra.parcelasCustom): substitui
// calcularParcelas na conclusão. null = sem grade custom (usa a condição).
function parcelasDaGrade(parcelasCustom: unknown, restante: number): Parcela[] | null {
  if (!Array.isArray(parcelasCustom) || parcelasCustom.length === 0) return null;
  const rows = parcelasCustom as { valor?: unknown; dataVencimento?: unknown }[];
  const valores = rows.map((p) => r2(num(p.valor)));
  const soma = r2(valores.reduce((s, v) => s + v, 0));
  if (Math.abs(soma - r2(restante)) > 0.01) throw new GradeDivergenteError(soma, r2(restante));
  const n = rows.length;
  const grupoId = n > 1 ? crypto.randomUUID() : null;
  return rows.map((p, i) => ({
    valor: valores[i],
    dataVencimento: p.dataVencimento ? new Date(`${String(p.dataVencimento).slice(0, 10)}T00:00:00.000Z`) : null,
    parcelaNumero: n > 1 ? i + 1 : null,
    parcelaTotal: n > 1 ? n : null,
    grupoParcelamentoId: grupoId,
  }));
}

// Info para a BAIXA pós-commit do título da entrada já paga (sinal da fatura).
type EntradaPagaInfo = { cpId: string; valor: number; dataPagamento: Date; formaNome: string | null; contaBancariaId: string | null };

export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const responsavel = body.responsavel || null;

  // Comprovante obrigatório: sem o XML da NF-e (chave de 44 dígitos), a entrada
  // só conclui com foto/scan do documento (cupom, NF em papel, orçamento, recibo)
  // anexado aqui ou na NF da compra. Sem ele não há como conferir valor e
  // quantidade depois (conciliação Kazam × Dexion, dez/2026).
  const faltaComprovante = await comprovanteFaltando(params.id);
  if (faltaComprovante) return NextResponse.json({ error: faltaComprovante, code: "COMPROVANTE_OBRIGATORIO" }, { status: 422 });

  // Corpo da conclusão — roda inteiro DENTRO de uma única transação.
  const executar = async (tx: Prisma.TransactionClient) => {
    // ── Claim atômico contra reconclusão dupla (1º statement da transação) ────
    // Só a requisição que virar o status para CONCLUIDA processa; a concorrente
    // vê count 0 e aborta. O status final real (CONCLUIDA/DIVERGENCIA) é gravado
    // no fim da transação.
    const claim = await tx.conferenciaCompra.updateMany({
      where: { id: params.id, status: { in: ["PENDENTE", "EM_CONFERENCIA", "DIVERGENCIA"] } },
      data: { status: "CONCLUIDA" },
    });
    if (claim.count === 0) throw new Error("Conferência já concluída");
    // DIVERGENCIA também é estado PÓS-conclusão (concluída com quantidade
    // diferente do pedido): reconcluir lançava o estoque DE NOVO (DE-0830 entrou
    // 4×). Se a entrada já tem movimentação, não reprocessa — ajuste é pela
    // edição do documento ou excluir e lançar de novo.
    const jaMovimentou = await tx.movimentacaoEstoque.count({
      where: { tipo: "ENTRADA", conferenciaItem: { conferenciaId: params.id } },
    });
    if (jaMovimentou > 0) throw new Error("Conferência já concluída");

    const conferencia = await tx.conferenciaCompra.findUnique({
      where: { id: params.id },
      include: {
        pedido: { select: { id: true, numero: true, fornecedorId: true, valorTotal: true, condicaoPagamentoId: true, condicoesPagamento: true, intragrupo: true } },
        itens: {
          include: { item: true },
        },
        formaPagoAntecipado: { select: { nome: true } },
      },
    });
    if (!conferencia) throw new Error("Conferência não encontrada");

    // Classificação dos títulos: natureza agora é POR LINHA (item > TES da
    // linha); linhas sem natureza caem no fallback (cabeçalho do DE > TES-único).
    // A distribuição multi-natureza vira o rateio inicial de cada CP; a natureza
    // PRINCIPAL (maior fatia) vai no nível do título.
    const sugestao = await classificacaoSugeridaDaEntrada(tx, conferencia.id);
    const naturezaFallback = conferencia.naturezaFinanceiraId ?? sugestao.naturezaTesId;
    const distBase = distribuicaoNaturezas(sugestao.porNatureza, naturezaFallback);
    const naturezaTitulo = distBase[0]?.naturezaFinanceiraId ?? naturezaFallback;
    const distNaturezas = distBase.length > 0
      ? distBase
      : naturezaTitulo ? [{ naturezaFinanceiraId: naturezaTitulo, frac: 1 }] : [];

    // ── Título da ENTRADA JÁ PAGA (sinal da fatura) ───────────────────────────
    // Nasce ABERTA dentro da transação e é BAIXADO pós-commit (padrão do
    // sistema: financeiro na transação; baixa/contábil depois). O valor pago
    // abate do que vai para as parcelas da condição.
    let entradaPagaInfo: EntradaPagaInfo | null = null;
    const criarCpEntradaPaga = async (
      tx2: Prisma.TransactionClient,
      opts: { valorEntrada: number; baseDesc: string; dataCompetencia: Date; pedidoCompraId?: string | null },
    ): Promise<number> => {
      const pago = r2(Math.min(num(conferencia.valorPagoAntecipado), opts.valorEntrada));
      if (!(pago > 0)) return 0;
      const seqCp = await tx2.sequencia.upsert({
        where: { empresaId_prefixo: { empresaId: conferencia.empresaId, prefixo: "CP" } },
        create: { empresaId: conferencia.empresaId, prefixo: "CP", ultimo: 1 },
        update: { ultimo: { increment: 1 } },
      });
      const venc = conferencia.dataPagoAntecipado ?? opts.dataCompetencia;
      const cp = await tx2.contaPagar.create({
        data: {
          empresaId: conferencia.empresaId,
          numero: generateSimpleDocNumber("CP", seqCp.ultimo),
          conferenciaId: conferencia.id,
          ...(opts.pedidoCompraId ? { pedidoCompraId: opts.pedidoCompraId } : {}),
          fornecedorId: conferencia.pedido?.fornecedorId ?? conferencia.fornecedorId,
          naturezaFinanceiraId: naturezaTitulo ?? null,
          centroCustoId: sugestao.centroCustoId ?? null,
          formaPagamentoPrevistaId: conferencia.formaPagoAntecipadoId ?? conferencia.formaPagamentoId ?? null,
          descricao: `${opts.baseDesc} (entrada paga)`,
          valorOriginal: pago,
          dataVencimento: venc,
          dataCompetencia: opts.dataCompetencia,
          status: "ABERTA",
          semProvisao: true,
          notaFiscal: conferencia.numeroNF ?? null,
        },
      });
      await criarRateioInicialCp(tx2, cp.id, distNaturezas, pago);
      entradaPagaInfo = {
        cpId: cp.id,
        valor: pago,
        dataPagamento: venc,
        formaNome: conferencia.formaPagoAntecipado?.nome ?? null,
        contaBancariaId: conferencia.contaPagoAntecipadoId ?? null,
      };
      return pago;
    };

    // ── Trava de categoria do local (DENTRO da transação) ─────────────────────
    // O recebimento dá ENTRADA no local de destino de cada item — produto só
    // entra em local que aceite sua categoria. Local sem categorias configuradas
    // aceita tudo (legado). Erro → rollback de tudo (inclusive o claim).
    {
      const pares = conferencia.itens
        .filter((it) => num(it.quantidadeRecebida) > 0 && !it.paiId)
        .map((it) => ({ itemId: it.itemId, localEstoqueId: it.localEstoqueId ?? conferencia.localEstoqueId ?? null }));
      await assertItensPermitidosNosLocais(tx, pares);
    }

    let hasDivergencia = false;
    const movimentacoesCriadas: string[] = [];
    // Preço de compra (custo na unidade base) e qtd recebida por item — usados
    // para atualizar o "último preço" do fornecedor no auto-vínculo abaixo.
    const compraPorItem = new Map<string, { custoBase: number; qtdRecebida: number }>();

    // Data de NEGÓCIO da movimentação = data do documento (dt. emissão); na
    // falta, hoje (dia de São Paulo, à meia-noite UTC). Independe do createdAt.
    const hojeSPdoc = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const dataDoc = conferencia.dtEmissao ?? new Date(`${hojeSPdoc}T00:00:00.000Z`);

    for (const item of conferencia.itens) {
      // Componente (filho): decompõe o preço do pai — NÃO movimenta estoque,
      // não entra em custo (CMPM) nem gera divergência própria.
      if (item.paiId) continue;

      const qtdRecebida = parseFloat(String(item.quantidadeRecebida ?? 0));
      const qtdPedida = parseFloat(String(item.quantidadePedida));

      if (Math.abs(qtdRecebida - qtdPedida) > 0.001) {
        hasDivergencia = true;
      }

      if (qtdRecebida > 0) {
        // Conversão p/ a unidade BASE do item. A compra pode estar numa unidade
        // alternativa (item.unidadeId): fator = quantos da base cabem em 1 dela
        // (ex.: UN→100 MT ⇒ fator 100). Estoque/custo são SEMPRE na base:
        //   qtdBase = qtdRecebida × fator ; custoBase = vlrUnitario ÷ fator.
        let fator = 1;
        if (item.unidadeId) {
          const iu = await tx.itemUnidade.findFirst({
            where: { itemId: item.itemId, unidadeId: item.unidadeId },
            select: { fatorConversao: true, isPrincipal: true },
          });
          if (iu && !iu.isPrincipal && iu.fatorConversao != null) {
            const f = parseFloat(String(iu.fatorConversao));
            if (Number.isFinite(f) && f > 0) fator = f;
          }
        }
        const qtdBase = qtdRecebida * fator;

        // Use item-specific localEstoqueId if set, otherwise fall back to the
        // conferência's default local, then to null (global stock)
        const targetLocalEstoqueId = item.localEstoqueId ?? conferencia.localEstoqueId ?? null;

        // Get current stock for this location
        const estoqueItem = await tx.estoqueItem.findFirst({
          // empresaId fixa o saldo na empresa DONA da conferência (o modo grupo
          // amplia a leitura e (item, local nulo) ficaria ambíguo entre empresas)
          where: { empresaId: conferencia.empresaId, itemId: item.itemId, localEstoqueId: targetLocalEstoqueId, clienteDonoId: null },
          select: { id: true, quantidadeAtual: true },
        });

        // increment atômico: entradas concorrentes do mesmo item não perdem
        // atualização; os saldos da linha derivam do valor pós-update.
        let saldoDepois: number;
        if (estoqueItem) {
          const atualizado = await tx.estoqueItem.update({
            where: { id: estoqueItem.id },
            data:  { quantidadeAtual: { increment: qtdBase } },
          });
          saldoDepois = parseFloat(String(atualizado.quantidadeAtual));
        } else {
          saldoDepois = qtdBase;
          await tx.estoqueItem.create({
            data: {
              empresaId: conferencia.empresaId,
              clienteDonoId: null,
              itemId: item.itemId,
              quantidadeAtual: qtdBase,
              quantidadeMin: 0,
              localEstoqueId: targetLocalEstoqueId,
            },
          });
        }
        const saldoAntes = saldoDepois - qtdBase;

        // Determine document reference
        const docRef = conferencia.pedido?.numero
          ? `Recebimento ${conferencia.pedido.numero}`
          : `Recebimento ${conferencia.numero}`;

        // Preço por unidade de compra → custo por unidade BASE (÷ fator).
        const vlrUnitario = item.vlrUnitario ? parseFloat(String(item.vlrUnitario)) : null;
        const custoBase = vlrUnitario != null ? vlrUnitario / fator : null;
        if (custoBase != null && custoBase > 0) compraPorItem.set(item.itemId, { custoBase, qtdRecebida });

        // Create stock movement (sempre na unidade base)
        const mov = await tx.movimentacaoEstoque.create({
          data: {
            empresaId: conferencia.empresaId,
            itemId: item.itemId,
            tipo: "ENTRADA",
            quantidade: qtdBase,
            saldoAntes,
            saldoDepois,
            data: dataDoc,
            documento: conferencia.numero,
            observacoes: docRef,
            conferenciaItemId: item.id,
            localEstoqueId: targetLocalEstoqueId,
            valorUnitario: custoBase ?? null,
          },
        });

        movimentacoesCriadas.push(mov.id);
        // (o estoque já foi atualizado/criado atomicamente acima)

        // ── Custo Médio Ponderado Móvel (CMPM) — na unidade BASE ──────────────
        if (custoBase && custoBase > 0) {
          const currentItem = await tx.item.findUnique({
            where: { id: item.itemId },
            select: { precoCusto: true },
          });
          const oldCusto = currentItem?.precoCusto ? parseFloat(String(currentItem.precoCusto)) : 0;

          // Soma todo o estoque atual (já atualizado) e subtrai a qtd base recebida p/ o saldo antes
          const allEstoque = await tx.estoqueItem.findMany({ where: { itemId: item.itemId, clienteDonoId: null } });
          const estoqueTotal = allEstoque.reduce((s, e) => s + parseFloat(String(e.quantidadeAtual)), 0);
          const baseSaldo = Math.max(estoqueTotal - qtdBase, 0);

          const novoCusto = baseSaldo > 0
            ? (baseSaldo * oldCusto + qtdBase * custoBase) / (baseSaldo + qtdBase)
            : custoBase;

          await tx.item.update({
            where: { id: item.itemId },
            data: { precoCusto: novoCusto },
          });

          // CMPM próprio da empresa dona da conferência (custo por empresa).
          await aplicarCmpmEmpresa(tx, conferencia.empresaId, item.itemId, qtdBase, custoBase);
        }

        // Mark divergencia on item
        await tx.conferenciaCompraItem.update({
          where: { id: item.id },
          data: {
            divergencia: Math.abs(qtdRecebida - qtdPedida) > 0.001,
          },
        });
      }
    }

    const finalStatus = hasDivergencia ? "DIVERGENCIA" : "CONCLUIDA";
    // Data da conclusão como data pura (dia de hoje em Brasília, meia-noite UTC) —
    // alinhada ao padrão de exibição (formatDate em UTC) p/ não desviar o dia.
    const hojeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const hojeUTC = new Date(`${hojeSP}T00:00:00.000Z`);

    // Update conferencia status
    const updatedConferencia = await tx.conferenciaCompra.update({
      where: { id: params.id },
      data: {
        status: finalStatus,
        dataConferencia: hojeUTC,
        ...(responsavel ? { responsavel } : {}),
      },
      include: {
        pedido: {
          include: { fornecedor: { select: { id: true, razaoSocial: true } } },
        },
        fornecedor: { select: { id: true, razaoSocial: true } },
        itens: {
          include: {
            item: { select: { id: true, codigo: true, descricao: true, unidadeMedida: true } },
            movimentacoes: true,
          },
        },
      },
    });

    // Track which SCs were updated (for user notification)
    const scAtualizadas: Array<{ numero: string; numeroCompra: string | null; status: string }> = [];

    // Helper: compute and update SC status given a necessidadeId
    async function atualizarStatusSC(necessidadeId: string) {
      const necessidade = await tx.necessidadeCompra.findUnique({
        where: { id: necessidadeId },
        select: {
          numero: true,
          numeroCompra: true,
          status: true,
          itens: { select: { itemId: true, quantidade: true } },
        },
      });
      if (!necessidade) return;
      // Only update if SC is in a relevant status
      const statusElegiveis = ["EM_COTACAO", "EM_PEDIDO", "APROVADA", "PARCIALMENTE_ATENDIDA", "TOTALMENTE_ATENDIDA"];
      if (!statusElegiveis.includes(necessidade.status)) return;

      const scItems = necessidade.itens;
      if (scItems.length === 0) return;

      // Find ALL pedidos linked to this SC (direct or via cotação)
      // Do NOT filter by PC status — a PC may have been cancelled or updated outside
      // the normal flow; what matters is whether its DE is concluded.
      const pedidosDiretos = await tx.pedidoCompra.findMany({
        where: { necessidadeId },
        select: { id: true },
      });
      const cotacoesDaSc = await tx.cotacaoCompra.findMany({
        where: { necessidadeId },
        select: { id: true },
      });
      const cotacaoIds = cotacoesDaSc.map((c) => c.id);
      const pedidosDeCotacao = cotacaoIds.length > 0
        ? await tx.pedidoCompra.findMany({
            where: { cotacaoId: { in: cotacaoIds } },
            select: { id: true },
          })
        : [];

      const todosPedidoIds = [
        ...pedidosDiretos.map((p) => p.id),
        ...pedidosDeCotacao.map((p) => p.id),
      ];

      // Collect received quantities from concluded conferências.
      // A PRÓPRIA conferência é EXCLUÍDA da query (id != params.id): o claim já
      // marcou ela como CONCLUIDA, então ela entraria aqui E no loop explícito
      // abaixo — contando o recebido EM DOBRO e marcando a SC como atendida
      // antes da hora.
      const confsConcluidas = todosPedidoIds.length > 0
        ? await tx.conferenciaCompra.findMany({
            where: {
              id: { not: params.id },
              pedidoId: { in: todosPedidoIds },
              status: { in: ["CONCLUIDA", "DIVERGENCIA"] },
            },
            select: {
              itens: { select: { itemId: true, quantidadeRecebida: true } },
            },
          })
        : [];

      const recebidoMap = new Map<string, number>();
      for (const conf of confsConcluidas) {
        for (const ci of conf.itens) {
          const prev = recebidoMap.get(ci.itemId) ?? 0;
          recebidoMap.set(ci.itemId, prev + parseFloat(String(ci.quantidadeRecebida ?? 0)));
        }
      }
      // Also include items being concluded in THIS conferência
      for (const ci of conferencia!.itens) {
        const prev = recebidoMap.get(ci.itemId) ?? 0;
        recebidoMap.set(ci.itemId, prev + parseFloat(String(ci.quantidadeRecebida ?? 0)));
      }

      // Check how many SC items are fully covered
      let totalAtendidos = 0;
      for (const scItem of scItems) {
        const recebido = recebidoMap.get(scItem.itemId) ?? 0;
        const necessario = parseFloat(String(scItem.quantidade));
        if (recebido >= necessario - 0.001) totalAtendidos++;
      }

      // Determine new status
      const algumAtendido = scItems.some((si) => (recebidoMap.get(si.itemId) ?? 0) > 0.001);
      const novoStatus =
        totalAtendidos >= scItems.length
          ? "TOTALMENTE_ATENDIDA"
          : algumAtendido
          ? "PARCIALMENTE_ATENDIDA"
          : null;

      if (novoStatus) {
        await tx.necessidadeCompra.update({
          where: { id: necessidadeId },
          data: { status: novoStatus },
        });
        scAtualizadas.push({ numero: necessidade.numero, numeroCompra: necessidade.numeroCompra, status: novoStatus });
      }
    }

    // ── DE AVULSA com fornecedor: gera a ContaPagar da entrada ────────────────
    // A entrada credita o Fornecedor no razão (contabilizarEntradaEstoque) mesmo
    // sem pedido — a dívida existe e precisa do título (invariante "CP de compra
    // = crédito da entrada"). Valor = LÍQUIDO do documento (itens − desconto +
    // frete, via encargosConferencia) — o MESMO valor do crédito ao fornecedor.
    // semProvisao: a provisão contábil É a própria entrada (D Estoque + D Fretes
    // / C Descontos / C Fornecedor) — o título não deve reprovisionar.
    if (!conferencia.pedidoId && conferencia.fornecedorId) {
      // Um CP manual já VINCULADO a este DE é o financeiro do documento —
      // não gerar um segundo título (fluxo CP-primeiro, DE-depois).
      const jaVinculado = await tx.contaPagar.count({ where: { conferenciaId: conferencia.id } });
      const valorEntrada = jaVinculado > 0 ? 0 : (await encargosConferencia(tx, conferencia.id)).liquido;
      if (valorEntrada > 0) {
        const condicao = conferencia.condicaoPagamentoId
          ? await tx.condicaoPagamento.findUnique({ where: { id: conferencia.condicaoPagamentoId } })
          : null;
        // Descrição com a lista de itens (mesmo formato das CPs de pedido, via
        // detalheItens): "Compra DE-X — 24× LUVA × R$ 1,39; ...". Filhos
        // (componentes) fora — decompõem o preço do pai.
        const itensConf = await tx.conferenciaCompraItem.findMany({
          where: { conferenciaId: conferencia.id, paiId: null },
          select: { quantidadeRecebida: true, vlrUnitario: true, item: { select: { descricao: true } } },
        });
        const det = detalheItens(itensConf.map((it) => ({ quantidade: it.quantidadeRecebida, precoUnitario: it.vlrUnitario, item: it.item })));
        const baseDescPaga = `Compra ${conferencia.numeroCompra ?? conferencia.numero}${det ? ` — ${det}` : " (entrada avulsa)"}`;
        // Entrada já paga abate do valor a parcelar; grade manual (se houver)
        // substitui a condição sobre o RESTANTE.
        const pagoEfetivo = await criarCpEntradaPaga(tx, { valorEntrada, baseDesc: baseDescPaga, dataCompetencia: conferencia.dtEmissao ?? hojeUTC });
        const restante = r2(valorEntrada - pagoEfetivo);
        const parcelas = parcelasDaGrade(conferencia.parcelasCustom, restante)
          ?? calcularParcelas(condicao, restante, conferencia.dtEmissao ?? hojeUTC);
        for (const p of parcelas) {
          const seqCp = await tx.sequencia.upsert({
            where: { empresaId_prefixo: { empresaId: conferencia.empresaId, prefixo: "CP" } },
            create: { empresaId: conferencia.empresaId, prefixo: "CP", ultimo: 1 },
            update: { ultimo: { increment: 1 } },
          });
          const baseDesc = `Compra ${conferencia.numeroCompra ?? conferencia.numero}${det ? ` — ${det}` : " (entrada avulsa)"}`;
          const cpAvulsa = await tx.contaPagar.create({
            data: {
              empresaId: conferencia.empresaId,
              numero: generateSimpleDocNumber("CP", seqCp.ultimo),
              conferenciaId: conferencia.id,
              fornecedorId: conferencia.fornecedorId,
              naturezaFinanceiraId: naturezaTitulo ?? null,
              centroCustoId: sugestao.centroCustoId ?? null,
              formaPagamentoPrevistaId: conferencia.formaPagamentoId ?? null,
              descricao: p.parcelaTotal ? `${baseDesc} (${p.parcelaNumero}/${p.parcelaTotal})` : baseDesc,
              valorOriginal: p.valor,
              dataVencimento: p.dataVencimento,
              dataCompetencia: conferencia.dtEmissao ?? hojeUTC,
              status: "ABERTA",
              semProvisao: true,
              notaFiscal: conferencia.numeroNF ?? null,
              ...(p.grupoParcelamentoId
                ? { grupoParcelamentoId: p.grupoParcelamentoId, parcelaNumero: p.parcelaNumero, parcelaTotal: p.parcelaTotal }
                : {}),
            },
          });
          await criarRateioInicialCp(tx, cpAvulsa.id, distNaturezas, p.valor);
        }
      }
    }

    // Update pedido to RECEBIDO (only if linked to a pedido)
    if (conferencia.pedidoId) {
      await tx.pedidoCompra.update({
        where: { id: conferencia.pedidoId },
        data: { status: "RECEBIDO" },
      });

      const pedido = await tx.pedidoCompra.findUnique({
        where: { id: conferencia.pedidoId },
        select: { cotacaoId: true, necessidadeId: true },
      });

      // Collect unique SC IDs to update
      const necessidadeIds = new Set<string>();

      // 1. Direct PC → SC link (new field)
      if (pedido?.necessidadeId) {
        necessidadeIds.add(pedido.necessidadeId);
      }

      // 2. PC → Cotação → SC link (existing path)
      if (pedido?.cotacaoId) {
        const cotacao = await tx.cotacaoCompra.findUnique({
          where: { id: pedido.cotacaoId },
          select: { necessidadeId: true },
        });
        if (cotacao?.necessidadeId) {
          necessidadeIds.add(cotacao.necessidadeId);
        }
      }

      // Update each unique SC
      for (const necessidadeId of Array.from(necessidadeIds)) {
        await atualizarStatusSC(necessidadeId);
      }

      // ── Contas a pagar pela condição de pagamento ──────────────────────────
      // O Documento de Entrada gera o(s) contas a pagar conforme a condição
      // (do DE, senão do pedido, senão casando pelo nome). Valor = total da NF
      // (vrTotal) → total do pedido → Σ recebidos. Intragrupo já espelha à parte.
      const pc = conferencia.pedido;
      if (pc && !pc.intragrupo) {
        // Conta títulos do pedido E títulos já vinculados diretamente ao DE
        // (CP manual vinculado antes da conclusão) — qualquer um evita duplicar.
        const jaTem = await tx.contaPagar.count({
          where: { OR: [{ pedidoCompraId: pc.id }, { conferenciaId: conferencia.id }] },
        });
        if (jaTem === 0) {
          // O contas a pagar deve bater com o que a ENTRADA credita ao Fornecedor
          // = LÍQUIDO do documento (itens recebidos − desconto + frete/seguro/
          // despesas, do DE ou rateados do pedido — encargosConferencia). Fontes:
          // vrTotal digitado (total da NF) → líquido calculado → pc.valorTotal
          // (último recurso; hoje o POST já grava o líquido do pedido).
          let valorTotal = conferencia.vrTotal != null ? num(conferencia.vrTotal) : 0;
          if (valorTotal <= 0) valorTotal = (await encargosConferencia(tx, conferencia.id)).liquido;
          if (valorTotal <= 0) valorTotal = num(pc.valorTotal);
          if (valorTotal > 0) {
            const condId = conferencia.condicaoPagamentoId ?? pc.condicaoPagamentoId ?? null;
            let condicao = condId ? await tx.condicaoPagamento.findUnique({ where: { id: condId } }) : null;
            if (!condicao && pc.condicoesPagamento) {
              condicao = await tx.condicaoPagamento.findFirst({ where: { nome: pc.condicoesPagamento } });
            }
            // Entrada já paga abate do valor a parcelar; grade manual (se
            // houver) substitui a condição sobre o RESTANTE.
            const pagoEfetivo = await criarCpEntradaPaga(tx, {
              valorEntrada: valorTotal,
              baseDesc: `Compra ${pc.numero}`,
              dataCompetencia: conferencia.dtEmissao ?? hojeUTC,
              pedidoCompraId: pc.id,
            });
            const restante = r2(valorTotal - pagoEfetivo);
            const custom = parcelasDaGrade(conferencia.parcelasCustom, restante);
            if (restante > 0) {
              await gerarContasPagarDoDocumento(tx, {
                empresaId: conferencia.empresaId,
                fornecedorId: pc.fornecedorId ?? conferencia.fornecedorId,
                pedidoCompraId: pc.id,
                conferenciaId: conferencia.id,
                numeroPedido: pc.numero,
                valorTotal: restante,
                dataBase: conferencia.dtEmissao ?? hojeUTC,
                naturezaFinanceiraId: naturezaTitulo,
                centroCustoId: sugestao.centroCustoId,
                formaPagamentoPrevistaId: conferencia.formaPagamentoId,
                distNaturezas,
                ...(custom ? { parcelasProntas: custom } : {}),
              }, condicao);
            }
            await recomputarStatusFinanceiroCompra(tx, pc.id);
          }
        }
      }
    }

    // ── Auto-vincula o item ao fornecedor e atualiza o ÚLTIMO PREÇO ───────────
    // Toda compra recebida atualiza o preço (custo na unidade base), a data e a
    // quantidade da última compra do fornecedor — alimenta a aba Fornecedores e
    // o "custo médio dos fornecedores" do produto.
    const fornecedorId = conferencia.pedido?.fornecedorId ?? conferencia.fornecedorId;
    const autoVinculos: string[] = [];
    if (fornecedorId) {
      for (const item of conferencia.itens) {
        if (item.paiId) continue; // componente: preço embutido no pai, não é "compra" do item
        const qtdRecebida = parseFloat(String(item.quantidadeRecebida ?? 0));
        if (qtdRecebida <= 0) continue;
        const compra = compraPorItem.get(item.itemId);
        const dadosPreco = compra
          ? { precoUltimo: compra.custoBase, qtdeUltimaCompra: compra.qtdRecebida, dataUltimaCompra: dataDoc }
          : {};
        const already = await tx.produtoFornecedor.findFirst({
          where: { itemId: item.itemId, fornecedorId },
          select: { id: true },
        });
        if (already) {
          if (compra) await tx.produtoFornecedor.update({ where: { id: already.id }, data: dadosPreco });
        } else {
          await tx.produtoFornecedor.create({
            data: { itemId: item.itemId, fornecedorId, ...dadosPreco },
          });
          autoVinculos.push(item.item.descricao);
        }
      }
    }

    // (cast: o TS estreita p/ null por só enxergar a atribuição dentro do closure)
    return { conferencia: updatedConferencia, movimentacoesCriadas, autoVinculos, scAtualizadas, entradaPaga: entradaPagaInfo as EntradaPagaInfo | null };
  };

  let result: Awaited<ReturnType<typeof executar>>;
  try {
    // Notas grandes (muitos itens + entrada paga + grade de duplicatas) passam
    // dos 5 s padrão do Prisma — a transação expirava e a conclusão dava 500.
    result = await prisma.$transaction(executar, { maxWait: 10_000, timeout: 60_000 });
  } catch (e) {
    // Trava de categoria mapeia para 422; reconclusão dupla para 409.
    if (e instanceof CategoriaLocalInvalidaError) return respostaCategoriaInvalida(e);
    if (e instanceof GradeDivergenteError) {
      return NextResponse.json({ error: e.message }, { status: 422 });
    }
    if (e instanceof Error && e.message === "Conferência já concluída") {
      return NextResponse.json({ error: e.message }, { status: 409 });
    }
    throw e;
  }

  // Notify Telegram for each received item (best-effort, outside transaction)
  for (const item of result.conferencia.itens) {
    if (item.paiId) continue; // componente: não movimentou estoque
    const qtdRecebida = parseFloat(String(item.quantidadeRecebida ?? 0));
    if (qtdRecebida <= 0) continue;

    const targetLocalEstoqueId = item.localEstoqueId ?? result.conferencia.localEstoqueId ?? undefined;
    prisma.estoqueItem.findFirst({
      where: { empresaId: result.conferencia.empresaId, itemId: item.itemId, clienteDonoId: null, ...(targetLocalEstoqueId ? { localEstoqueId: targetLocalEstoqueId } : {}) },
      include: { localEstoque: { select: { nome: true } } },
    }).then((estoqueAtual) => {
      const saldoDepois = (estoqueAtual ? parseFloat(String(estoqueAtual.quantidadeAtual)) : 0);
      notifyMovimentacao({
        tipo: "ENTRADA",
        itemDescricao: item.item.descricao,
        itemCodigo: item.item.codigo ?? null,
        quantidade: qtdRecebida,
        saldoDepois,
        unidade: item.item.unidadeMedida ?? "un",
        localNome: estoqueAtual?.localEstoque?.nome ?? null,
        documento: result.conferencia.numero,
        observacoes: `Recebimento ${result.conferencia.numero}`,
        quantidadeMin: estoqueAtual?.quantidadeMin != null ? parseFloat(String(estoqueAtual.quantidadeMin)) : null,
      });
    }).catch(() => {});
  }

  // Contabiliza (best-effort, pós-commit): entrada de estoque (D Estoque / C
  // Fornecedor) e a(s) conta(s) a pagar (só o pagamento; a compra de estoque não
  // duplica a despesa). Entrada primeiro (credita o fornecedor).
  await contabilizarEntradaEstoque(params.id).catch(() => {});
  const confPedido = await prisma.conferenciaCompra.findUnique({ where: { id: params.id }, select: { pedido: { select: { id: true } } } });
  if (confPedido?.pedido?.id) await contabilizarPedidoCompra(confPedido.pedido.id).catch(() => {});

  // ── Baixa do título da ENTRADA JÁ PAGA (pós-commit) ─────────────────────────
  // A entrada acima creditou o fornecedor; a baixa agora debita-o e tira da
  // conta informada (D Fornecedor / C Banco + lançamento de caixa/banco).
  if (result.entradaPaga) {
    const ep = result.entradaPaga;
    try {
      await prisma.$transaction(async (tx) => {
        const r = await baixarTitulo(tx, {
          tipo: "PAGAR",
          tituloId: ep.cpId,
          linhas: [{ forma: ep.formaNome, contaBancariaId: ep.contaBancariaId, valor: ep.valor }],
          dataPagamento: ep.dataPagamento,
        });
        if (r.erro) throw new Error(r.erro.msg);
      });
      await recontabilizarTituloPagar(ep.cpId).catch(() => {});
    } catch (e) {
      // Título fica ABERTO para baixa manual — melhor que perder a conclusão.
      console.error("[concluir] baixa da entrada paga falhou:", e);
    }
  }

  return NextResponse.json({
    data: result.conferencia,
    movimentacoesCriadas: result.movimentacoesCriadas,
    autoVinculos: result.autoVinculos,
    scAtualizadas: result.scAtualizadas,
  });
}
