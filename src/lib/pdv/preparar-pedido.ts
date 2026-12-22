// Cálculo do pedido do balcão, comum ao envio (POST /api/pdv/pedidos) e à
// alteração do pedido em aberto (PUT /api/pdv/pedidos/[id]): confere cliente,
// produtos, condição, tabela, preços e descontos e devolve o que vai gravado.
import { NextResponse } from "next/server";
import { z } from "zod";
import type { SessionPayload } from "@/lib/auth";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { decimalToNumber } from "@/lib/utils";
import { calcularLinha, descontarItem, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2, totalDasLinhas } from "@/lib/pdv/calculo";
import { recebimentoSchema, type Recebimento } from "@/lib/pdv/registrar";
import { documentoValido, soDigitos } from "@/lib/cpf-cnpj";
import { erro, limiteDesconto, precosDoBalcao, whereTabelasVigentes } from "@/lib/pdv/servidor";

export const NAO_FATUROU = "Não foi faturado: o caixa confere antes de gerar o título.";

// Aba Endereço do pedido: só grava o que veio preenchido.
export function enderecoEntrega(e: { cep?: string; logradouro?: string; numero?: string; complemento?: string; bairro?: string; cidade?: string; estado?: string; referencia?: string } | null | undefined) {
  const t = (v?: string) => v?.trim() || null;
  if (!e) return {};
  return {
    entregaCep: t(e.cep), entregaLogradouro: t(e.logradouro), entregaNumero: t(e.numero), entregaComplemento: t(e.complemento),
    entregaBairro: t(e.bairro), entregaCidade: t(e.cidade), entregaEstado: t(e.estado)?.toUpperCase() ?? null, entregaReferencia: t(e.referencia),
  };
}

export const baseSchema = z.object({
  terminalId: z.string().min(1),
  clienteId: z.string().min(1),
  entrega: z.enum(["RETIRADA", "ENTREGA"]),
  frete: z.number().min(0).max(9_999_999).default(0),
  /** Aba Transporte: tipo de frete e transportadora (opcionais; aparelho antigo não manda). */
  tipoFrete: z.enum(["SEM", "CIF", "FOB"]).nullable().optional(),
  transportadora: z.string().trim().max(120).nullable().optional(),
  cpfNota: z.string().max(20).nullable().optional(),
  desconto: z.number().min(0).default(0),
  credito: z.number().min(0).default(0),
  forma: z.string().min(1).nullable(),
  prazo: z.boolean(),
  /** "Deseja faturar?" Não = a prazo, mas vai para a fila do caixa faturar (padrão: fatura). */
  faturar: z.boolean().optional(),
  condicaoId: z.string().min(1).nullable().optional(),
  /** Documento escolhido ao faturar a prazo (à vista, quem escolhe é o caixa). */
  documentoFiscal: z.enum(["INTERNO", "NFCE", "NFE"]).nullable().optional(),
  observacoes: z.string().max(500).nullable(),
  endereco: z.object({
    cep: z.string().max(9).optional(), logradouro: z.string().max(150).optional(), numero: z.string().max(20).optional(),
    complemento: z.string().max(100).optional(), bairro: z.string().max(100).optional(), cidade: z.string().max(100).optional(),
    estado: z.string().max(2).optional(), referencia: z.string().max(300).optional(),
  }).nullable().optional(),
  vendedorId: z.string().min(1).nullable().optional(),
  comprador: z.string().trim().max(120).nullable().optional(),
  tabelaPrecoId: z.string().min(1).nullable().optional(),
  itens: z.array(z.object({
    itemId: z.string().min(1),
    quantidade: z.number().min(0.001).max(10_000_000),
    precoUnitario: z.number().positive(),
    descontoPct: z.number().min(0).max(100),
    desconto: z.number().min(0).default(0),
    saida: z.enum(["AGORA", "DEPOSITO", "ENTREGA"]).optional(),
    /** Retira: quanto sai na primeira minuta de retirada (ausente = tudo). */
    liberar: z.number().min(0).max(1e9).nullable().optional(),
    observacao: z.string().trim().max(200).optional().nullable(),
  })).min(1).max(200),
});

export const envioSchema = baseSchema.extend({
  chave: z.string().uuid(),
  numero: z.string().regex(/^B\d+-\d{4,}$/),
  vendidoEm: z.string().datetime(),
  recebimento: recebimentoSchema.optional(),
  waConversaId: z.string().min(1).max(64).nullable().optional(),
  /** Pedido feito em outro aparelho e enviado por quem recebeu o pagamento (central da loja). */
  emitidoPor: z.string().min(1).max(64).optional(),
});

export type BasePedido = z.infer<typeof baseSchema> & { recebimento?: Recebimento; waConversaId?: string | null };

