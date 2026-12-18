// PDV › "Faturar a prazo": o pedido não passa pelo caixa. Confirma o pedido (o
// título nasce no Contas a Receber pela condição, via mudarStatusPedidoVenda).
// Os itens "Leva agora" saem na hora, como no caixa à vista: minuta de RETIRADA
// já ENTREGUE com baixa do estoque (o cliente leva o material junto).
// "Retira no depósito" e "Entrega" caem em Expedição › Itens pendentes, onde
// viram entrega e depois carga.
// Idempotente: reenvio do aparelho não confirma nem baixa de novo.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { mudarStatusPedidoVenda } from "@/lib/pedido-venda-status";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { generateSimpleDocNumber } from "@/lib/utils";
import { baixarEstoqueVenda } from "@/lib/baixa-estoque";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { contabilizarCmvMinuta, contabilizarReceitaMinuta } from "@/lib/contabilidade";

/** erro = não faturou. aviso = faturou, mas algo ficou para conferir. */
export type Faturado = { erro: string | null; aviso?: string | null };

export async function faturarPedidoPdv(pedidoVendaId: string, perfil: string | null | undefined): Promise<Faturado> {
  const pedido = await db.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: { status: true, necessidadePagamento: true, intragrupo: true },
  });
  if (!pedido || pedido.necessidadePagamento !== "A_PRAZO" || pedido.intragrupo) return { erro: null };
  if (pedido.status === "ORCAMENTO") {
    const r = await mudarStatusPedidoVenda({ pedidoVendaId, novoStatus: "CONFIRMADO", perfil });
    if (!r.ok) return { erro: r.error };
  } else if (!["CONFIRMADO", "EM_AGENDAMENTO"].includes(pedido.status)) {
    return { erro: null };
  }
  try {
    await saidaLevaAgora(pedidoVendaId);
    return { erro: null };
  } catch (e) {
    console.error("[pdv/faturar] saída do Leva agora", e);
    return {
      erro: null,
      aviso: `O pedido foi faturado, mas a saída dos itens "Leva agora" não foi registrada (${e instanceof Error ? e.message : "erro"}). Dê a saída em Expedição › Itens pendentes.`,
    };
  }
}

/**
 * Saída dos itens "Leva agora" de um pedido do PDV faturado: o que ainda não
 * está em minuta ativa vira uma minuta de RETIRADA já ENTREGUE com baixa. O
 * saldo pode ficar negativo (o material já saiu com o cliente), como no
 * recebimento do caixa do PDV.
 */
export async function saidaLevaAgora(pedidoVendaId: string): Promise<void> {
  const minuta = await db.$transaction(async (tx) => {
    // Trava o pedido: dois envios ao mesmo tempo não criam duas saídas.
    await tx.$executeRaw`SELECT id FROM "PedidoVenda" WHERE id = ${pedidoVendaId} FOR UPDATE`;
    const p = await tx.pedidoVenda.findUnique({
      where: { id: pedidoVendaId },
      select: {
        id: true, numero: true, empresaId: true, pdvChave: true, estoqueOrigemEmpresaId: true,
        itens: {
          where: { pdvSaida: "AGORA" },
          select: {
            id: true, itemId: true, quantidade: true, item: { select: { descricao: true } },
            minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true } },
          },
        },
      },
    });
    if (!p || !p.pdvChave || p.estoqueOrigemEmpresaId) return null;
    const faltam = p.itens
      .map((i) => ({ ...i, resta: Math.round((Number(i.quantidade) - i.minutaItens.reduce((s, m) => s + Number(m.quantidade), 0)) * 1000) / 1000 }))
      .filter((i) => i.resta > 0.0005);
    if (faltam.length === 0) return null;

    const numero = generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(p.empresaId, "MIN"));
    const seqMov = await proximaSequenciaDaEmpresa(p.empresaId, "MOV");
    const movNumero = `MOV-${new Date().getFullYear()}-${String(seqMov).padStart(4, "0")}`;
    const hojeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const hoje = new Date(`${hojeSP}T00:00:00.000Z`);

    const m = await tx.minuta.create({
      data: {
        numero, empresaId: p.empresaId, pedidoVendaId: p.id, tipo: "RETIRADA", status: "ENTREGUE", dataEntrega: hoje,
        observacoes: "Venda a prazo — o cliente levou na hora",
        itens: { create: faltam.map((i) => ({ empresaId: p.empresaId, pedidoVendaItemId: i.id, itemId: i.itemId, quantidade: i.resta })) },
      },
      select: { id: true, numero: true },
    });
    const lote = await tx.loteMovimentacao.create({
      data: { empresaId: p.empresaId, numero: movNumero, tipo: "SAIDA", documento: m.numero, observacoes: `Venda a prazo ${p.numero} — minuta ${m.numero}` },
    });
    await baixarEstoqueVenda(tx, {
      empresaId: p.empresaId,
      itens: faltam.map((i) => ({ itemId: i.itemId, quantidade: i.resta, pedidoVendaItemId: i.id, descricao: i.item.descricao })),
      fallbackLocalId: null,
      documento: m.numero,
      observacoes: `Venda a prazo — minuta ${m.numero}`,
      loteId: lote.id,
      permitirSaldoNegativo: true, // o material já saiu com o cliente
    });

    // Só havia "Leva agora": tudo saiu e o pedido conclui, como no caixa.
    const todos = await tx.pedidoVendaItem.findMany({
      where: { pedidoVendaId: p.id },
      select: { quantidade: true, minutaItens: { where: { minuta: { status: "ENTREGUE" } }, select: { quantidade: true } } },
    });
    if (todos.every((i) => i.minutaItens.reduce((s, x) => s + Number(x.quantidade), 0) >= Number(i.quantidade) - 0.0005)) {
      await tx.pedidoVenda.update({ where: { id: p.id }, data: { status: "CONCLUIDO", dataConclusao: hoje } });
    }
    await recomputarStatusPedido(tx, p.id);
    return m;
  });
  if (minuta) {
    await contabilizarCmvMinuta(minuta.id).catch(() => {});
    await contabilizarReceitaMinuta(minuta.id).catch(() => {});
  }
}
