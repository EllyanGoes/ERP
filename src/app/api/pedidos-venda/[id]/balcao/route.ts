export const dynamic = "force-dynamic";
// Venda balcão (retirada na loja): o caixa recebe o pagamento e conclui o
// pedido em uma ação só — minuta de RETIRADA criada já ENTREGUE com baixa de
// estoque, conta a receber nasce PAGA e o recebimento é lançado na conta
// indicada (padrão Caixa Geral). Fluxo da Cimento e Mix; pedidos com entrega
// continuam no fluxo normal de minutas.
//
// Cartão (crédito/débito) = TROCA DE CREDOR: o cliente é baixado no ato e a
// administradora vira a devedora — o título nasce/baixa pelo BRUTO com
// valorTaxa/taxaNaturezaId, e o caixa entra pelo LÍQUIDO na conta da
// administradora (tipo CARTAO), com maquinetaId no lançamento.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa, contaCaixaIdDaEmpresa, empresasDoGrupo } from "@/lib/empresa";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { espelharEntregaTriangular } from "@/lib/intragrupo";
import { saldoCreditoCliente, consumirCreditoCliente } from "@/lib/credito-cliente";
import { generateDocNumber, generateSimpleDocNumber } from "@/lib/utils";
import { pedidoPrintData } from "@/lib/print-pedido-server";
import { contabilizarPedidoVenda, contabilizarCmvMinuta, contabilizarReceitaMinuta } from "@/lib/contabilidade";
import { baixarEstoqueVenda } from "@/lib/baixa-estoque";
import { SaldoNegativoError, respostaSaldoNegativo } from "@/lib/estoque-guard";
import { formaEletronicaNoCaixa } from "@/lib/roteamento-conta";
import { naturezaSistema } from "@/lib/natureza-sistema";
import { z } from "zod";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { MSG_FORMA_NAO_RECEBE, recebeNoAto } from "@/lib/formas-recebimento";

const pagamentoSchema = z.object({
  forma: z.string().min(1),
  contaBancariaId: z.string().optional().nullable(),
  valor: z.coerce.number().min(0),
  troco: z.boolean().optional(), // linha em dinheiro: pode exceder o total (devolve troco)
  // Cartão (crédito/débito): o operador escolhe a MAQUINETA — a conta efetiva
  // é a da administradora (tipo CARTAO) e a taxa vem da TaxaMaquineta.
  maquinetaId: z.string().optional().nullable(),
});

