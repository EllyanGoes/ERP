// Saída e entrega de uma minuta: a regra única de estoque, conclusão do pedido e
// contabilização, usada pela tela de minutas, pela Expedição do PDV e pelos apps do
// estoquista e do motorista. Saiu da rota PATCH /api/comercial/minutas/[id].
import { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import type { prisma } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { espelharEntregaMinuta } from "@/lib/intragrupo";
import { gerarCompraVirtualVendaOrdem } from "@/lib/venda-ordem";
import { recontabilizarMinuta, contabilizarPedidoVenda } from "@/lib/contabilidade";
import { resolverLocaisSaida } from "@/lib/local-saida";
import { baixarEstoqueVenda } from "@/lib/baixa-estoque";
import { faturarPedido } from "@/lib/contas-receber";

// Lançado dentro das transações quando outra requisição mexeu na minuta no meio
// do caminho (duplo clique, duas abas). Aborta a transação e vira HTTP 409.
export class ConflictError extends Error {}

export type MinutaParaMover = {
  id: string; numero: string; empresaId: string; localEstoqueId: string | null; pedidoVendaId: string;
  itens: { itemId: string; quantidade: Prisma.Decimal; pedidoVendaItemId: string; unidadeId: string | null }[];
  pedidoVenda?: { pedidoVendaOrigemId: string | null } | null;
};

/** O que darSaidaMinuta e concluirEntregaMinuta precisam ler. */
export const SELECT_MOVER = {
  id: true, numero: true, empresaId: true, localEstoqueId: true, pedidoVendaId: true,
  itens: { select: { itemId: true, quantidade: true, pedidoVendaItemId: true, unidadeId: true } },
  pedidoVenda: { select: { pedidoVendaOrigemId: true } },
} satisfies Prisma.MinutaSelect;

// ── Auto-conclusão do PedidoVenda ────────────────────────────────────────────
// Reavalia a conclusão do pedido a partir das minutas ENTREGUE. É BIDIRECIONAL:
//  • se TODOS os itens têm saldo zero (pedido ≤ entregue) → CONCLUIDO;
//  • se NÃO está mais tudo entregue e o pedido estava CONCLUIDO (conclusão
//    automática) → reverte para EM_AGENDAMENTO (ainda há saldo a entregar).
// Sempre recomputa statusEntrega/statusFinanceiro. Aceita tx ou prisma global —
// chamar quando uma minuta é entregue, EDITADA ou EXCLUÍDA (o saldo muda).
export async function checkAndConcludePedido(
  client: Prisma.TransactionClient | typeof prisma,
  pedidoVendaId: string,
) {
  try {
    const pedido = await client.pedidoVenda.findUnique({
      where: { id: pedidoVendaId },
      select: {
        id: true,
        status: true,
        estoqueOrigemEmpresaId: true,
        itens: {
          select: {
            id: true,
            quantidade: true,
            minutaItens: {
              where: { minuta: { status: "ENTREGUE" } },
              select: { quantidade: true },
            },
          },
        },
      },
    });

    if (!pedido) return;
    // Cancelado/orçamento não mexem; venda à ordem conclui pela compra virtual.
    if (pedido.status === "CANCELADO" || pedido.status === "ORCAMENTO") return;
    if (pedido.estoqueOrigemEmpresaId) { await recomputarStatusPedido(client, pedidoVendaId); return; }

    const todosEntregues = pedido.itens.length > 0 && pedido.itens.every((item) => {
      const qtdPedida   = parseFloat(item.quantidade.toString());
      const qtdEntregue = item.minutaItens.reduce((sum, mi) => sum + parseFloat(mi.quantidade.toString()), 0);
      return qtdEntregue >= qtdPedida;
    });

    if (todosEntregues) {
      if (pedido.status !== "CONCLUIDO") {
        const hojeSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
        const hoje = new Date(`${hojeSP}T00:00:00.000Z`);
        await client.pedidoVenda.update({ where: { id: pedidoVendaId }, data: { status: "CONCLUIDO", dataConclusao: hoje } });
        console.log(`[Minutas] PedidoVenda ${pedidoVendaId} concluído automaticamente.`);
      }
    } else if (pedido.status === "CONCLUIDO") {
      // Reverte a conclusão automática: editaram/excluíram minuta e há saldo a entregar.
      await client.pedidoVenda.update({ where: { id: pedidoVendaId }, data: { status: "EM_AGENDAMENTO", dataConclusao: null } });
      console.log(`[Minutas] PedidoVenda ${pedidoVendaId} reaberto (não está mais tudo entregue).`);
    }

    // Recomputa statusEntrega (PENDENTE/PARCIAL/ENTREGUE) e statusFinanceiro.
    await recomputarStatusPedido(client, pedidoVendaId);
  } catch (err) {
    // Não propaga — a conclusão do pedido é secundária, não deve derrubar o PATCH da minuta
    console.error("[checkAndConcludePedido]", err);
  }
}


/** PENDENTE → SAIU_PARA_ENTREGA com a baixa do estoque. Lança ConflictError ou SaldoNegativoError. */
export async function darSaidaMinuta(
  minuta: MinutaParaMover,
  opts: { permitirSaldoNegativo?: boolean; localEstoqueId?: string | null; updateData?: Record<string, unknown> } = {},
): Promise<void> {
  // Local agora é resolvido por item (categoria/saldo); o local da minuta é só
  // fallback. Pode ser null — só falha se algum item não tiver local resolvível.
  const localEstoqueId = opts.localEstoqueId || minuta.localEstoqueId || null;

  await db.$transaction(async (tx) => {
    // Trava a transição: só UMA requisição move PENDENTE→SAIU_PARA_ENTREGA.
    // Sem isso, duplo clique no "Marcar saída" baixava o estoque duas vezes.
    const claimed = await tx.minuta.updateMany({
      where: { id: minuta.id, status: "PENDENTE" },
      data:  { status: "SAIU_PARA_ENTREGA" },
    });
    if (claimed.count === 0) {
      throw new ConflictError("A minuta já saiu para entrega (ação duplicada?) — recarregue a página.");
    }

    // Multiempresa: o estoque movimentado é o da empresa DONA da minuta
    // (modo grupo permite operar minutas de outra empresa) — lote, número
    // e movimentações carimbados nela.
    const year = new Date().getFullYear();
    const seqMov = await proximaSequenciaDaEmpresa(minuta.empresaId, "MOV");
    const movNumero = `MOV-${year}-${String(seqMov).padStart(4, "0")}`;

    const lote = await tx.loteMovimentacao.create({
      data: {
        empresaId:   minuta.empresaId,
        numero:      movNumero,
        tipo:        "SAIDA",
        documento:   minuta.numero,
        observacoes: `Saída por minuta ${minuta.numero}`,
      },
    });

    // Pré-check do local de saída (mensagem amigável): cada item sai do SEU
    // local (categoria/saldo); o local da minuta é só fallback.
    const locaisPorItem = await resolverLocaisSaida(
      tx, minuta.empresaId, minuta.itens.map((i) => i.itemId), localEstoqueId,
    );
    const semLocal = minuta.itens.filter((i) => !(locaisPorItem.get(i.itemId) ?? localEstoqueId));
    if (semLocal.length > 0) {
      throw new ConflictError("Não foi possível determinar o local de saída de algum item (sem categoria/saldo). Cadastre o local do produto e tente de novo.");
    }

    // Baixa UNIFICADA: local por item + hard block de saldo negativo +
    // movimentos SAIDA com decremento atômico (src/lib/baixa-estoque.ts).
    const descrs = await tx.item.findMany({
      where: { id: { in: minuta.itens.map((i) => i.itemId) } },
      select: { id: true, descricao: true },
    });
    const descrDe = new Map(descrs.map((d) => [d.id, d.descricao]));
    await baixarEstoqueVenda(tx, {
      empresaId: minuta.empresaId,
      itens: minuta.itens.map((item) => ({
        itemId: item.itemId,
        quantidade: parseFloat(item.quantidade.toString()),
        pedidoVendaItemId: item.pedidoVendaItemId,
        unidadeId: item.unidadeId ?? null,
        descricao: descrDe.get(item.itemId) ?? null,
      })),
      fallbackLocalId: localEstoqueId,
      documento: minuta.numero,
      observacoes: `Saída por minuta ${minuta.numero}`,
      loteId: lote.id,
      permitirSaldoNegativo: opts.permitirSaldoNegativo === true,
    });

    // Update the minuta's localEstoqueId if it was provided in body
    await tx.minuta.update({
      where: { id: minuta.id },
      data:  { ...opts.updateData, localEstoqueId },
    });
  });
  await recontabilizarMinuta(minuta.id).catch(() => {});
}

/** → ENTREGUE, com a conclusão do pedido e a receita. false = já estava entregue. */
export async function concluirEntregaMinuta(minuta: MinutaParaMover, updateData: Record<string, unknown> = {}): Promise<boolean> {
  // CLAIM atômico: duplo clique não dispara os gatilhos pós-commit em dobro.
  const claimed = await db.minuta.updateMany({
    where: { id: minuta.id, status: { not: "ENTREGUE" } },
    data: { ...updateData, status: "ENTREGUE" } as Prisma.MinutaUpdateManyMutationInput,
  });
  if (claimed.count === 0) return false;
  await checkAndConcludePedido(db, minuta.pedidoVendaId);
  await espelharEntregaMinuta(minuta.id); // intragrupo: entrada na compradora
  // Venda à ordem: compra virtual + financeiro na empresa da venda.
  if (minuta.pedidoVenda?.pedidoVendaOrigemId) await gerarCompraVirtualVendaOrdem(minuta.id);
  // Rede de segurança do faturamento (o título nasce na CONFIRMAÇÃO).
  await faturarPedido(minuta.pedidoVendaId).catch((e) => console.error(`[Minutas] faturarPedido(${minuta.pedidoVendaId}) falhou:`, e));
  await contabilizarPedidoVenda(minuta.pedidoVendaId).catch(() => {});
  await recontabilizarMinuta(minuta.id).catch(() => {}); // receita na entrega (CPC 47)
  return true;
}
