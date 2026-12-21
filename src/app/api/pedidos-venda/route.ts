export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo, requireModuloOuPermissao } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { pedidoVendaSchema } from "@/lib/validations/pedido-venda";
import { generateSimpleDocNumber } from "@/lib/utils";
import { recalcPedidoValorTotal } from "@/lib/pedido-totais";
import { notifyPedidoVendaCriado } from "@/lib/notify-pedido-venda";
import { EMPRESA_PADRAO_ID, proximaSequenciaDaEmpresa, empresasDoGrupo } from "@/lib/empresa";
import { getSession } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  // A fila do caixa (?pdv=1) também abre para quem só tem o módulo PDV.
  const auth = searchParams.get("pdv") === "1"
    ? await requireModuloOuPermissao("comercial", "pdv.caixa.ver")
    : await requireModulo("comercial");
  if (!auth.ok) return auth.response;

  const q = searchParams.get("q") || "";
  const status = searchParams.get("status") || undefined;
  const pdv = searchParams.get("pdv") === "1";
  const page = parseInt(searchParams.get("page") || "1");
  const limit = Math.min(parseInt(searchParams.get("limit") || "50"), 1000);
  // Filtros server-side da listagem (a tela não carrega mais tudo no navegador)
  const statuses = (searchParams.get("statuses") || "").split(",").filter(Boolean);
  const statusOp = searchParams.get("statusOp") === "is_not" ? "is_not" : "is";
  const dataDe = searchParams.get("dataDe") || "";
  const dataAte = searchParams.get("dataAte") || "";
  const semOrcamento = searchParams.get("semOrcamento") === "1";
  const aOrdem = searchParams.get("aOrdem") === "1";
  const sort = searchParams.get("sort") || "";
  const comResumo = searchParams.get("resumo") === "1";

  const where: Record<string, unknown> = {
    AND: [
      q ? {
        OR: [
          { numero: { contains: q, mode: "insensitive" } },
          { numeroOrcamento: { contains: q, mode: "insensitive" } },
          { pdvNumero: { contains: q, mode: "insensitive" } },
          { cliente: { razaoSocial: { contains: q, mode: "insensitive" } } },
          { cliente: { nomeFantasia: { contains: q, mode: "insensitive" } } },
          { minutas: { some: { numeroFisico: { contains: q, mode: "insensitive" } } } },
        ],
      } : {},
      status ? { status } : {},
      statuses.length > 0 ? { status: statusOp === "is" ? { in: statuses } : { notIn: statuses } } : {},
      dataDe ? { dataEmissao: { gte: new Date(`${dataDe}T00:00:00Z`) } } : {},
      dataAte ? { dataEmissao: { lte: new Date(`${dataAte}T23:59:59.999Z`) } } : {},
      semOrcamento ? { OR: [{ numeroOrcamento: null }, { numeroOrcamento: "" }] } : {},
      aOrdem ? { OR: [{ estoqueOrigemEmpresaId: { not: null } }, { pedidoVendaOrigemId: { not: null } }] } : {},
      // Fila do PDV (caixa): pedidos abertos, sem minutas ativas (quem já tem
      // minuta segue o fluxo de entrega), fora do intragrupo e ainda NÃO
      // recebidos — um pedido "minutas manuais"/à ordem fica CONFIRMADO após
      // pagar, então excluímos quem já tem conta a receber PAGA p/ não reaparecer.
      pdv ? {
        status: { in: ["ORCAMENTO", "CONFIRMADO"] },
        intragrupo: false,
        minutas: { none: { status: { not: "CANCELADA" } } },
        contasReceber: { none: { status: "PAGA" } },
        creditosUsados: { none: {} }, // pago só com crédito do cliente: sem título
      } : {},
    ],
  };

  // Ordenação server-side (mesmas chaves da tela); padrão: mais recente.
  const orderBy: Record<string, "asc" | "desc"> =
    sort === "numero_asc" ? { numero: "asc" } :
    sort === "numero_desc" ? { numero: "desc" } :
    sort === "dataEmissao_asc" ? { dataEmissao: "asc" } :
    sort === "dataEmissao_desc" ? { dataEmissao: "desc" } :
    sort === "total_asc" ? { valorTotal: "asc" } :
    sort === "total_desc" ? { valorTotal: "desc" } :
    { createdAt: "desc" };

  const [data, total] = await Promise.all([
    prisma.pedidoVenda.findMany({
      where,
      include: {
        cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
        vendedor: { select: { id: true, nome: true } },
        minutas: { select: { numeroFisico: true } },
        // Venda à ordem (triangular): estoque sai de outra empresa do grupo.
        estoqueOrigemEmpresa: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
        // Pedido de ENTREGA à ordem (lado da matriz): aponta p/ a venda de origem.
        pedidoVendaOrigem: { select: { id: true, numero: true, empresa: { select: { id: true, razaoSocial: true, nomeFantasia: true } } } },
        _count: { select: { minutas: true } },
      },
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.pedidoVenda.count({ where }),
  ]);

  // Resumo do conjunto FILTRADO inteiro (não só a página): totais por status e
  // por dia de emissão — alimenta cabeçalhos de grupo e o total geral da tela.
  let resumo: { porStatus: { status: string; count: number; total: number }[]; porDia: { dia: string; count: number; total: number }[] } | undefined;
  if (comResumo) {
    const porStatus = await prisma.pedidoVenda.groupBy({
      by: ["status"], where, _count: { _all: true }, _sum: { valorTotal: true },
    });
    // Acumulado do dia = VENDAS: orçamento (não confirmado) e cancelado ficam
    // fora da contagem/soma — continuam listados nas linhas, só não acumulam.
    const porDiaRaw = await prisma.pedidoVenda.groupBy({
      by: ["dataEmissao"],
      where: { AND: [where, { status: { notIn: ["ORCAMENTO", "CANCELADO"] } }] },
      _count: { _all: true }, _sum: { valorTotal: true },
    });
    const porDia = new Map<string, { count: number; total: number }>();
    for (const g of porDiaRaw) {
      const dia = g.dataEmissao.toISOString().slice(0, 10);
      const cur = porDia.get(dia) ?? { count: 0, total: 0 };
      cur.count += g._count._all;
      cur.total += Number(g._sum.valorTotal ?? 0);
      porDia.set(dia, cur);
    }
    resumo = {
      porStatus: porStatus.map((g) => ({ status: g.status, count: g._count._all, total: Number(g._sum.valorTotal ?? 0) })),
      porDia: Array.from(porDia.entries()).map(([dia, v]) => ({ dia, ...v })),
    };
  }

  return NextResponse.json({ data, total, page, limit, resumo });
}

// Assinatura do conteúdo do pedido (itens+quantidades) p/ detectar duplicata exata.
function assinaturaItens(itens: { itemId: string; quantidade: unknown }[]): string {
  return itens.map((i) => `${i.itemId}:${Number(i.quantidade)}`).sort().join("|");
}
// Erro de negócio lançado de dentro da transação (rollback + resposta 409 tipada).
class PedidoDuplicadoError extends Error {
  constructor(public numero: string, public criadaEm: Date) { super("Pedido idêntico recém-criado"); }
}

export async function POST(req: NextRequest) {
  const auth = await requireModulo("comercial");
  if (!auth.ok) return auth.response;

  const body = await req.json();
  const parsed = pedidoVendaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
  }

  // Natureza financeira e condição de pagamento são obrigatórias na criação
  // (no schema ficam opcionais para não travar a edição de pedidos legados).
  if (!parsed.data.naturezaFinanceiraId) {
    return NextResponse.json({ error: "Natureza financeira é obrigatória" }, { status: 400 });
  }
  if (!parsed.data.condicaoPagamento) {
    return NextResponse.json({ error: "Condição de pagamento é obrigatória" }, { status: 400 });
  }

  const { itens, pagamentos, ...pedidoData } = parsed.data;

  // Comodato (saída) lançado junto com o pedido. Lido do corpo bruto porque o
  // schema do pedido descarta chaves desconhecidas. Entra no mesmo livro-razão
  // (MovimentacaoComodato) da tela /comodato, atualizando o saldo do cliente.
  const comodatoRaw: Array<Record<string, unknown>> = Array.isArray(body.comodato) ? body.comodato : [];
  const comodato = comodatoRaw
    .filter((c) => c && typeof c.itemId === "string" && c.itemId && Number(c.quantidade) > 0)
    .map((c) => ({
      itemId:        c.itemId as string,
      quantidade:    Number(c.quantidade),
      valorUnitario: c.valorUnitario != null ? Number(c.valorUnitario) : null,
      documento:     typeof c.documento === "string" && c.documento.trim() ? c.documento.trim() : null,
    }));

  // Multiempresa: a venda pode nascer para outra empresa do grupo (modo
  // grupo). Valida contra as empresas da sessão; numeração da empresa dona.
  const session = await getSession();
  const empresasPermitidas = session?.empresaIds ?? [];
  let empresaAlvo = session?.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  if (body.empresaId && body.empresaId !== empresaAlvo) {
    if (!empresasPermitidas.includes(body.empresaId)) {
      return NextResponse.json({ error: "Empresa não permitida para este usuário" }, { status: 403 });
    }
    empresaAlvo = body.empresaId;
  }

  // Venda à ordem (triangular): estoque sai de OUTRA empresa do grupo. Lido do
  // corpo bruto (o schema descarta chaves desconhecidas). A origem pode ser
  // QUALQUER empresa ativa do grupo — mesmo que o vendedor não tenha acesso a
  // ela (ex.: vendedor da Cimento aciona o estoque da Tramontin). A baixa na
  // origem roda com prismaSemEscopo na minuta.
  let estoqueOrigemEmpresaId: string | null = null;
  let precoTransferencia: number | null = null;
  if (body.estoqueOrigemEmpresaId) {
    if (body.estoqueOrigemEmpresaId === empresaAlvo) {
      return NextResponse.json({ error: "A empresa de origem do estoque deve ser diferente da empresa da venda" }, { status: 400 });
    }
    const grupo = await empresasDoGrupo();
    if (!grupo.some((e) => e.id === body.estoqueOrigemEmpresaId)) {
      return NextResponse.json({ error: "Empresa de origem inválida" }, { status: 400 });
    }
    estoqueOrigemEmpresaId = body.estoqueOrigemEmpresaId as string;
    precoTransferencia = body.precoTransferencia != null && Number(body.precoTransferencia) > 0
      ? Number(body.precoTransferencia)
      : null;
  }

  // Origem POR ITEM (sobrepõe a padrão): exige à ordem ativo (origem padrão
  // preenchida), empresa do grupo e diferente da empresa da venda.
  const origensLinha = Array.from(new Set(itens.map((i) => i.estoqueOrigemEmpresaId).filter((v): v is string => !!v)));
  if (origensLinha.length > 0) {
    if (!estoqueOrigemEmpresaId) {
      return NextResponse.json({ error: "Origem por item exige a origem padrão do pedido (venda à ordem ativa)" }, { status: 400 });
    }
    if (origensLinha.includes(empresaAlvo)) {
      return NextResponse.json({ error: "A empresa de origem de uma linha deve ser diferente da empresa da venda" }, { status: 400 });
    }
    const grupo = await empresasDoGrupo();
    if (origensLinha.some((o) => !grupo.some((e) => e.id === o))) {
      return NextResponse.json({ error: "Empresa de origem inválida em uma das linhas" }, { status: 400 });
    }
  }

  const numero = generateSimpleDocNumber("PV", await proximaSequenciaDaEmpresa(empresaAlvo, "PV"));

  // Totais SERVER-SIDE: o valorTotal de cada linha é recomputado de
  // qtd × preço − desconto (R$) — o total enviado pelo client é ignorado.
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const totalLinha = (i: { quantidade: number; precoUnitario: number; valorDesconto?: number | null }) =>
    Math.max(0, round2(i.quantidade * i.precoUnitario - (i.valorDesconto ?? 0)));

  let pedido;
  try {
    pedido = await prisma.$transaction(async (tx) => {

    // Serializa criações concorrentes do MESMO cliente: quem chegar segundo espera
    // o commit do primeiro e enxerga o pedido dele no guard de duplicidade abaixo.
    await tx.$queryRaw`SELECT id FROM "Cliente" WHERE id = ${pedidoData.clienteId} FOR UPDATE`;

    // Duplicata exata: mesma composição de itens/quantidades em pedido ativo do
    // mesmo cliente criado nos últimos 10 minutos → bloqueia (o front pode
    // reenviar com ignorarDuplicidade quando for venda repetida de verdade).
    if (body.ignorarDuplicidade !== true) {
      const desde = new Date(Date.now() - 10 * 60 * 1000);
      const recentes = await tx.pedidoVenda.findMany({
        where: {
          empresaId: empresaAlvo,
          clienteId: pedidoData.clienteId,
          status: { not: "CANCELADO" },
          createdAt: { gte: desde },
        },
        select: { numero: true, createdAt: true, itens: { select: { itemId: true, quantidade: true } } },
      });
      const nova = assinaturaItens(itens);
      const igual = recentes.find((p) => assinaturaItens(p.itens) === nova);
      if (igual) throw new PedidoDuplicadoError(igual.numero, igual.createdAt);
    }

    // Calculate totals (server-side, das linhas recomputadas)
    const valorProdutos = round2(itens.reduce((sum, i) => sum + totalLinha(i), 0));
    const valorTotal = round2(valorProdutos - (pedidoData.valorDesconto ?? 0) + (pedidoData.valorFrete ?? 0));

    const novoPedido = await tx.pedidoVenda.create({
      data: {
        ...pedidoData,
        numero,
        empresaId: empresaAlvo,
        // Necessidades do pedido (substituem a escolha de modalidade); modalidade
        // fica DERIVADA da entrega p/ os relatórios legados continuarem somando.
        necessidadePagamento: pedidoData.necessidadePagamento ?? "A_PRAZO",
        necessidadeEntrega:   pedidoData.necessidadeEntrega ?? "ENTREGA",
        modalidade: (pedidoData.necessidadeEntrega ?? "ENTREGA") === "RETIRADA" ? "BALCAO" : "AGENDADA",
        estoqueOrigemEmpresaId,
        precoTransferencia,
        valorProdutos,
        valorTotal,
        dataEmissao: pedidoData.dataEmissao ? new Date(pedidoData.dataEmissao) : new Date(),
        dataEntrega: pedidoData.dataEntrega ? new Date(pedidoData.dataEntrega) : null,
        itens: {
          create: itens.map((item) => ({
            itemId:        item.itemId,
            quantidade:    item.quantidade,
            precoUnitario: item.precoUnitario,
            precoTransferencia: estoqueOrigemEmpresaId && item.precoTransferencia != null && Number(item.precoTransferencia) > 0
              ? Number(item.precoTransferencia) : null,
            // Origem por linha (venda à ordem): sobrepõe a origem padrão do pedido.
            estoqueOrigemEmpresaId: estoqueOrigemEmpresaId ? (item.estoqueOrigemEmpresaId ?? null) : null,
            descontoPct:   item.descontoPct   ?? 0,
            valorDesconto: item.valorDesconto ?? 0,
            desconto:      item.desconto      ?? 0,
            // Recomputado no server — nunca o total do client.
            valorTotal:    totalLinha(item),
          })),
        },
        ...(pagamentos && pagamentos.length > 0
          ? { pagamentos: { create: pagamentos.map((p, i) => ({ forma: p.forma, valor: p.valor, ordem: i })) } }
          : {}),
      },
      include: {
        cliente: true,
        empresa: { select: { razaoSocial: true, nomeFantasia: true } },
        itens: { include: { item: true } },
      },
    });

    // Movimentações de comodato (SAÍDA) amarradas ao pedido recém-criado.
    if (comodato.length > 0) {
      const dataMov = pedidoData.dataEmissao ? new Date(pedidoData.dataEmissao) : new Date();
      // valorUnitario é obrigatório; quando não informado, usa o preço de venda do item.
      const semValor = comodato.filter((c) => c.valorUnitario == null).map((c) => c.itemId);
      const precos = semValor.length
        ? await tx.item.findMany({ where: { id: { in: semValor } }, select: { id: true, precoVenda: true } })
        : [];
      const precoMap = new Map(precos.map((p) => [p.id, Number(p.precoVenda)]));

      await tx.movimentacaoComodato.createMany({
        data: comodato.map((c) => ({
          clienteId:     pedidoData.clienteId,
          itemId:        c.itemId,
          tipo:          "SAIDA" as const,
          quantidade:    c.quantidade,
          valorUnitario: c.valorUnitario ?? precoMap.get(c.itemId) ?? 0,
          origem:        "AUTOMATICO" as const,
          pedidoVendaId: novoPedido.id,
          data:          dataMov,
          documento:     c.documento,
        })),
      });

      // O comodato entra no total do pedido → recalcula valorTotal já com a saída.
      await recalcPedidoValorTotal(tx, novoPedido.id);
    }

    return novoPedido;
    });
  } catch (err: unknown) {
    if (err instanceof PedidoDuplicadoError) {
      const min = Math.max(1, Math.round((Date.now() - err.criadaEm.getTime()) / 60000));
      return NextResponse.json(
        {
          error: `Já existe o pedido ${err.numero}, idêntico (mesmos itens e quantidades) e do mesmo cliente, criado há ${min} min. Se for mesmo uma segunda venda igual, confirme a criação.`,
          duplicada: true,
          pedidoNumero: err.numero,
        },
        { status: 409 },
      );
    }
    throw err;
  }

  // Avisa o grupo do Telegram a cada novo pedido (não bloqueia em caso de erro).
  await notifyPedidoVendaCriado(pedido);

  return NextResponse.json({ data: pedido }, { status: 201 });
}
