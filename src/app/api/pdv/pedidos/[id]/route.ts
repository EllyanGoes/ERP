export const dynamic = "force-dynamic";
// PDV › pedido enviado ao ERP: detalhe (GET) e alteração (PUT).
// Em aberto (na fila do caixa), nada foi lançado: troca tudo. Faturado ou pago,
// vale a regra de src/lib/pdv/corrigir.ts: motivo obrigatório, o que já foi
// entregue não diminui, e títulos, crédito e contábil acompanham o novo total.
import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { corpo, ErroPdv, rotaPdv, type Acesso } from "@/lib/pdv/acesso";
import { apagarItens, lerRetrato, realinhar, retrato, situacaoDoPedido, soltarMinutas } from "@/lib/pdv/corrigir";
import { documentosDosPedidos, r3, registrarEvento } from "@/lib/pdv/expedir";
import { historicoDoPedido } from "@/lib/pdv/historico-pedido";
import { recontabilizarClientePedido } from "@/lib/contabilidade";
import { faturarPedidoPdv, type Faturado } from "@/lib/pdv/faturar";
import { pedidoPrintData } from "@/lib/print-pedido-server";
import { statusPedidoPdv } from "@/lib/pdv/status";
import { baseSchema, enderecoEntrega, prepararPedidoPdv } from "@/lib/pdv/preparar-pedido";
import { terminalDaSessao } from "@/lib/pdv/servidor";

const n = decimalToNumber;
const COM_TUDO = {
  cliente: true,
  empresa: true,
  vendedor: { select: { nome: true } },
  itens: {
    orderBy: { id: "asc" },
    include: {
      item: { include: { unidade: { select: { sigla: true } } } },
      minutaItens: { where: { minuta: { status: "ENTREGUE" } }, select: { quantidade: true } },
      _count: { select: { minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } } } } },
    },
  },
} satisfies Prisma.PedidoVendaInclude;

// Linhas que o ERP acrescenta às observações: não voltam para o campo do vendedor.
const AUTOMATICAS = /^(Preço abaixo da tabela|Preço acima da tabela|Desconto de |Enviado ao ERP por |Alterado no PDV por |Não foi faturado)/;

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["vende", "caixa", "gerente", "expedicao"], (a) => detalhe(a, params.id));
}

async function detalhe(a: Acesso, id: string) {
  const { s: permitido } = await situacaoDoPedido(a, id);
  const [p, eventos, docs] = await Promise.all([
    db.pedidoVenda.findUniqueOrThrow({ where: { id }, include: COM_TUDO }),
    historicoDoPedido(id), documentosDosPedidos([id]),
  ]);
  const status = statusPedidoPdv(p);
  const formas = (p.formaPagamento ?? "").split(" + ").filter((f) => f && !f.startsWith("Crédito do cliente"));
  return {
      id: p.id, numero: p.numero, pdvNumero: p.pdvNumero, status, criadoPor: p.criadoPor, criadoEm: p.createdAt,
      prazo: p.necessidadePagamento === "A_PRAZO", situacaoFinanceira: p.statusFinanceiro,
      print: pedidoPrintData(p),
      // Saída de cada item (mesma ordem do print). Admin troca no detalhe; o que já está em minuta, não.
      saidas: p.itens.map((i) => ({ id: i.id, saida: (i.pdvSaida === "ENTREGA" ? "ENTREGA" : "DEPOSITO") as "DEPOSITO" | "ENTREGA", emMinuta: i._count.minutaItens > 0, entregue: r3(i.minutaItens.reduce((x, m) => x + n(m.quantidade), 0)) })),
      podeTrocarSaida: (a.expedicao || a.gerente) && p.status !== "CANCELADO",
      permitido, eventos, documento: docs.get(p.id)?.rotulo ?? null, documentoFiscal: p.documentoFiscal, cobrarNaEntrega: p.cobrarNaEntrega,
      // Para reabrir no PDV (só serve com o pedido em aberto).
      rascunho: {
        clienteId: p.clienteId, vendedorId: p.vendedorId, tabelaPrecoId: p.tabelaPrecoId, condicaoId: p.condicaoPagamentoId,
        forma: formas[0] ?? "", frete: n(p.valorFrete), cpfNota: p.cpfNota ?? "", comprador: p.comprador ?? "",
        tipoFrete: (p.tipoFrete as "SEM" | "CIF" | "FOB" | null) ?? null, transportadora: p.transportadora ?? "",
        desconto: round2(p.itens.reduce((s, i) => s + n(i.descontoPdv), 0)),
        observacoes: (p.observacoes ?? "").split("\n").filter((l) => l.trim() && !AUTOMATICAS.test(l.trim())).join("\n"),
        endereco: {
          cep: p.entregaCep ?? "", logradouro: p.entregaLogradouro ?? "", numero: p.entregaNumero ?? "", complemento: p.entregaComplemento ?? "",
          bairro: p.entregaBairro ?? "", cidade: p.entregaCidade ?? "", estado: p.entregaEstado ?? "", referencia: p.entregaReferencia ?? "",
        },
        itens: p.itens.map((i) => ({
          itemId: i.itemId, quantidade: n(i.quantidade), precoUnitario: n(i.precoUnitario), descontoPct: n(i.descontoPct),
          desconto: n(i.descontoPdvItem), saida: i.pdvSaida === "ENTREGA" ? "ENTREGA" : "DEPOSITO", observacao: i.observacao ?? "",
        })),
      },
  };
}