/** Confere e calcula o pedido. Devolve a resposta de erro pronta, ou o que gravar. */
export async function prepararPedidoPdv(p: BasePedido, quem: SessionPayload, empresaId: string) {
  const config = await db.pdvConfig.findUnique({ where: { empresaId } });
  // Condição escolhida na pré-venda: a à vista do balcão ou, com prazo ligado, outra ativa.
  if (p.condicaoId && p.condicaoId !== config?.condicaoVistaId) p.prazo = true;
  else if (p.condicaoId) p.prazo = false;
  // Financeiro em outro sistema: todo pedido é confirmado direto, sem caixa,
  // recebimento, crédito ou nota escolhida aqui. A condição fica só como informação.
  const semFinanceiro = !config?.financeiroNoErp;
  if (semFinanceiro) { p.prazo = true; p.recebimento = undefined; p.credito = 0; p.faturar = true; p.documentoFiscal = null; }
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
    db.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, descricao: true, precoVenda: true, ativo: true, vendavel: true, categoriaEstoque: true } }),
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
  if (!semFinanceiro && p.prazo && p.clienteId === CONSUMIDOR_FINAL_ID) return erro("Venda a prazo exige cliente cadastrado.", 422);
  if (!semFinanceiro && p.prazo && !config.permitePrazo) return erro("A venda a prazo está desligada no balcão.", 422);
  // Saída por item: aparelho antigo (sem `saida`) usa a entrega do pedido inteiro.
  // Só há Retira e Entrega: "Leva agora" de aparelho antigo é retirada, confirmada
  // no pátio. Nenhuma venda baixa estoque sozinha.
  const saidas = p.itens.map((i) => ((i.saida ?? p.entrega) === "ENTREGA" ? "ENTREGA" : "DEPOSITO"));
  const temEntrega = saidas.includes("ENTREGA");
  if (temEntrega && p.clienteId === CONSUMIDOR_FINAL_ID) return erro("Entrega exige cliente cadastrado, com endereço.", 422);
  const cobrarNaEntrega = !semFinanceiro && !!condicaoId && condicaoId === config.condicaoEntregaId;
  if (cobrarNaEntrega && !temEntrega) return erro("Receber na entrega só vale com item para entrega. Escolha outra condição.", 422);
  const frete = temEntrega ? round2(p.frete) : 0;
  const cpfNota = p.clienteId === CONSUMIDOR_FINAL_ID && p.cpfNota ? soDigitos(p.cpfNota) : "";
  if (cpfNota && !documentoValido(cpfNota)) return erro("CPF ou CNPJ da nota inválido.", 422);
  if ((p.recebimento?.documentoFiscal ?? p.documentoFiscal) === "NFE" && p.clienteId === CONSUMIDOR_FINAL_ID) return erro("NF-e exige cliente cadastrado. Use NFC-e.", 422);
  // Unitário fora da escala (preço do milheiro digitado na unidade UN, compensado
  // por um desconto gigante — PV-0741/PV-0744): o total está certo, o unitário não.
  // Aparelho desatualizado passa da trava da tela; aqui reescreve a linha com o
  // preço da tabela e o desconto real, mantendo o total exato. Sem desconto que
  // compense (total também fora da escala), recusa — a não ser já recebido.
  for (const l of p.itens) {
    const it = itens.find((x) => x.id === l.itemId)!;
    const tab = precos.get(l.itemId) ?? { preco: decimalToNumber(it.precoVenda), descontoPct: 0 };
    const tabUn = round2(tab.preco * (1 - tab.descontoPct / 100));
    if (!(tabUn > 0) || l.precoUnitario <= tabUn * 10) continue;
    const totalLinha = round2(calcularLinha(l).valorTotal - round2(l.desconto));
    const liquidoUn = totalLinha / l.quantidade;
    if (liquidoUn > tabUn * 10) {
      if (!p.recebimento) return erro(`Unitário de "${it.descricao}" (${l.precoUnitario.toFixed(2).replace(".", ",")}) é mais de 10 vezes a tabela. Confira a unidade.`, 422);
      continue;
    }
    if (liquidoUn <= tabUn) {
      l.precoUnitario = tabUn; l.descontoPct = 0; l.desconto = round2(round2(tabUn * l.quantidade) - totalLinha);
    } else {
      l.precoUnitario = liquidoUn; l.descontoPct = 0; l.desconto = 0;
    }
  }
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
  // A prazo fatura sempre, sem passar pelo caixa; o aviso fica no pedido.
  const nota = acima.length > 0 ? `Preço acima da tabela: ${acima.map((i) => i.descricao).join(", ")}.` : "";
  const avisoFinal = [aviso, nota].filter(Boolean).join(" ") || null;

  // Natureza: revenda (mercadoria comprada para vender) ou a padrão (produção).
  // Pedido misto fica com a natureza do que tem mais valor.
  const revenda = new Set(itens.filter((i) => i.categoriaEstoque === "MERCADORIA").map((i) => i.id));
  const valorRevenda = linhas.reduce((s, l, i) => s + (revenda.has(p.itens[i].itemId) ? l.valorTotal : 0), 0);
  const naturezaId = config.naturezaRevendaId && valorRevenda > valorItens / 2 ? config.naturezaRevendaId : config.naturezaFinanceiraId!;

  return {
    naturezaId, config, condicao, tabelaPrecoId, vendedor, conversa, temEntrega, saidas, frete, cpfNota, valorItens, valor, credito, pagamentos,
    linhas, porItem, cobrarNaEntrega, avisoFinal,
  };
}

/** Prepara e confere; `"erro" in r` = resposta pronta. */
export type Preparado = Exclude<Awaited<ReturnType<typeof prepararPedidoPdv>>, NextResponse>;
