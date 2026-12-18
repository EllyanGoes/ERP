export const dynamic = "force-dynamic";
// PDV › pedido enviado ao ERP: detalhe (GET) e alteração (PUT).
// Como no Horus, o pedido só pode ser alterado enquanto estiver EM ABERTO: na
// fila do caixa, sem título, sem estoque baixado e sem dinheiro recebido. Aí
// nada foi lançado ainda, e trocar itens e valores não deixa rastro a desfazer.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireSession, type SessionPayload } from "@/lib/auth";
import { temPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { faturarPedidoPdv, type Faturado } from "@/lib/pdv/faturar";
import { pedidoPrintData } from "@/lib/print-pedido-server";
import { SO_EM_ABERTO, statusPedidoPdv } from "@/lib/pdv/status";
import { baseSchema, enderecoEntrega, prepararPedidoPdv } from "@/lib/pdv/preparar-pedido";
import { empresaDaSessao, erro, terminalDaSessao } from "@/lib/pdv/servidor";

/** Quem vê todos os pedidos da loja (caixa/gerente) ou só os que emitiu (vendedor). */
async function acesso(session: SessionPayload) {
  const pode = async (chave: string) => session.perfil === "ADMIN" || temPermissao(session.sub, chave);
  const todos = (await pode("pdv.caixa.ver")) || (await pode("pdv.configuracao.ver")) || (await pode("pdv.caixa.inserir"));
  const vende = todos || (await pode("pdv.vendas.inserir"));
  return { todos, vende };
}

const COM_TUDO = {
  cliente: true,
  empresa: true,
  vendedor: { select: { nome: true } },
  itens: {
    orderBy: { id: "asc" },
    include: {
      item: { include: { unidade: { select: { sigla: true } } } },
      _count: { select: { minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } } } } },
    },
  },
} satisfies Prisma.PedidoVendaInclude;

// Linhas que o ERP acrescenta às observações: não voltam para o campo do vendedor.
const AUTOMATICAS = /^(Preço abaixo da tabela|Preço acima da tabela|Desconto de |Enviado ao ERP por |Alterado no PDV por |Não foi faturado)/;

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { todos, vende } = await acesso(auth.session);
  if (!vende) return erro("Sem permissão para esta ação", 403);
  const p = await db.pedidoVenda.findFirst({
    where: { id: params.id, empresaId: empresaDaSessao(auth.session), pdvChave: { not: null }, ...(todos ? {} : { criadoPor: auth.session.nome }) },
    include: COM_TUDO,
  });
  if (!p) return erro("Pedido não encontrado nesta empresa.", 404);
  const n = decimalToNumber;
  const status = statusPedidoPdv(p);
  const formas = (p.formaPagamento ?? "").split(" + ").filter((f) => f && !f.startsWith("Crédito do cliente"));
  return NextResponse.json({
    data: {
      id: p.id, numero: p.numero, pdvNumero: p.pdvNumero, status, criadoPor: p.criadoPor, criadoEm: p.createdAt,
      prazo: p.necessidadePagamento === "A_PRAZO", situacaoFinanceira: p.statusFinanceiro,
      print: pedidoPrintData(p),
      // Saída de cada item (mesma ordem do print). Admin troca no detalhe; o que já está em minuta, não.
      saidas: p.itens.map((i) => ({ id: i.id, saida: (i.pdvSaida ?? "AGORA") as "AGORA" | "DEPOSITO" | "ENTREGA", emMinuta: i._count.minutaItens > 0 })),
      podeTrocarSaida: auth.session.perfil === "ADMIN" && p.status !== "CANCELADO",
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
          desconto: n(i.descontoPdvItem), saida: i.pdvSaida ?? "AGORA", observacao: i.observacao ?? "",
        })),
      },
    },
  });
}