const alterarSchema = baseSchema.extend({
  motivo: z.string().trim().max(300).nullable().optional(),
  /** Pedido pago que ficou menor: a sobra vira crédito ou dinheiro de volta. */
  devolver: z.enum(["CREDITO", "DINHEIRO"]).nullable().optional(),
});

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["vende", "caixa", "gerente"], async (a) => {
    const p = await corpo(req, alterarSchema);
    const t = await terminalDaSessao(a.session, p.terminalId);
    if (!t.ok) return t.response;
    const { empresaId } = t.terminal;
    if (empresaId !== a.empresaId) throw new ErroPdv("Entre no ERP na empresa deste aparelho.", 409);

    const { p: atual, s } = await situacaoDoPedido(a, params.id);
    const aberto = statusPedidoPdv(atual) === "ABERTO" && !atual.contasReceber.length && !atual.minutas.length;
    if (!s.alterar && !(aberto && a.caixa)) throw new ErroPdv(s.porque ?? "Este pedido não pode ser alterado.", 409);
    if (!aberto && !p.motivo) throw new ErroPdv("Diga o motivo da alteração.", 400);

    const { waConversaId, cobrarNaEntrega: cobrava, condicaoPagamentoId: condAntes } = await db.pedidoVenda.findUniqueOrThrow({ where: { id: atual.id }, select: { waConversaId: true, cobrarNaEntrega: true, condicaoPagamentoId: true } });
    const prep = await prepararPedidoPdv({ ...p, waConversaId }, a.session, empresaId);
    if (prep instanceof NextResponse) return prep;
    const { condicao, tabelaPrecoId, vendedor, temEntrega, saidas, frete, cpfNota, valorItens, valor, pagamentos, linhas, porItem, cobrarNaEntrega, avisoFinal } = prep;
    const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
    const antes = retrato(atual);

    // O que já foi entregue continua no pedido, com pelo menos essa quantidade.
    const usadas = new Set<number>();
    const ficam: { id: string; i: number }[] = [];
    for (const it of atual.itens) {
      const foi = r3(it.minutaItens.reduce((x, m) => x + n(m.quantidade), 0));
      if (foi <= 0) continue;
      const i = p.itens.findIndex((l, k) => l.itemId === it.itemId && !usadas.has(k));
      if (i < 0 || p.itens[i].quantidade < foi - 0.0005) throw new ErroPdv(`${it.item.descricao}: ${foi.toLocaleString("pt-BR")} já foram entregues. A quantidade não pode ficar menor. Para receber de volta, use Devolução.`, 422);
      usadas.add(i); ficam.push({ id: it.id, i });
      saidas[i] = it.pdvSaida === "ENTREGA" ? "ENTREGA" : "DEPOSITO";
    }
    const mudouCondicao = condAntes !== condicao.id;
    // Passa a ser à vista: volta para a fila do caixa, se nada foi pago nem entregue.
    const voltaAoCaixa = !aberto && !p.prazo && mudouCondicao;
    if (mudouCondicao && s.pago > 0.005) throw new ErroPdv("Este pedido já tem pagamento. Mantenha a condição ou cancele e refaça.");
    if (voltaAoCaixa && s.entregue !== "NADA") throw new ErroPdv("Parte já foi entregue: não dá para mandar ao caixa. Receba pelo título do cliente.");

    const campos = (i: number) => ({
      quantidade: p.itens[i].quantidade, precoUnitario: p.itens[i].precoUnitario, ...linhas[i], descontoPdvItem: porItem[i].desconto,
      desconto: linhas[i].valorDesconto, pdvSaida: saidas[i], observacao: p.itens[i].observacao || null,
    });
    await db.$transaction(async (tx) => {
      // Trava: alguém pode ter recebido, carregado ou entregue enquanto este aparelho alterava.
      await tx.$executeRaw`SELECT id FROM "PedidoVenda" WHERE id = ${atual.id} FOR UPDATE`;
      const agora = await tx.pedidoVenda.findUniqueOrThrow({ where: { id: atual.id }, select: { status: true, statusFinanceiro: true, minutas: { where: { status: { in: ["SAIU_PARA_ENTREGA", "ENTREGUE"] } }, select: { id: true } } } });
      if (agora.status !== atual.status || agora.statusFinanceiro !== atual.statusFinanceiro || agora.minutas.length !== atual.minutas.filter((m) => m.status !== "PENDENTE").length) {
        throw new ErroPdv("O pedido mudou enquanto você alterava. Abra de novo.", 409);
      }
      await soltarMinutas(tx, atual.id, "Pedido alterado.");
      if (mudouCondicao) await tx.contaReceber.updateMany({ where: { pedidoVendaId: atual.id, status: { not: "CANCELADA" }, valorPago: 0 }, data: { status: "CANCELADA", observacoes: `Condição trocada para ${condicao.nome}.` } });
      const mantidos = ficam.map((x) => x.id);
      await apagarItens(tx, atual.itens.filter((x) => !mantidos.includes(x.id)).map((x) => x.id));
      for (const x of ficam) await tx.pedidoVendaItem.update({ where: { id: x.id }, data: campos(x.i) });
      await tx.pedidoVendaItem.createMany({ data: p.itens.map((l, i) => ({ i, empresaId, pedidoVendaId: atual.id, itemId: l.itemId })).filter((x) => !usadas.has(x.i)).map(({ i, ...x }) => ({ ...x, ...campos(i) })) });
      if (aberto || voltaAoCaixa) {
        await tx.pedidoVendaPagamento.deleteMany({ where: { pedidoVendaId: atual.id } });
        if (pagamentos.length) await tx.pedidoVendaPagamento.createMany({ data: pagamentos.map((x) => ({ ...x, pedidoVendaId: atual.id })) });
      }
      const obsAntes = [avisoFinal, `Alterado no PDV por ${a.nome} em ${quando}.${p.motivo ? ` Motivo: ${p.motivo}` : ""}`];
      await tx.pedidoVenda.update({
        where: { id: atual.id },
        data: {
          clienteId: p.clienteId, tabelaPrecoId, vendedorId: vendedor?.id ?? null,
          necessidadePagamento: p.prazo ? "A_PRAZO" : "A_VISTA",
          necessidadeEntrega: temEntrega ? "ENTREGA" : "RETIRADA",
          modalidade: temEntrega ? "AGENDADA" : "BALCAO",
          cpfNota: cpfNota || null,
          ...enderecoEntrega(p.endereco ?? {}),
          comprador: p.comprador?.trim() || null,
          condicaoPagamento: condicao.nome, condicaoPagamentoId: condicao.id, naturezaFinanceiraId: prep.naturezaId, cobrarNaEntrega,
          ...(p.prazo && p.documentoFiscal ? { documentoFiscal: p.documentoFiscal } : {}),
          ...(s.pago > 0.005 ? {} : { formaPagamento: (p.prazo ? p.forma : pagamentos.map((x) => x.forma).join(" + ")) || null }),
          observacoes: [p.observacoes?.trim(), ...obsAntes].filter(Boolean).join("\n") || null,
          valorProdutos: valorItens, valorFrete: frete, valorTotal: valor,
          ...(voltaAoCaixa ? { status: "ORCAMENTO" as const, statusFinanceiro: "NAO_FATURADO" as const, statusEntrega: "PENDENTE" as const } : {}),
        },
      });
    });

    let falta: string | null = null, sobra = 0;
    if (p.prazo && aberto) {
      const f = await faturarPedidoPdv(atual.id, a.session.perfil).catch((): Faturado => ({ erro: "não foi possível faturar agora" }));
      if (f.erro) falta = `O pedido foi alterado, mas falta faturar no ERP: ${f.erro}.`;
    } else if (voltaAoCaixa) {
      await recontabilizarClientePedido(atual.id).catch(() => {});
      falta = "O pedido foi para a fila do caixa.";
    } else if (!aberto) sobra = await realinhar(a, atual, valor, p.devolver ? { forma: p.devolver } : null);

    await registrarEvento(a, { chave: randomUUID() }, {
      tipo: "ALTERACAO", pedidoVendaId: atual.id, motivo: p.motivo || null,
      detalhe: { antes, depois: await lerRetrato(atual.id), sobra, forma: sobra > 0 ? p.devolver ?? null : null, ...(cobrava !== cobrarNaEntrega ? { cobrarNaEntrega } : {}) },
    });
    const novo = await db.pedidoVenda.findUnique({ where: { id: atual.id }, include: COM_TUDO });
    return { id: atual.id, numero: atual.numero, aviso: [avisoFinal, falta].filter(Boolean).join(" ") || null, status: novo ? statusPedidoPdv(novo) : "ABERTO", print: novo ? pedidoPrintData(novo) : null };
  });
}
