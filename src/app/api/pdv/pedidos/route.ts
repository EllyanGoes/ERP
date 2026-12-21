export const dynamic = "force-dynamic";
// Recebe UM pedido do balcão (na hora ou horas depois, quando a internet volta).
// O pedido entra como ORCAMENTO na fila do Caixa: quem baixa estoque e lança o
// recebimento é o Caixa (POST /api/pedidos-venda/[id]/balcao). Aqui não há
// estoque, financeiro nem contabilidade.
// Com `recebimento` (o aparelho já recebeu o dinheiro), chama essa mesma rota do
// Caixa logo depois de gravar. Se ela recusar, o pedido fica na fila marcado
// "já recebido", com o motivo: dinheiro recebido nunca se perde em silêncio.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireSession } from "@/lib/auth";
import { requireModuloOuPermissao, temPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { notifyPedidoVendaCriado } from "@/lib/notify-pedido-venda";
import { decimalToNumber, generateSimpleDocNumber } from "@/lib/utils";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { registrarRecebimento, type Recebimento } from "@/lib/pdv/registrar";
import { faturarPedidoPdv, type Faturado } from "@/lib/pdv/faturar";
import { statusPedidoPdv } from "@/lib/pdv/status";
import { enderecoEntrega, envioSchema, NAO_FATUROU, prepararPedidoPdv } from "@/lib/pdv/preparar-pedido";
import { empresaDaSessao, erro, requireUmaDe, terminalDaSessao, USA_O_APARELHO } from "@/lib/pdv/servidor";

type Gravado = { id: string; numero: string; empresaId: string };

/** Responde ao aparelho e, se houver, registra o recebimento feito nele. */
async function responder(req: NextRequest, p: Gravado, aviso: string | null, status: number, rec: Recebimento | undefined, credito: number, perfil: string | null, faturar = true) {
  const ok = (conferir: string | null = null) => NextResponse.json({ data: { id: p.id, numero: p.numero, aviso, conferir } }, { status });
  // A prazo ("Faturar a prazo"): confirma (gera o título) e dá a saída do
  // "Leva agora"; depósito e entrega vão para Expedição › Itens pendentes.
  if (!rec) {
    if (!faturar) return ok(); // fica na fila do caixa, que fatura
    const f = await faturarPedidoPdv(p.id, perfil).catch((e) => {
      console.error("[pdv/pedidos] faturarPedidoPdv", e);
      return { erro: "não foi possível faturar agora" } as Faturado;
    });
    return ok(f.erro ? `O pedido entrou, mas falta faturar no ERP: ${f.erro}.` : f.aviso ?? null);
  }
  const r = await registrarRecebimento(req, p.id, rec, credito);
  if (r === "tentar") return erro("O ERP não conseguiu registrar o recebimento.", 500); // o aparelho tenta de novo
  return ok(r && `O dinheiro foi recebido aqui, mas falta registrar no ERP: ${r.motivo}`);
}

export async function POST(req: NextRequest) {
  const parsed = envioSchema.safeParse(await req.json().catch(() => null));
  const deOutro = parsed.success && !!parsed.data.emitidoPor && !parsed.data.recebimento;
  const auth = await (deOutro ? requireUmaDe(USA_O_APARELHO) : requireModuloOuPermissao(null, "pdv.vendas.inserir"));
  if (!auth.ok) return auth.response;
  if (!parsed.success) return erro("Pedido do balcão com dados inválidos.", 400);
  const p = parsed.data;

  const t = await terminalDaSessao(auth.session, p.terminalId);
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  if (!p.numero.startsWith(`B${t.terminal.numero}-`)) return erro("Número não pertence a este aparelho.", 400);

  // O registro do caixa usa a empresa ativa da sessão. Recusa antes de gravar:
  // o aparelho guarda a venda e envia quando a empresa certa estiver ativa.
  if (p.recebimento && empresaDaSessao(auth.session) !== empresaId) {
    return erro("Entre no ERP na empresa deste balcão para enviar as vendas recebidas e toque em Enviar agora.", 409);
  }
  if (p.recebimento && p.prazo) return erro("Venda a prazo não tem recebimento no balcão.", 400);

  // Reenvio (a resposta anterior se perdeu no caminho): devolve o mesmo pedido.
  const jaGravado = () => db.pedidoVenda.findUnique({
    where: { pdvChave: p.chave }, select: { id: true, numero: true, empresaId: true, observacoes: true },
  });
  // No reenvio vale a mesma trava: pedido marcado para conferência não fatura sozinho.
  const podeFaturar = (g: { observacoes: string | null }) => !g.observacoes?.includes(NAO_FATUROU);
  const existente = await jaGravado();
  if (existente) return existente.empresaId === empresaId ? responder(req, existente, null, 200, p.recebimento, round2(p.credito), auth.session.perfil, podeFaturar(existente)) : erro("Pedido já enviado por outra empresa.", 409);

  // O pedido continua sendo de quem vendeu, com o limite de desconto dele.
  // Quem vendeu precisa existir, estar ativo e poder vender: senão qualquer caixa
  // criaria pedido em nome (e com o limite de desconto) de outra pessoa.
  const emissor = deOutro ? await db.usuario.findFirst({ where: { id: p.emitidoPor, ativo: true }, select: { id: true, nome: true, perfil: true } }) : null;
  if (deOutro && (!emissor || !(emissor.perfil === "ADMIN" || (await temPermissao(emissor.id, "pdv.vendas.inserir"))))) {
    return erro("Quem fez este pedido não pode mais vender no PDV. Fale com o gerente.", 403);
  }
  const quem = emissor ? { ...auth.session, sub: emissor.id, nome: emissor.nome, perfil: emissor.perfil } : auth.session;

  const prep = await prepararPedidoPdv(p, quem, empresaId);
  if (prep instanceof NextResponse) return prep;
  const { condicao, tabelaPrecoId, vendedor, conversa, temEntrega, saidas, frete, cpfNota, valorItens, valor, credito, pagamentos, linhas, porItem, cobrarNaEntrega, avisoFinal } = prep;

  const vendido = new Date(Math.min(Date.parse(p.vendidoEm), Date.now())); // relógio adiantado não cria venda futura
  const numero = generateSimpleDocNumber("PV", await proximaSequenciaDaEmpresa(empresaId, "PV"));
  try {
    const pedido = await db.pedidoVenda.create({
      data: {
        empresaId, numero, pdvChave: p.chave, pdvNumero: p.numero, waConversaId: conversa?.id ?? null,
        clienteId: p.clienteId,
        tabelaPrecoId,
        vendedorId: vendedor?.id ?? null,
        necessidadePagamento: p.prazo ? "A_PRAZO" : "A_VISTA",
        necessidadeEntrega: temEntrega ? "ENTREGA" : "RETIRADA",
        modalidade: temEntrega ? "AGENDADA" : "BALCAO",
        cpfNota: cpfNota || null,
        ...enderecoEntrega(p.endereco),
        comprador: p.comprador?.trim() || null,
        tipoFrete: p.tipoFrete ?? null,
        transportadora: p.transportadora?.trim() || null,
        documentoFiscal: p.recebimento?.documentoFiscal ?? (p.prazo ? p.documentoFiscal : null) ?? null,
        cobrarNaEntrega,
        dataEmissao: new Date(`${diaSP(vendido)}T00:00:00.000Z`),
        condicaoPagamento: condicao.nome,
        condicaoPagamentoId: condicao.id,
        naturezaFinanceiraId: prep.naturezaId,
        // A prazo: a forma é só a prevista (boleto, Pix…); o título nasce no faturamento.
        formaPagamento: (p.prazo ? p.forma : pagamentos.map((x) => x.forma).join(" + ")) || null,
        observacoes: [p.observacoes?.trim(), avisoFinal, quem.sub !== auth.session.sub && `Enviado ao ERP por ${auth.session.nome}, pela rede da loja.`].filter(Boolean).join("\n") || null,
        valorProdutos: valorItens,
        valorFrete: frete,
        valorTotal: valor,
        criadoPor: quem.nome,
        ...(p.recebimento ? { pdvRecebimento: { ...p.recebimento, credito }, pdvTurnoId: p.recebimento.turnoId ?? null } : {}),
        itens: {
          create: p.itens.map((l, i) => ({
            empresaId, itemId: l.itemId, quantidade: l.quantidade, precoUnitario: l.precoUnitario,
            ...linhas[i], descontoPdvItem: porItem[i].desconto, desconto: linhas[i].valorDesconto, pdvSaida: saidas[i], pdvLiberar: saidas[i] === "ENTREGA" || l.liberar == null ? null : Math.min(l.liberar, l.quantidade),
            observacao: l.observacao || null,
          })),
        },
        ...(pagamentos.length ? { pagamentos: { create: pagamentos } } : {}),
      },
      include: {
        cliente: { select: { razaoSocial: true, nomeFantasia: true } },
        empresa: { select: { razaoSocial: true, nomeFantasia: true } },
        itens: { select: { id: true } },
      },
    });
    // Primeiro pedido de um contato sem cliente: a conversa passa a mostrar o cliente.
    if (conversa && !conversa.contato.clienteId && p.clienteId !== CONSUMIDOR_FINAL_ID) {
      await db.waContato.update({ where: { id: conversa.contatoId }, data: { clienteId: p.clienteId } }).catch(() => {});
    }
    await notifyPedidoVendaCriado(pedido);
    return responder(req, pedido, avisoFinal, 201, p.recebimento, credito, auth.session.perfil);
  } catch (e) {
    // Dois envios simultâneos da mesma venda: o índice único barra o segundo.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const outro = await jaGravado();
      if (outro) return responder(req, outro, null, 200, p.recebimento, credito, auth.session.perfil, podeFaturar(outro));
    }
    console.error("[POST /api/pdv/pedidos]", e);
    return erro("O ERP não conseguiu gravar o pedido.", 500);
  }
}