const alterarSchema = baseSchema;

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const { todos, vende } = await acesso(session);
  if (!vende) return erro("Sem permissão para esta ação", 403);
  const parsed = alterarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("Pedido com dados inválidos.", 400);
  const p = parsed.data;
  const t = await terminalDaSessao(session, p.terminalId);
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;

  const atual = await db.pedidoVenda.findFirst({
    where: { id: params.id, empresaId, pdvChave: { not: null } },
    select: {
      id: true, numero: true, status: true, statusFinanceiro: true, pdvRecebimento: true, criadoPor: true, waConversaId: true,
      _count: { select: { contasReceber: true, minutas: true, creditosUsados: true } },
    },
  });
  if (!atual) return erro("Pedido não encontrado nesta empresa.", 404);
  if (!todos && atual.criadoPor !== session.nome) return erro("Você só pode alterar os pedidos que emitiu.", 403);
  if (statusPedidoPdv(atual) !== "ABERTO" || atual._count.contasReceber || atual._count.minutas || atual._count.creditosUsados) return erro(SO_EM_ABERTO, 409);

  const prep = await prepararPedidoPdv({ ...p, waConversaId: atual.waConversaId }, session, empresaId);
  if (prep instanceof NextResponse) return prep;
  const { condicao, tabelaPrecoId, vendedor, temEntrega, saidas, frete, cpfNota, valorItens, valor, pagamentos, linhas, porItem, faturar, avisoFinal } = prep;
  const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

  try {
    await db.$transaction(async (tx) => {
      // Trava: alguém pode ter recebido ou faturado no caixa enquanto este aparelho alterava.
      const r = await tx.pedidoVenda.updateMany({
        where: { id: atual.id, status: "ORCAMENTO", statusFinanceiro: "NAO_FATURADO", pdvRecebimento: { equals: Prisma.AnyNull } },
        data: {
          clienteId: p.clienteId, tabelaPrecoId, vendedorId: vendedor?.id ?? null,
          necessidadePagamento: p.prazo ? "A_PRAZO" : "A_VISTA",
          necessidadeEntrega: temEntrega ? "ENTREGA" : "RETIRADA",
          modalidade: temEntrega ? "AGENDADA" : "BALCAO",
          cpfNota: cpfNota || null,
          ...enderecoEntrega(p.endereco ?? {}),
          comprador: p.comprador?.trim() || null,
          tipoFrete: p.tipoFrete ?? null,
          transportadora: p.transportadora?.trim() || null,
          condicaoPagamento: condicao.nome, condicaoPagamentoId: condicao.id, naturezaFinanceiraId: prep.naturezaId,
          formaPagamento: (p.prazo ? p.forma : pagamentos.map((x) => x.forma).join(" + ")) || null,
          observacoes: [p.observacoes?.trim(), avisoFinal, `Alterado no PDV por ${session.nome} em ${quando}.`].filter(Boolean).join("\n") || null,
          valorProdutos: valorItens, valorFrete: frete, valorTotal: valor,
        },
      });
      if (r.count === 0) throw new Error(SO_EM_ABERTO);
      const ja = await tx.pedidoVendaItem.count({ where: { pedidoVendaId: atual.id, OR: [{ movimentacoes: { some: {} } }, { minutaItens: { some: {} } }] } });
      if (ja) throw new Error(SO_EM_ABERTO);
      await tx.pedidoVendaItem.deleteMany({ where: { pedidoVendaId: atual.id } });
      await tx.pedidoVendaPagamento.deleteMany({ where: { pedidoVendaId: atual.id } });
      await tx.pedidoVendaItem.createMany({
        data: p.itens.map((l, i) => ({
          empresaId, pedidoVendaId: atual.id, itemId: l.itemId, quantidade: l.quantidade, precoUnitario: l.precoUnitario,
          ...linhas[i], descontoPdvItem: porItem[i].desconto, desconto: linhas[i].valorDesconto, pdvSaida: saidas[i], observacao: l.observacao || null,
        })),
      });
      if (pagamentos.length) await tx.pedidoVendaPagamento.createMany({ data: pagamentos.map((x) => ({ ...x, pedidoVendaId: atual.id })) });
    });
  } catch (e) {
    if (e instanceof Error && e.message === SO_EM_ABERTO) return erro(SO_EM_ABERTO, 409);
    console.error("[PUT /api/pdv/pedidos/[id]]", e);
    return erro("O ERP não conseguiu gravar a alteração.", 500);
  }

  // A prazo com "Deseja faturar? Sim": fatura agora (gera o título).
  let falta: string | null = null;
  if (p.prazo && faturar) {
    const f = await faturarPedidoPdv(atual.id, session.perfil).catch((): Faturado => ({ erro: "não foi possível faturar agora" }));
    if (f.erro) falta = `O pedido foi alterado, mas falta faturar no ERP: ${f.erro}.`;
    else if (f.aviso) falta = f.aviso;
  }
  const novo = await db.pedidoVenda.findUnique({ where: { id: atual.id }, include: COM_TUDO });
  return NextResponse.json({ data: { id: atual.id, numero: atual.numero, aviso: [avisoFinal, falta].filter(Boolean).join(" ") || null, status: novo ? statusPedidoPdv(novo) : "ABERTO", print: novo ? pedidoPrintData(novo) : null } });
}
