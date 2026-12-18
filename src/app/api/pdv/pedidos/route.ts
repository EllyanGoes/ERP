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
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { requireModuloOuPermissao, temPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { notifyPedidoVendaCriado } from "@/lib/notify-pedido-venda";
import { decimalToNumber, generateSimpleDocNumber } from "@/lib/utils";
import { calcularLinha, descontarItem, diaSP, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2, totalDasLinhas } from "@/lib/pdv/calculo";
import { recebimentoSchema, registrarRecebimento, type Recebimento } from "@/lib/pdv/registrar";
import { documentoValido, soDigitos } from "@/lib/cpf-cnpj";
import { faturarPedidoPdv } from "@/lib/pdv/faturar";
import { empresaDaSessao, erro, limiteDesconto, precosDoBalcao, requireUmaDe, terminalDaSessao, USA_O_APARELHO, whereTabelasVigentes } from "@/lib/pdv/servidor";

// Aba Endereço do pedido: só grava o que veio preenchido.
function enderecoEntrega(e: { cep?: string; logradouro?: string; numero?: string; complemento?: string; bairro?: string; cidade?: string; estado?: string; referencia?: string } | null | undefined) {
  const t = (v?: string) => v?.trim() || null;
  if (!e) return {};
  return {
    entregaCep: t(e.cep), entregaLogradouro: t(e.logradouro), entregaNumero: t(e.numero), entregaComplemento: t(e.complemento),
    entregaBairro: t(e.bairro), entregaCidade: t(e.cidade), entregaEstado: t(e.estado)?.toUpperCase() ?? null, entregaReferencia: t(e.referencia),
  };
}

const schema = z.object({
  chave: z.string().uuid(),
  terminalId: z.string().min(1),
  numero: z.string().regex(/^B\d+-\d{4,}$/),
  vendidoEm: z.string().datetime(),
  clienteId: z.string().min(1),
  entrega: z.enum(["RETIRADA", "ENTREGA"]),
  frete: z.number().min(0).max(9_999_999).default(0),
  cpfNota: z.string().max(20).nullable().optional(),
  desconto: z.number().min(0).default(0),
  credito: z.number().min(0).default(0),
  forma: z.string().min(1).nullable(),
  prazo: z.boolean(),
  /** "Deseja faturar?" Não = a prazo, mas vai para a fila do caixa faturar (padrão: fatura). */
  faturar: z.boolean().optional(),
  condicaoId: z.string().min(1).nullable().optional(),
  observacoes: z.string().max(500).nullable(),
  endereco: z.object({
    cep: z.string().max(9).optional(), logradouro: z.string().max(150).optional(), numero: z.string().max(20).optional(),
    complemento: z.string().max(100).optional(), bairro: z.string().max(100).optional(), cidade: z.string().max(100).optional(),
    estado: z.string().max(2).optional(), referencia: z.string().max(300).optional(),
  }).nullable().optional(),
  vendedorId: z.string().min(1).nullable().optional(),
  comprador: z.string().trim().max(120).nullable().optional(),
  tabelaPrecoId: z.string().min(1).nullable().optional(),
  recebimento: recebimentoSchema.optional(),
  waConversaId: z.string().min(1).max(64).nullable().optional(),
  /** Pedido feito em outro aparelho e enviado por quem recebeu o pagamento (central da loja). */
  emitidoPor: z.string().min(1).max(64).optional(),
  itens: z.array(z.object({
    itemId: z.string().min(1),
    quantidade: z.number().min(0.001).max(10_000_000),
    precoUnitario: z.number().positive(),
    descontoPct: z.number().min(0).max(100),
    desconto: z.number().min(0).default(0),
    saida: z.enum(["AGORA", "DEPOSITO", "ENTREGA"]).optional(),
    observacao: z.string().trim().max(200).optional().nullable(),
  })).min(1).max(200),
});

type Gravado = { id: string; numero: string; empresaId: string };
const NAO_FATUROU = "Não foi faturado: o caixa confere antes de gerar o título.";

/** Responde ao aparelho e, se houver, registra o recebimento feito nele. */
async function responder(req: NextRequest, p: Gravado, aviso: string | null, status: number, rec: Recebimento | undefined, credito: number, perfil: string | null, faturar = true) {
  const ok = (conferir: string | null = null) => NextResponse.json({ data: { id: p.id, numero: p.numero, aviso, conferir } }, { status });
  // A prazo ("Faturar a prazo"): confirma (gera o título); os itens vão para
  // Expedição › Itens pendentes, onde viram entrega.
  if (!rec) {
    if (!faturar) return ok(); // fica na fila do caixa, que fatura
    const f = await faturarPedidoPdv(p.id, perfil).catch((e) => {
      console.error("[pdv/pedidos] faturarPedidoPdv", e);
      return { erro: "não foi possível faturar agora" };
    });
    return ok(f.erro ? `O pedido entrou, mas falta faturar no ERP: ${f.erro}.` : null);
  }
  const r = await registrarRecebimento(req, p.id, rec, credito);
  if (r === "tentar") return erro("O ERP não conseguiu registrar o recebimento.", 500); // o aparelho tenta de novo
  return ok(r && `O dinheiro foi recebido aqui, mas falta registrar no ERP: ${r.motivo}`);
}

export async function POST(req: NextRequest) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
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
  const podeFaturar = (g: { observacoes: string | null }) => p.faturar !== false && !g.observacoes?.includes(NAO_FATUROU);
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

  const config = await db.pdvConfig.findUnique({ where: { empresaId } });
  // Condição escolhida na pré-venda: a à vista do balcão ou, com prazo ligado, outra ativa.
  if (p.condicaoId && p.condicaoId !== config?.condicaoVistaId) p.prazo = true;
  else if (p.condicaoId) p.prazo = false;
  const condicaoId = p.condicaoId ?? (p.prazo ? config?.condicaoPrazoId : config?.condicaoVistaId);
  if (p.condicaoId && p.prazo && p.recebimento) return erro("Venda a prazo não tem recebimento no balcão.", 400);
  // Tabela escolhida no pedido (vigente nesta empresa); sem escolha, a do balcão.
  const tabelaPrecoId = p.tabelaPrecoId === undefined ? config?.tabelaPrecoId ?? null
    : p.tabelaPrecoId === null ? null
    : (await db.tabelaPreco.findFirst({ where: { id: p.tabelaPrecoId, ...whereTabelasVigentes(empresaId) }, select: { id: true } }))?.id ?? config?.tabelaPrecoId ?? null;
  const itemIds = Array.from(new Set(p.itens.map((i) => i.itemId)));
  const [condicao, cliente, itens, vendedor, precos] = await Promise.all([
    condicaoId ? db.condicaoPagamento.findFirst({ where: { id: condicaoId, ...(condicaoId === config?.condicaoVistaId ? {} : { ativo: true, pagamentoAntecipado: false }) }, select: { id: true, nome: true } }) : null,
    db.cliente.findUnique({ where: { id: p.clienteId }, select: { id: true, status: true } }),
    db.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, descricao: true, precoVenda: true, ativo: true, vendavel: true } }),
    // Vendedor escolhido no pedido; sem escolha (aparelho antigo), o do usuário.
    (p.vendedorId ? db.vendedor.findFirst({ where: { id: p.vendedorId, ativo: true }, select: { id: true } }) : Promise.resolve(null))
      .then((v) => v ?? db.vendedor.findUnique({ where: { usuarioId: quem.sub }, select: { id: true } })),
    precosDoBalcao(tabelaPrecoId, itemIds),
  ]);
  if (!config?.naturezaFinanceiraId || !condicao) {
    return erro("Faltam os padrões do balcão. O gerente define em PDV › Configuração do PDV.", 422);
  }
  if (!cliente) return erro("O cliente deste pedido não existe mais no ERP.", 422);
  // Conversa de outra empresa (ou apagada) não impede a venda: só fica sem o vínculo.
  const conversa = p.waConversaId
    ? await db.waConversa.findFirst({ where: { id: p.waConversaId, empresaId }, select: { id: true, contatoId: true, contato: { select: { clienteId: true } } } })
    : null;
  if (itens.length !== itemIds.length) return erro("Um produto deste pedido não existe mais no ERP.", 422);
  // Recebido no aparelho, a venda já aconteceu e entra assim mesmo. Sem
  // recebimento, cadastro inativo não vira pedido novo.
  if (!p.recebimento) {
    if (cliente.status !== "ATIVO") return erro("O cliente deste pedido está inativo no ERP.", 422);
    const fora = itens.find((i) => !i.ativo || !i.vendavel);
    if (fora) return erro(`"${fora.descricao}" não está mais à venda.`, 422);
  }
  if (p.prazo && p.clienteId === CONSUMIDOR_FINAL_ID) return erro("Venda a prazo exige cliente cadastrado.", 422);
  if (p.prazo && !config.permitePrazo) return erro("A venda a prazo está desligada no balcão.", 422);
  // Saída por item: aparelho antigo (sem `saida`) usa a entrega do pedido inteiro.
  const saidas = p.itens.map((i) => i.saida ?? (p.entrega === "ENTREGA" ? "ENTREGA" : "AGORA"));
  const temEntrega = saidas.includes("ENTREGA");
  if (temEntrega && p.clienteId === CONSUMIDOR_FINAL_ID) return erro("Entrega exige cliente cadastrado, com endereço.", 422);
  const frete = temEntrega ? round2(p.frete) : 0;
  const cpfNota = p.clienteId === CONSUMIDOR_FINAL_ID && p.cpfNota ? soDigitos(p.cpfNota) : "";
  if (cpfNota && !documentoValido(cpfNota)) return erro("CPF ou CNPJ da nota inválido.", 422);
  if (p.recebimento?.documentoFiscal === "NFE" && p.clienteId === CONSUMIDOR_FINAL_ID) return erro("NF-e exige cliente cadastrado. Use NFC-e.", 422);
  const subtotal = totalDasLinhas(p.itens);
  const desconto = round2(p.desconto);
  const cheias = p.itens.map(calcularLinha);
  const porItem = cheias.map((l, i) => ({ valorTotal: l.valorTotal, desconto: round2(p.itens[i].desconto) }));
  if (porItem.some((x) => x.desconto > 0 && x.desconto >= x.valorTotal)) return erro("O desconto não pode cobrir o produto inteiro.", 422);
  const descontoTotal = round2(desconto + porItem.reduce((s, x) => s + x.desconto, 0));
  if (descontoTotal > 0 && descontoTotal >= subtotal) return erro("O desconto não pode cobrir o pedido inteiro.", 422);
  const linhas = ratearDesconto(cheias.map((l, i) => descontarItem(l, porItem[i].desconto)), desconto);
  const valorItens = round2(subtotal - descontoTotal);
  const valor = round2(valorItens + frete);
  // Só a intenção de usar o crédito: saldo conferido e abatido pelo Caixa.
  const credito = round2(p.credito);
  const resto = round2(valor - credito);
  if (credito > 0) {
    if (p.clienteId === CONSUMIDOR_FINAL_ID) return erro("Crédito exige cliente cadastrado.", 422);
    if (p.prazo) return erro("Crédito do cliente não combina com venda a prazo.", 422);
    if (resto < 0) return erro("O crédito passa do total do pedido.", 422);
  }
  // A forma no pedido é só a intenção (o caixa confirma ou troca); recebido aqui,
  // vale a primeira forma do recebimento.
  const formaResto = p.forma ?? p.recebimento?.pagamentos.find((x) => x.valor > 0)?.forma ?? null;
  const pagamentos = p.prazo ? [] : [
    ...(credito > 0 ? [{ forma: FORMA_CREDITO, valor: credito }] : []),
    ...(resto > 0 && formaResto ? [{ forma: formaResto, valor: resto }] : []),
  ].map((x, ordem) => ({ ...x, ordem }));

  // A venda já aconteceu: o preço cobrado vale, mesmo que a tabela tenha mudado
  // enquanto o aparelho estava sem internet. A diferença fica registrada.
  // Abaixo da tabela pede conferência; acima é o vendedor cobrando mais (só anota).
  const liquido = (x: { preco: number; descontoPct: number }) => x.preco * (1 - x.descontoPct / 100);
  const difere = (sinal: 1 | -1) => itens.filter((it) => {
    const atual = liquido(precos.get(it.id) ?? { preco: decimalToNumber(it.precoVenda), descontoPct: 0 });
    return p.itens.some((l) => l.itemId === it.id && sinal * (liquido({ preco: l.precoUnitario, descontoPct: l.descontoPct }) - atual) > 0.005);
  });
  const mudou = difere(-1), acima = difere(1);
  // Idem para o desconto: o aparelho já trava no limite que conhecia. Se passou
  // do limite de agora, o pedido entra e o caixa vê o aviso antes de cobrar.
  const limite = descontoTotal > 0 ? await limiteDesconto(quem, config) : 0;
  const fora = foraDoLimite(porItem, desconto, limite);
  const pct = (onde: number | "pedido") => {
    const [d, base] = onde === "pedido" ? [descontoTotal, subtotal] : [porItem[onde].desconto, porItem[onde].valorTotal];
    return ((d / base) * 100).toFixed(1).replace(".", ",");
  };
  const aviso = [
    mudou.length > 0 ? `Preço abaixo da tabela atual: ${mudou.map((i) => i.descricao).join(", ")}.` : "",
    fora === null ? "" : `Desconto de ${pct(fora)}%${fora === "pedido" ? "" : ` em ${itens.find((i) => i.id === p.itens[fora].itemId)?.descricao}`}, acima do limite de ${String(limite).replace(".", ",")}%.`,
  ].filter(Boolean).join(" ") || null;
  // Preço ou desconto fora da regra: o pedido entra, mas NÃO fatura sozinho.
  // Fica na fila do caixa, que confere antes de gerar o título.
  const faturar = p.faturar !== false && !(aviso && p.prazo && !p.recebimento);
  const nota = acima.length > 0 ? `Preço acima da tabela: ${acima.map((i) => i.descricao).join(", ")}.` : "";
  const avisoFinal = [aviso && p.prazo && !p.recebimento && p.faturar !== false ? `${aviso} ${NAO_FATUROU}` : aviso, nota].filter(Boolean).join(" ") || null;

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
        documentoFiscal: p.recebimento?.documentoFiscal ?? null,
        dataEmissao: new Date(`${diaSP(vendido)}T00:00:00.000Z`),
        condicaoPagamento: condicao.nome,
        condicaoPagamentoId: condicao.id,
        naturezaFinanceiraId: config.naturezaFinanceiraId,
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
            ...linhas[i], descontoPdvItem: porItem[i].desconto, desconto: linhas[i].valorDesconto, pdvSaida: saidas[i],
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
    return responder(req, pedido, avisoFinal, 201, p.recebimento, credito, auth.session.perfil, faturar);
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
        };
      }),
    },
  });
}