/** Pedidos do balcão num dia (?dia=YYYY-MM-DD). Quem só vende vê os que emitiu. */
export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const pode = async (chave: string) => session.perfil === "ADMIN" || temPermissao(session.sub, chave);
  const todos = (await pode("pdv.caixa.ver")) || (await pode("pdv.configuracao.ver"));
  if (!todos && !(await pode("pdv.vendas.inserir"))) return erro("Sem permissão para esta ação", 403);
  const dia = new URL(req.url).searchParams.get("dia") ?? "";
  const data = new Date(`${/^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : diaSP(new Date())}T00:00:00.000Z`);
  if (Number.isNaN(data.getTime())) return erro("Data inválida.", 400);
  const empresaId = empresaDaSessao(session);
  const [pedidos, config] = await Promise.all([
    db.pedidoVenda.findMany({
      where: { empresaId, pdvChave: { not: null }, dataEmissao: data, ...(todos ? {} : { criadoPor: session.nome }) },
      orderBy: { createdAt: "desc" }, take: 500,
      select: {
        id: true, numero: true, pdvNumero: true, createdAt: true, valorTotal: true, formaPagamento: true, criadoPor: true, status: true,
        statusFinanceiro: true, statusEntrega: true, necessidadeEntrega: true, necessidadePagamento: true, pdvRecebimento: true, waConversaId: true,
        cliente: { select: { razaoSocial: true, nomeFantasia: true } },
      },
    }),
    db.pdvConfig.findUnique({ where: { empresaId }, select: { naturezaFinanceiraId: true, condicaoVistaId: true } }),
  ]);
  return NextResponse.json({
    data: {
      configurado: !!config?.naturezaFinanceiraId && !!config.condicaoVistaId,
      pedidos: pedidos.map((p) => {
        const pago = p.statusFinanceiro === "RECEBIDO";
        return {
          id: p.id, numero: p.numero, pdvNumero: p.pdvNumero, hora: p.createdAt, total: decimalToNumber(p.valorTotal),
          cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial, forma: p.formaPagamento, emitidoPor: p.criadoPor, whatsapp: !!p.waConversaId,
          entrega: p.necessidadeEntrega === "RETIRADA" ? "Retirada" : p.statusEntrega === "ENTREGUE" ? "Entregue" : "Entregar",
          situacao: p.status === "CANCELADO" ? "CANCELADO" : pago ? "RECEBIDO" : p.pdvRecebimento ? "CONFERIR" : p.necessidadePagamento === "A_PRAZO" ? "A_PRAZO" : "A_RECEBER",
          status: statusPedidoPdv(p),
        };
      }),
    },
  });
}