const schema = z.object({
  localEstoqueId: z.string().min(1, "Informe o local de estoque da retirada"),
  // Pagamento misto: várias formas com valores. Mantém os campos únicos como
  // fallback (fluxo de 1 forma).
  pagamentos: z.array(pagamentoSchema).optional(),
  formaPagamento: z.string().optional().nullable(),
  contaBancariaId: z.string().optional().nullable(),
  // Data do recebimento/conclusão (YYYY-MM-DD) — o caixa confirma; vazio = hoje.
  dataRecebimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  // Venda à ordem marcada no caixa: estoque sai de outra empresa do grupo.
  estoqueOrigemEmpresaId: z.string().optional().nullable(),
  precoTransferencia: z.coerce.number().optional().nullable(),
  // Abatimento por crédito (vale) do cliente — o caixa cobre (total - crédito).
  creditoUsado: z.coerce.number().optional().nullable(),
  // Confirma a venda mesmo deixando o estoque negativo (o front avisa e reenvia).
  permitirSaldoNegativo: z.boolean().optional(),
  // Caixa do PDV aberto neste aparelho (PdvTurno).
  pdvTurnoId: z.string().uuid().optional().nullable(),
  // Nota escolhida pelo caixa (PDV). A emissão é do módulo Fiscal.
  documentoFiscal: z.enum(["INTERNO", "NFCE", "NFE"]).optional().nullable(),
});

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao("comercial", "pdv.caixa.inserir");
  if (!auth.ok) return auth.response;

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos" }, { status: 400 });
  }
  const { localEstoqueId, pagamentos: pagamentosIn, formaPagamento, contaBancariaId, dataRecebimento } = parsed.data;
  const origemBody = parsed.data.estoqueOrigemEmpresaId || null;
  const precoTransfBody = parsed.data.precoTransferencia != null && Number(parsed.data.precoTransferencia) > 0
    ? Number(parsed.data.precoTransferencia) : null;

  const pedido = await prisma.pedidoVenda.findUnique({
    where: { id: params.id },
    include: {
      itens: true,
      minutas: { where: { status: { not: "CANCELADA" } }, select: { id: true } },
    },
  });
  if (!pedido) return NextResponse.json({ error: "Pedido não encontrado" }, { status: 404 });

  if (!["ORCAMENTO", "CONFIRMADO"].includes(pedido.status)) {
    return NextResponse.json({ error: `Pedido ${pedido.status.toLowerCase()} não pode ser concluído no balcão.` }, { status: 422 });
  }
  if (pedido.intragrupo) {
    return NextResponse.json({ error: "Venda entre empresas do grupo segue o fluxo normal de confirmação e entrega." }, { status: 422 });
  }
  // Venda à ordem: o estoque sai de outra empresa do grupo. Pode já estar no
  // pedido ou ser marcada aqui no caixa (origemBody). A baixa normal é pulada;
  // os movimentos virtuais são gerados após o commit por gerarMovimentosTriangulares.
  let origemEfetiva = pedido.estoqueOrigemEmpresaId;
  if (origemBody && !pedido.estoqueOrigemEmpresaId) {
    if (origemBody === pedido.empresaId) {
      return NextResponse.json({ error: "A empresa de origem do estoque deve ser diferente da empresa da venda" }, { status: 400 });
    }
    // A origem pode ser qualquer empresa ativa do grupo, mesmo que o caixa não
    // tenha acesso a ela (venda à ordem). A baixa na origem usa prismaSemEscopo.
    const grupo = await empresasDoGrupo();
    if (!grupo.some((e) => e.id === origemBody)) {
      return NextResponse.json({ error: "Empresa de origem inválida" }, { status: 400 });
    }
    origemEfetiva = origemBody;
  }
  const triangular = !!origemEfetiva;
  // "Controle por minutas manuais": o caixa só RECEBE — não baixa estoque nem
  // cria minuta; o vendedor cria as minutas depois (controla o saldo a entregar).
  // "Cliente retirar tudo" (RETIRADA) segue baixando tudo na hora.
  // PDV: nada sai no caixa. Retirada (DEPOSITO, e o antigo AGORA) e ENTREGA viram
  // minutas PENDENTES; a baixa é na confirmação da retirada ou na saída do caminhão.
  const porSaida = !triangular && pedido.itens.some((i) => i.pdvSaida);
  const itensAgora = porSaida ? [] : pedido.itens;
  // Retirada: só o que o vendedor liberou vira minuta; o resto fica no saldo do pedido.
  const itensDeposito = porSaida ? pedido.itens.filter((i) => i.pdvSaida !== "ENTREGA").map((i) => ({ ...i, quantidade: i.pdvLiberar == null ? i.quantidade : i.pdvLiberar })).filter((i) => Number(i.quantidade) > 0) : [];
  const itensEntrega = porSaida ? pedido.itens.filter((i) => i.pdvSaida === "ENTREGA") : [];
  const entregaManual = !triangular && !porSaida && pedido.necessidadeEntrega === "ENTREGA";
  // Sem baixa imediata no caixa (à ordem usa a origem; manual usa minutas depois).
  const semBaixa = triangular || entregaManual;
  // O pedido não termina no caixa: ainda há material para sair depois.
  const ficaPendente = semBaixa || itensDeposito.length + itensEntrega.length > 0;
  const documentoFiscal = parsed.data.documentoFiscal ?? null;
  if (documentoFiscal === "NFE" && pedido.clienteId === CONSUMIDOR_FINAL_ID) {
    return NextResponse.json({ error: "NF-e exige cliente cadastrado. Use NFC-e ou escolha o cliente." }, { status: 422 });
  }

  if (pedido.minutas.length > 0) {
    return NextResponse.json({ error: "Este pedido já possui minutas — conclua pelo fluxo de entrega." }, { status: 422 });
  }
  if (pedido.itens.length === 0) {
    return NextResponse.json({ error: "Pedido sem itens." }, { status: 422 });
  }

  // À ordem e "minutas manuais": o caixa só RECEBE e o pedido permanece
  // CONFIRMADO. Como o status não vira CONCLUIDO, a trava por status dentro da
  // transação não impede reexecução — um novo clique no caixa receberia de novo,
  // DUPLICANDO a conta a receber. Bloqueia aqui se já há recebimento, mesmo
  // PARCIAL (parcial baixado de novo duplicaria o caixa da parte já paga).
  if (ficaPendente && parseFloat(pedido.valorTotal.toString()) > 0) {
    const jaRecebido = await prisma.contaReceber.count({
      where: { pedidoVendaId: pedido.id, status: { in: ["PAGA", "PARCIAL"] } },
    });
    const jaAbatido = await prisma.creditoClienteUso.count({ where: { pedidoVendaId: pedido.id } });
    if (jaRecebido > 0 || jaAbatido > 0) {
      return NextResponse.json(
        {
          error: triangular
            ? "Esta venda à ordem já foi recebida no caixa. A expedição é feita pela empresa de origem."
            : "Este pedido já foi recebido no caixa. Crie as minutas pelo fluxo de entrega.",
        },
        { status: 409 },
      );
    }
  }

  // Dia confirmado pelo caixa (ou hoje em horário de Brasília), gravado como
  // meia-noite UTC (padrão dos campos de data).
  const hojeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const hoje = new Date(`${dataRecebimento || hojeSP}T00:00:00.000Z`);
  const valorTotal = parseFloat(pedido.valorTotal.toString());

  // ── Normaliza as formas de pagamento ──────────────────────────────────────
  // Pagamento misto: usa a lista `pagamentos`; sem ela, cai no fluxo de 1 forma
  // (formaPagamento + contaBancariaId únicos pelo valor total).
  const round2 = (n: number) => Math.round(n * 100) / 100;
  // Crédito (vale) do cliente abatido nesta venda: o caixa cobre (total - crédito).
  const creditoUsado = Math.max(0, round2(Number(parsed.data.creditoUsado ?? 0)));
  const alvoCash = round2(Math.max(0, valorTotal - creditoUsado));
  const caixaPadrao = contaCaixaIdDaEmpresa(pedido.empresaId);
  // Traduz o sentinel "caixa-geral" do front para a conta Caixa em Dinheiro DA
  // EMPRESA (nunca hardcodar caixa-geral — cada empresa tem o seu caixa).
  const contaReal = (id: string | null | undefined) => (id && id !== "caixa-geral" ? id : caixaPadrao);

  // ── Cartão = troca de credor ──────────────────────────────────────────────
  // Linha com maquineta: o cliente é baixado NO ATO e a ADMINISTRADORA vira a
  // devedora — a conta efetiva é a da administradora (tipo CARTAO, razão 1.1.8)
  // e a taxa (valor × taxaPct do tipo crédito/débito) fica no título
  // (valorTaxa/taxaNaturezaId); o caixa entra pelo LÍQUIDO. Valida as
  // maquinetas informadas ANTES de montar as linhas.
  const formasInfo = await prisma.formaPagamento.findMany({ select: { nome: true, tipo: true } });
  const tipoDaForma = (nome: string) => formasInfo.find((f) => f.nome === nome)?.tipo ?? null;
  // Só entra como recebido o que é dinheiro no ato: boleto, permuta, "outros" e
  // forma fora do cadastro não baixam título aqui (incidente de 12/08).
  for (const p of pagamentosIn ?? []) {
    if (p.valor > 0 && !recebeNoAto(tipoDaForma(p.forma))) {
      return NextResponse.json({ error: MSG_FORMA_NAO_RECEBE(p.forma) }, { status: 422 });
    }
  }
  const maqIds = Array.from(new Set((pagamentosIn ?? []).map((p) => p.maquinetaId).filter((id): id is string => !!id)));
  const maquinetas = maqIds.length > 0
    ? await prisma.maquineta.findMany({
        where: { id: { in: maqIds } },
        select: {
          id: true, nome: true, ativo: true, empresaId: true,
          administradora: { select: { nome: true, ativo: true, contaBancariaId: true } },
          taxas: { select: { tipoForma: true, taxaPct: true } },
        },
      })
    : [];
  const maqDe = new Map(maquinetas.map((m) => [m.id, m]));
  for (const p of pagamentosIn ?? []) {
    if (!p.maquinetaId) continue;
    const tipo = tipoDaForma(p.forma);
    if (tipo !== "CARTAO_CREDITO" && tipo !== "CARTAO_DEBITO") {
      return NextResponse.json({ error: `Maquineta só se aplica a formas de cartão — "${p.forma}" não é cartão de crédito/débito.` }, { status: 422 });
    }
    const m = maqDe.get(p.maquinetaId);
    if (!m || !m.ativo || m.empresaId !== pedido.empresaId || m.administradora.ativo === false) {
      return NextResponse.json({ error: "Maquineta inválida ou inativa para a empresa da venda." }, { status: 422 });
    }
    if (!m.taxas.some((t) => t.tipoForma === tipo)) {
      return NextResponse.json({ error: `A maquineta "${m.nome}" não tem taxa cadastrada para ${tipo === "CARTAO_CREDITO" ? "cartão de crédito" : "cartão de débito"} — cadastre em Financeiro → Cartões.` }, { status: 422 });
    }
  }

  const linhas = (pagamentosIn && pagamentosIn.length > 0)
    ? pagamentosIn.map((p) => {
        const maq = p.maquinetaId ? maqDe.get(p.maquinetaId) : undefined;
        return {
          forma: p.forma,
          // Linha de cartão com maquineta: a conta é DERIVADA (administradora),
          // nunca escolhida pelo operador.
          contaBancariaId: maq ? maq.administradora.contaBancariaId : contaReal(p.contaBancariaId),
          valor: round2(p.valor),
          troco: !!p.troco,
          maquinetaId: maq ? p.maquinetaId! : null,
        };
      })
    : (alvoCash > 0 ? [{
        forma: (formaPagamento ?? pedido.formaPagamento ?? "À vista"),
        contaBancariaId: contaReal(contaBancariaId),
        valor: alvoCash,
        troco: false,
        maquinetaId: null as string | null,
      }] : []);

  // A conta de destino é da EMPRESA DA VENDA e está ativa. O id vem do
  // aparelho: confere aqui. Conta de maquininha (tipo CARTAO) vale: o Pix da
  // loja cai nela.
  {
    const ids = Array.from(new Set(linhas.filter((l) => l.valor > 0 && !l.maquinetaId).map((l) => l.contaBancariaId)));
    if (ids.length > 0) {
      const validas = await prisma.contaBancaria.findMany({
        where: { id: { in: ids }, empresaId: pedido.empresaId, ativo: true }, select: { id: true },
      });
      if (validas.length !== ids.length) {
        return NextResponse.json({ error: "A conta de destino do recebimento não é desta empresa ou está inativa. Escolha outra conta." }, { status: 422 });
      }
    }
  }

  // Guarda de roteamento: forma eletrônica (Pix, transferência…) não pode cair
  // em conta tipo CAIXA (dinheiro físico) — trava compartilhada em
  // src/lib/roteamento-conta.ts (só vale se a empresa tem banco cadastrado).
  // Linha de cartão COM maquineta fica de fora: a conta é derivada, não escolhida.
  if (linhas.length > 0) {
    const ruim = await formaEletronicaNoCaixa(
      prisma, pedido.empresaId,
      linhas.filter((l) => l.valor > 0 && !l.maquinetaId).map((l) => ({ forma: l.forma, contaBancariaId: l.contaBancariaId })),
    );
    if (ruim) {
      return NextResponse.json({ error: `A forma "${ruim.forma}" não pode ser recebida no Caixa em Dinheiro — selecione a conta bancária de destino.` }, { status: 422 });
    }
  }

  if (alvoCash > 0) {
    const somaPag = round2(linhas.reduce((s, l) => s + l.valor, 0));
    if (somaPag < alvoCash - 0.001) {
      return NextResponse.json({ error: `Pagamento insuficiente: faltam R$ ${round2(alvoCash - somaPag).toFixed(2)}.` }, { status: 422 });
    }
    // O excesso (troco) só pode sair das linhas de dinheiro (troco=true).
    const troco = round2(somaPag - alvoCash);
    const totalTroco = round2(linhas.filter((l) => l.troco).reduce((s, l) => s + l.valor, 0));
    if (troco > 0.001 && troco > totalTroco + 0.001) {
      return NextResponse.json({ error: "O troco excede o valor recebido em dinheiro." }, { status: 422 });
    }
    // Abate o troco da(s) linha(s) de dinheiro para o total recebido fechar
    // com o valor da venda (o troco devolvido não entra no caixa).
    let restanteTroco = troco;
    for (const l of linhas) {
      if (restanteTroco <= 0.001) break;
      if (!l.troco) continue;
      const abate = Math.min(l.valor, restanteTroco);
      l.valor = round2(l.valor - abate);
      restanteTroco = round2(restanteTroco - abate);
    }
  }
  // Linhas efetivas com valor > 0 (após abater troco), resumo das formas.
  const linhasReais = linhas.filter((l) => l.valor > 0.001);
  const formasResumo = [
    ...Array.from(new Set(linhasReais.map((l) => l.forma))),
    ...(creditoUsado > 0 ? ["Crédito"] : []),
  ].join(" + ") || (formaPagamento ?? pedido.formaPagamento ?? null);

  // Taxa da maquineta por linha de cartão (valor × taxaPct do tipo da forma,
  // arredondada a 2 casas): o LancamentoFinanceiro entra pelo LÍQUIDO na conta
  // da administradora; a taxa acumula no título (valorTaxa). Como líquido =
  // valor − taxa (exato), líquido + taxa fecham o bruto sem resíduo — qualquer
  // centavo de arredondamento fica na taxa, nunca no caixa.
  const taxaDaLinha = (l: { valor: number; forma: string; maquinetaId: string | null }) => {
    if (!l.maquinetaId) return 0;
    const m = maqDe.get(l.maquinetaId);
    const pct = Number(m?.taxas.find((t) => t.tipoForma === tipoDaForma(l.forma))?.taxaPct ?? 0);
    return round2((l.valor * pct) / 100);
  };
  const linhasComTaxa = linhasReais.map((l) => {
    const taxa = taxaDaLinha(l);
    return { ...l, taxa, liquido: round2(l.valor - taxa) };
  });
  const valorBruto = round2(linhasComTaxa.reduce((s, l) => s + l.valor, 0));
  const taxaTotal = round2(linhasComTaxa.reduce((s, l) => s + l.taxa, 0));
  // Natureza travada do sistema p/ a despesa de taxa (null se o seed não rodou
  // — o título ainda guarda o valorTaxa; o motor contábil trata a ausência).
  const naturezaTaxa = taxaTotal > 0 ? await naturezaSistema(null, pedido.empresaId, "taxa-cartao") : null;

  // Valida o crédito antes da transação (erro limpo).
  if (creditoUsado > 0) {
    if (creditoUsado > valorTotal + 0.001) {
      return NextResponse.json({ error: "O crédito abatido excede o valor da venda." }, { status: 422 });
    }
    const saldo = await saldoCreditoCliente(prisma, pedido.empresaId, pedido.clienteId);
    if (creditoUsado > saldo + 0.001) {
      return NextResponse.json({ error: `Crédito insuficiente do cliente (saldo R$ ${saldo.toFixed(2)}).` }, { status: 422 });
    }
  }

  // Numeração da empresa DONA do pedido (modo grupo pode operar outra empresa).
  const numeroMin = generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(pedido.empresaId, "MIN"));
  const pendentes: { tipo: "RETIRADA" | "ENTREGA"; itens: typeof pedido.itens; obs: string; numero: string }[] = [];
  for (const [tipo, itens, obs] of [
    ["RETIRADA", itensDeposito, "PDV — retirada (vale-retirada)"],
    ["ENTREGA", itensEntrega, "PDV — entrega"],
  ] as const) {
    if (itens.length) pendentes.push({ tipo, itens, obs, numero: generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(pedido.empresaId, "MIN")) });
  }
  const seqMov = await proximaSequenciaDaEmpresa(pedido.empresaId, "MOV");
  const movNumero = `MOV-${new Date().getFullYear()}-${String(seqMov).padStart(4, "0")}`;
  const numeroCR = valorTotal > 0
    ? generateDocNumber("CR", await proximaSequenciaDaEmpresa(pedido.empresaId, "CR"))
    : null;

  try {
    const resultado = await prisma.$transaction(async (tx) => {
      // Trava a conclusão: só UMA requisição move o pedido para CONCLUIDO.
      // Duplo clique no caixa não pode baixar estoque nem receber duas vezes.
      const claimed = await tx.pedidoVenda.updateMany({
        where: { id: params.id, status: { in: ["ORCAMENTO", "CONFIRMADO"] } },
        // data confirmada pelo caixa prevalece sobre a previsão do pedido; a
        // forma de pagamento confirmada fica carimbada no pedido (e no cupom)
        data: {
          // À ordem e "minutas manuais": o caixa só RECEBE; a venda fica
          // CONFIRMADA (à ordem: expedição na origem; manual: minutas depois).
          // "Cliente retirar tudo" conclui na hora.
          status: ficaPendente ? "CONFIRMADO" : "CONCLUIDO",
          dataEntrega: dataRecebimento ? hoje : (pedido.dataEntrega ?? hoje),
          ...(ficaPendente ? {} : { dataConclusao: hoje }),
          ...(documentoFiscal ? { documentoFiscal } : {}),
          ...(formasResumo ? { formaPagamento: formasResumo } : {}),
          ...(parsed.data.pdvTurnoId ? { pdvTurnoId: parsed.data.pdvTurnoId } : {}),
          // À ordem marcada no caixa: grava a origem (e preço de transferência)
          // p/ o pedido de entrega ser criado na origem (espelharEntregaTriangular).
          ...(origemBody && !pedido.estoqueOrigemEmpresaId
            ? { estoqueOrigemEmpresaId: origemEfetiva, precoTransferencia: precoTransfBody }
            : {}),
        },
      });
      if (claimed.count === 0) {
        throw new Error("CONFLITO: o pedido já foi concluído por outra operação — recarregue a página.");
      }
      // Entrega posterior: o pedido segue CONFIRMADO, então o claim acima não
      // barra um segundo clique. Com a linha travada por ele, reconfere aqui.
      if (ficaPendente) {
        const [pagos, abatidos] = await Promise.all([
          tx.contaReceber.count({ where: { pedidoVendaId: pedido.id, status: { in: ["PAGA", "PARCIAL"] } } }),
          tx.creditoClienteUso.count({ where: { pedidoVendaId: pedido.id } }),
        ]);
        if (pagos + abatidos > 0) throw new Error("CONFLITO: este pedido já foi recebido no caixa.");
      }

      // Sem baixa imediata (à ordem ou minutas manuais): não cria minuta aqui.
      // "Cliente retirar tudo": minuta de RETIRADA já ENTREGUE com baixa total.
      const minuta = semBaixa || itensAgora.length === 0 ? null : await tx.minuta.create({
        data: {
          numero: numeroMin,
          empresaId: pedido.empresaId,
          pedidoVendaId: pedido.id,
          localEstoqueId,
          tipo: "RETIRADA",
          status: "ENTREGUE",
          dataEntrega: hoje,
          observacoes: "Venda balcão — retirada na loja",
          itens: {
            create: itensAgora.map((it) => ({
              empresaId: pedido.empresaId,
              pedidoVendaItemId: it.id,
              itemId: it.itemId,
              quantidade: it.quantidade,
            })),
          },
        },
      });

      // Pula a baixa normal quando à ordem (movimentos virtuais pós-commit) ou
      // "minutas manuais" (a baixa virá nas minutas criadas depois).
      if (minuta) {
        const lote = await tx.loteMovimentacao.create({
          data: {
            empresaId: pedido.empresaId,
            numero: movNumero,
            tipo: "SAIDA",
            documento: minuta!.numero,
            observacoes: `Venda balcão ${pedido.numero} — minuta ${minuta!.numero}`,
          },
        });

        // Baixa UNIFICADA (src/lib/baixa-estoque.ts): cada item sai do SEU local
        // (categoria/saldo, retirada como fallback), com hard block de saldo
        // negativo e movimentos SAIDA de decremento atômico.
        const descrs = await tx.item.findMany({
          where: { id: { in: itensAgora.map((i) => i.itemId) } },
          select: { id: true, descricao: true },
        });
        const descrDe = new Map(descrs.map((d) => [d.id, d.descricao]));
        await baixarEstoqueVenda(tx, {
          empresaId: pedido.empresaId,
          itens: itensAgora.map((item) => ({
            itemId: item.itemId,
            quantidade: parseFloat(item.quantidade.toString()),
            pedidoVendaItemId: item.id,
            descricao: descrDe.get(item.itemId) ?? null,
          })),
          fallbackLocalId: localEstoqueId,
          documento: minuta!.numero,
          observacoes: `Venda balcão — minuta ${minuta!.numero}`,
          loteId: lote.id,
          permitirSaldoNegativo: parsed.data.permitirSaldoNegativo === true,
        });
      }

      // Depósito e entrega: minutas PENDENTES (sem baixa). A saída do estoque
      // acontece na Expedição (PENDENTE → SAIU_PARA_ENTREGA), regra das minutas.
      const minutasPendentes: { id: string; numero: string; tipo: string }[] = [];
      for (const pm of pendentes) {
        minutasPendentes.push(await tx.minuta.create({
          data: {
            numero: pm.numero, empresaId: pedido.empresaId, pedidoVendaId: pedido.id, localEstoqueId,
            tipo: pm.tipo, status: "PENDENTE", observacoes: pm.obs,
            itens: { create: pm.itens.map((it) => ({ empresaId: pedido.empresaId, pedidoVendaItemId: it.id, itemId: it.itemId, quantidade: it.quantidade })) },
          },
          select: { id: true, numero: true, tipo: true },
        }));
      }

      // Recebimento à vista: o dinheiro entra na conta indicada. Se o pedido JÁ
      // tem título(s) em aberto (gerado na confirmação), eles são RECEBIDOS
      // (baixados) — não cria outro. Senão, cria uma conta já PAGA.
      // Cartão = troca de credor: o título é baixado pelo BRUTO (cliente
      // zerado no ato); a taxa acumula em valorTaxa e o caixa entra pelo
      // LÍQUIDO na conta da administradora, com maquinetaId.
      let conta: { id: string; numero: string } | null = null;
      if (valorTotal > 0) {
        const abertos = await tx.contaReceber.findMany({
          where: { pedidoVendaId: pedido.id, status: { in: ["ABERTA", "PARCIAL", "VENCIDA"] } },
          orderBy: [{ parcelaNumero: "asc" }, { dataVencimento: "asc" }],
          select: { id: true, numero: true, valorOriginal: true, valorPago: true },
        });
        if (abertos.length > 0) {
          // Títulos pré-gerados: baixa APENAS O SALDO de cada um (valorOriginal −
          // valorPago). Um título PARCIAL não pode ter o valorPago sobrescrito nem
          // o caixa distribuído pelo valor cheio — senão a parte já recebida é
          // lançada em dobro no caixa.
          const saldoDe = (ab: (typeof abertos)[number]) =>
            round2(parseFloat(ab.valorOriginal.toString()) - parseFloat(ab.valorPago.toString()));
          for (const ab of abertos) {
            const saldoAb = saldoDe(ab);
            if (saldoAb <= 0.001) continue;
            await tx.contaReceber.update({
              where: { id: ab.id },
              data: { valorPago: { increment: saldoAb }, dataPagamento: hoje, status: "PAGA", formaPagamento: formasResumo },
            });
          }
          conta = { id: abertos[0].id, numero: abertos[0].numero };
          // Distribui o recebimento POR PARCELA: cada título ganha lançamento(s) de
          // caixa pelo seu SALDO — NUNCA concentra o total na 1ª parcela (senão o
          // caixa e a contabilidade por título saem divergentes). Preenche cada CR
          // com as linhas de pagamento em ordem (cobre pagamento misto).
          // Linha de cartão: a taxa é RATEADA proporcional ao valor coberto de
          // cada parcela (resíduo de centavo na última alocação da linha); o
          // lançamento de caixa sai pelo líquido (coberto − taxa rateada) e a
          // parcela acumula a taxa em valorTaxa.
          let li = 0;
          let restanteLinha = linhasComTaxa[0]?.valor ?? 0;
          let restanteTaxaLinha = linhasComTaxa[0]?.taxa ?? 0;
          for (const ab of abertos) {
            let restanteCR = saldoDe(ab);
            let taxaCR = 0;
            while (restanteCR > 0.001 && li < linhasComTaxa.length) {
              const linha = linhasComTaxa[li];
              const usar = round2(Math.min(restanteCR, restanteLinha));
              if (usar > 0.001) {
                // Última fatia da linha leva o resíduo da taxa; as anteriores,
                // a fração proporcional (limitada ao que resta da taxa).
                const ultimaFatia = usar >= restanteLinha - 0.001;
                const taxaAloc = linha.taxa > 0
                  ? (ultimaFatia
                      ? Math.max(0, restanteTaxaLinha)
                      : Math.min(round2((linha.taxa * usar) / linha.valor), Math.max(0, restanteTaxaLinha)))
                  : 0;
                const valorLF = round2(usar - taxaAloc);
                if (valorLF > 0.001) {
                  await tx.lancamentoFinanceiro.create({
                    data: {
                      empresaId: pedido.empresaId, tipo: "RECEITA",
                      descricao: `Recebimento — venda balcão${linhasComTaxa.length > 1 ? ` (${linha.forma})` : ""}`,
                      valor: valorLF, dataLancamento: hoje,
                      contaReceberId: ab.id, contaBancariaId: linha.contaBancariaId,
                      ...(linha.maquinetaId ? { maquinetaId: linha.maquinetaId } : {}),
                    },
                  });
                }
                taxaCR = round2(taxaCR + taxaAloc);
                restanteTaxaLinha = round2(restanteTaxaLinha - taxaAloc);
              }
              restanteCR = round2(restanteCR - usar);
              restanteLinha = round2(restanteLinha - usar);
              if (restanteLinha <= 0.001) {
                li++;
                restanteLinha = linhasComTaxa[li]?.valor ?? 0;
                restanteTaxaLinha = linhasComTaxa[li]?.taxa ?? 0;
              }
            }
            if (taxaCR > 0.001) {
              await tx.contaReceber.update({
                where: { id: ab.id },
                data: { valorTaxa: { increment: taxaCR }, ...(naturezaTaxa ? { taxaNaturezaId: naturezaTaxa.id } : {}) },
              });
            }
          }
        } else if (valorBruto > 0 && numeroCR) {
          // Venda nova: UMA conta a receber já PAGA pelo BRUTO (cliente zerado
          // no ato — no cartão, a administradora vira a devedora na conta
          // tipo CARTAO). Vencimento = data da venda.
          conta = await tx.contaReceber.create({
            data: {
              empresaId: pedido.empresaId, numero: numeroCR, clienteId: pedido.clienteId, pedidoVendaId: pedido.id,
              descricao: `Venda balcão ${pedido.numero}`, valorOriginal: valorBruto, valorPago: valorBruto,
              dataVencimento: hoje, dataPagamento: hoje, status: "PAGA", formaPagamento: formasResumo,
              ...(taxaTotal > 0 ? { valorTaxa: taxaTotal, taxaNaturezaId: naturezaTaxa?.id ?? null } : {}),
            },
            select: { id: true, numero: true },
          });
          for (const l of linhasComTaxa) {
            const valorLF = l.maquinetaId ? l.liquido : l.valor;
            if (valorLF <= 0.001) continue;
            await tx.lancamentoFinanceiro.create({
              data: {
                empresaId: pedido.empresaId,
                tipo: "RECEITA",
                descricao: `Recebimento — venda balcão${linhasComTaxa.length > 1 ? ` (${l.forma})` : ""}`,
                valor: valorLF,
                dataLancamento: hoje,
                contaReceberId: conta.id,
                contaBancariaId: l.contaBancariaId,
                ...(l.maquinetaId ? { maquinetaId: l.maquinetaId } : {}),
              },
            });
          }
        }
      }
      if (conta || creditoUsado > 0) {

        // Registra no pedido as formas REAIS recebidas, com a conta de destino
        // (ex.: PIX → Banco X), para o detalhe mostrar onde cada forma caiu.
        await tx.pedidoVendaPagamento.deleteMany({ where: { pedidoVendaId: pedido.id } });
        await tx.pedidoVendaPagamento.createMany({
          data: linhasReais.map((l, i) => ({
            pedidoVendaId: pedido.id,
            forma: l.forma,
            valor: l.valor,
            ordem: i,
            contaBancariaId: l.contaBancariaId,
          })),
        });

        // Crédito (vale) do cliente: debita o saldo (FIFO, claim atômico dentro
        // da transação) e registra a forma — sem lançamento de caixa (não é
        // entrada de dinheiro). Roda mesmo quando a venda foi 100% coberta pelo
        // vale (sem CR de caixa): senão o cliente manteria o crédito intacto.
        if (creditoUsado > 0) {
          await consumirCreditoCliente(tx, pedido.empresaId, pedido.clienteId, creditoUsado, pedido.id);
          await tx.pedidoVendaPagamento.create({
            data: { pedidoVendaId: pedido.id, forma: "Crédito do cliente", valor: creditoUsado, ordem: linhasReais.length },
          });
        }
      }

      await recomputarStatusPedido(tx, pedido.id);
      return { minuta, conta, minutasPendentes };
    });

    // Venda à ordem: cria o Pedido de Entrega na origem (Tramontin) — a baixa e
    // a expedição acontecem lá; a compra virtual + financeiro disparam quando a
    // origem entregar. O caixa apenas recebeu o pagamento (venda oficial).
    if (triangular) await espelharEntregaTriangular(pedido.id);

    // Dados de impressão do cupom (o PDV imprime direto da resposta).
    const pedidoImpresso = await prisma.pedidoVenda.findUnique({
      where: { id: params.id },
      include: {
        cliente: true,
        empresa: true,
        vendedor: { select: { nome: true } },
        itens: { include: { item: { include: { unidade: { select: { sigla: true } } } } } },
      },
    });

    // Contabiliza (best-effort, pós-commit) a(s) conta(s) a receber do pedido.
    await contabilizarPedidoVenda(params.id).catch(() => {});
    if (resultado.minuta?.id) {
      await contabilizarCmvMinuta(resultado.minuta.id).catch(() => {});
      await contabilizarReceitaMinuta(resultado.minuta.id).catch(() => {});
    }

    return NextResponse.json({
      data: {
        minutaId: resultado.minuta?.id ?? null,
        minutaNumero: resultado.minuta?.numero ?? null,
        contaNumero: resultado.conta?.numero ?? null,
        triangular,
        print: pedidoImpresso ? pedidoPrintData(pedidoImpresso) : null,
        // Vale-retirada: o cliente apresenta no depósito (itens DEPOSITO).
        vale: (() => {
          const m = resultado.minutasPendentes.find((x) => x.tipo === "RETIRADA");
          if (!m || !pedidoImpresso) return null;
          const p = pedidoPrintData({ ...pedidoImpresso, itens: pedidoImpresso.itens.filter((i) => i.pdvSaida === "DEPOSITO") });
          return { minutaNumero: m.numero, print: { ...p, observacoes: [`VALE-RETIRADA ${m.numero} — apresente no depósito`, p.observacoes].filter(Boolean).join("\n") } };
        })(),
        entregaMinuta: resultado.minutasPendentes.find((x) => x.tipo === "ENTREGA")?.numero ?? null,
      },
    }, { status: 201 });
  } catch (err) {
    if (err instanceof SaldoNegativoError) return respostaSaldoNegativo(err);
    const msg = err instanceof Error ? err.message : "Erro ao concluir venda balcão";
    if (msg.startsWith("CONFLITO:")) return NextResponse.json({ error: msg.replace("CONFLITO: ", "") }, { status: 409 });
    console.error("[POST /api/pedidos-venda/[id]/balcao]", err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
