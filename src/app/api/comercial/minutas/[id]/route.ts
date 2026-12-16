export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getUserModulos, hasModulo, requireModulo, requireModuloOuPermissao, temPermissao } from "@/lib/permissions";
import { minutaItensSchema } from "@/lib/validations/minuta";
import { recalcularSaldos } from "@/lib/estoque-saldos";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { espelharEntregaMinuta } from "@/lib/intragrupo";
import { gerarCompraVirtualVendaOrdem } from "@/lib/venda-ordem";
import { recontabilizarMinuta, apagarLancamentosContabeis, contabilizarPedidoVenda } from "@/lib/contabilidade";
import { resolverLocaisSaida } from "@/lib/local-saida";
import { baixarEstoqueVenda } from "@/lib/baixa-estoque";
import { assertSaldoNaoNegativo, SaldoNegativoError, respostaSaldoNegativo } from "@/lib/estoque-guard";
import { faturarPedido } from "@/lib/contas-receber";
import { salvarNaLixeira } from "@/lib/lixeira";

// Lançado dentro das transações quando outra requisição mexeu na minuta no meio
// do caminho (duplo clique, duas abas). Aborta a transação e vira HTTP 409.
class ConflictError extends Error {}

const MINUTA_INCLUDE = {
  pedidoVenda: {
    include: {
      cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
      // Venda à ordem: destinatário (cliente final) p/ o romaneio mostrar
      // adquirente (cliente) + destinatário.
      clienteFinal: { select: { id: true, razaoSocial: true, nomeFantasia: true } },
      itens: {
        include: {
          item: {
            select: {
              id: true, codigo: true, descricao: true,
              unidade: { select: { id: true, sigla: true, nome: true } },
              itemUnidades: {
                where: { isPrincipal: false },
                select: { id: true, fatorConversao: true, unidade: { select: { id: true, sigla: true, nome: true } } },
              },
            },
          },
          minutaItens: {
            where: { minuta: { status: { not: "CANCELADA" } } },
            select: { quantidade: true },
          },
        },
      },
    },
  },
  localEstoque: { select: { id: true, nome: true } },
  motorista:    { select: { id: true, nome: true } },
  itens: {
    include: {
      item: { select: { id: true, codigo: true, descricao: true } },
      unidade: { select: { id: true, sigla: true, nome: true } },
      pedidoVendaItem: { select: { id: true, quantidade: true } },
    },
  },
} as const;

// ── Auto-conclusão do PedidoVenda ────────────────────────────────────────────
// Reavalia a conclusão do pedido a partir das minutas ENTREGUE. É BIDIRECIONAL:
//  • se TODOS os itens têm saldo zero (pedido ≤ entregue) → CONCLUIDO;
//  • se NÃO está mais tudo entregue e o pedido estava CONCLUIDO (conclusão
//    automática) → reverte para EM_AGENDAMENTO (ainda há saldo a entregar).
// Sempre recomputa statusEntrega/statusFinanceiro. Aceita tx ou prisma global —
// chamar quando uma minuta é entregue, EDITADA ou EXCLUÍDA (o saldo muda).
async function checkAndConcludePedido(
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

// ── GET /api/comercial/minutas/[id] ──────────────────────────────────────────
export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("comercial");
  if (!auth.ok) return auth.response;

  try {
    const minuta = await prisma.minuta.findUnique({
      where: { id: params.id },
      include: MINUTA_INCLUDE,
    });
    if (!minuta) return NextResponse.json({ error: "Minuta não encontrada" }, { status: 404 });
    return NextResponse.json({ data: minuta });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Erro interno";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ── PATCH /api/comercial/minutas/[id] ────────────────────────────────────────
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  // Expedição do PDV (pdv.expedicao.editar) só dá saída: muda o status de
  // minuta de pedido do PDV. Editar itens, motorista etc. continua no Faturamento.
  const auth = await requireModuloOuPermissao("comercial", "pdv.expedicao.editar");
  if (!auth.ok) return auth.response;
  const soExpedicao = auth.session.perfil !== "ADMIN" && !hasModulo(await getUserModulos(auth.session.sub), "comercial");

  try {
    const body = await req.json();
    if (soExpedicao && (Object.keys(body ?? {}).some((k) => k !== "status") || !["SAIU_PARA_ENTREGA", "ENTREGUE"].includes(body?.status))) {
      return NextResponse.json({ error: "A Expedição do PDV só dá saída e confirma a entrega." }, { status: 403 });
    }

    const minuta = await prisma.minuta.findUnique({
      where: { id: params.id },
      include: {
        itens: true,
        localEstoque: { select: { id: true, nome: true } },
        pedidoVenda: { select: { estoqueOrigemEmpresaId: true, pedidoVendaOrigemId: true, pdvChave: true } },
      },
    });
    if (!minuta) return NextResponse.json({ error: "Minuta não encontrada" }, { status: 404 });
    if (soExpedicao && !minuta.pedidoVenda?.pdvChave) {
      return NextResponse.json({ error: "Esta minuta não é de um pedido do PDV." }, { status: 403 });
    }

    // Minuta de um PEDIDO DE ENTREGA de venda à ordem (Tramontin): faz a baixa
    // normal (real) e, ao ENTREGUE, dispara a compra virtual + financeiro na
    // empresa da venda e conclui a venda original — ver src/lib/venda-ordem.ts.
    const entregaAOrdem = !!minuta.pedidoVenda?.pedidoVendaOrigemId;

    // Editar uma minuta já ENTREGUE (entrega/retirada concluída) reconcilia
    // estoque já baixado — exige a permissão de EDIÇÃO de minutas (ADMIN passa
    // direto), não basta o acesso de leitura ao módulo.
    if (minuta.status === "ENTREGUE" && Array.isArray(body.itens) && auth.session.perfil !== "ADMIN") {
      const podeEditar = await temPermissao(auth.session.sub, "comercial.minutas.editar");
      if (!podeEditar) {
        return NextResponse.json({ error: "Você não tem permissão de edição de minutas." }, { status: 403 });
      }
    }

    const STATUS_VALIDOS = ["PENDENTE", "SAIU_PARA_ENTREGA", "ENTREGUE", "CANCELADA"] as const;
    const newStatus = body.status as (typeof STATUS_VALIDOS)[number] | undefined;
    if (newStatus !== undefined && !STATUS_VALIDOS.includes(newStatus)) {
      return NextResponse.json({ error: `Status inválido: ${newStatus}` }, { status: 400 });
    }

    // Validate status transitions
    // A tela de edição (que envia `itens`) define qualquer status livremente para
    // corrigir erros — o estoque é reconciliado adiante. As ações rápidas do detalhe
    // (que enviam só `status`) continuam presas ao fluxo PENDENTE→SAIU→ENTREGUE.
    if (newStatus && !Array.isArray(body.itens)) {
      const validTransitions: Record<string, string[]> = {
        PENDENTE:          ["SAIU_PARA_ENTREGA", "CANCELADA"],
        SAIU_PARA_ENTREGA: ["ENTREGUE"],
        ENTREGUE:          [],
        CANCELADA:         [],
      };
      const allowed = validTransitions[minuta.status] ?? [];
      if (!allowed.includes(newStatus)) {
        return NextResponse.json(
          { error: `Transição inválida: ${minuta.status} → ${newStatus}` },
          { status: 400 }
        );
      }
    }

    const updateData: Record<string, unknown> = {};
    if (body.motoristaId  !== undefined) updateData.motoristaId  = body.motoristaId  || null;
    if (body.placa        !== undefined) updateData.placa        = body.placa        || null;
    if (body.dataEntrega  !== undefined) updateData.dataEntrega  = body.dataEntrega  ? new Date(body.dataEntrega) : null;
    if (body.localEstoqueId !== undefined) updateData.localEstoqueId = body.localEstoqueId || null;
    if (body.observacoes  !== undefined) updateData.observacoes  = body.observacoes  || null;
    if (body.numeroFisico !== undefined) updateData.numeroFisico = body.numeroFisico || null;
    if (body.tipo === "ENTREGA" || body.tipo === "RETIRADA") updateData.tipo = body.tipo;
    if (newStatus)                        updateData.status       = newStatus;

    // ── SAIU_PARA_ENTREGA → gera SAÍDA no estoque ─────────────────────────────
    // Apenas a ação rápida do detalhe (só `status`). Pela tela de edição (com `itens`)
    // a saída é tratada na reconciliação abaixo, evitando baixa em dobro.
    if (newStatus === "SAIU_PARA_ENTREGA" && !Array.isArray(body.itens)) {
      // Local agora é resolvido por item (categoria/saldo); o local da minuta é só
      // fallback. Pode ser null — só falha se algum item não tiver local resolvível.
      const localEstoqueId = body.localEstoqueId || minuta.localEstoqueId || null;

      await prisma.$transaction(async (tx) => {
        // Trava a transição: só UMA requisição move PENDENTE→SAIU_PARA_ENTREGA.
        // Sem isso, duplo clique no "Marcar saída" baixava o estoque duas vezes.
        const claimed = await tx.minuta.updateMany({
          where: { id: params.id, status: "PENDENTE" },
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
          permitirSaldoNegativo: body.permitirSaldoNegativo === true,
        });

        // Update the minuta's localEstoqueId if it was provided in body
        await tx.minuta.update({
          where: { id: params.id },
          data:  { ...updateData, localEstoqueId },
        });
      });

      const updated = await prisma.minuta.findUnique({
        where: { id: params.id },
        include: MINUTA_INCLUDE,
      });
      await recontabilizarMinuta(params.id).catch(() => {});
      return NextResponse.json({ data: updated });
    }

    // ── Edição completa pela tela de edição (itens + logística + status) ─────
    // Envia sempre `itens`. Como a minuta pode trocar de quantidades, local e status,
    // a reconciliação abaixo devolve o que estava baixado e baixa o novo conforme o
    // status efetivo — tudo por saldo líquido (item + local) p/ gerar o mínimo de movimentos.
    if (Array.isArray(body.itens)) {
      // Valida o que vira movimentação de estoque (ids e quantidades dos itens).
      const parsedItens = minutaItensSchema.safeParse(body.itens);
      if (!parsedItens.success) {
        return NextResponse.json({ error: "Itens inválidos", details: parsedItens.error.flatten() }, { status: 400 });
      }
      const novosItens = parsedItens.data;

      // Edição liberada para qualquer usuário, inclusive em minutas finalizadas
      // (entregue/cancelada): o estoque é reconciliado pelo delta logo abaixo.

      const oldLocal = minuta.localEstoqueId;
      const newLocal = body.localEstoqueId !== undefined ? (body.localEstoqueId || null) : oldLocal;

      // Status efetivo depois da edição (a tela pode alterá-lo livremente).
      const effectiveStatus = newStatus ?? minuta.status;

      // Sobre-entrega SERVER-SIDE: a quantidade de cada item não pode exceder o
      // PENDENTE do pedido (pedida − comprometido nas OUTRAS minutas ativas).
      // Cancelada não compromete saldo, então só valida quando continua ativa.
      if (effectiveStatus !== "CANCELADA") {
        const EPS = 1e-6;
        const pedidoItens = await prisma.pedidoVendaItem.findMany({
          where: { pedidoVendaId: minuta.pedidoVendaId },
          select: {
            id: true, quantidade: true,
            item: { select: { descricao: true } },
            minutaItens: {
              where: { minuta: { status: { not: "CANCELADA" }, id: { not: params.id } } },
              select: { quantidade: true },
            },
          },
        });
        const porPvi = new Map(pedidoItens.map((i) => [i.id, {
          descricao: i.item.descricao,
          pendente: Number(i.quantidade) - i.minutaItens.reduce((s, mi) => s + Number(mi.quantidade), 0),
        }]));
        const pedidaPorPvi = new Map<string, number>();
        for (const it of novosItens) {
          pedidaPorPvi.set(it.pedidoVendaItemId, (pedidaPorPvi.get(it.pedidoVendaItemId) ?? 0) + Number(it.quantidade));
        }
        const excessos: string[] = [];
        for (const [pviId, qtd] of Array.from(pedidaPorPvi)) {
          const alvo = porPvi.get(pviId);
          if (!alvo) return NextResponse.json({ error: "Item não pertence ao pedido de venda." }, { status: 422 });
          if (qtd > alvo.pendente + EPS) excessos.push(`${alvo.descricao} (pendente ${alvo.pendente}, minuta ${qtd})`);
        }
        if (excessos.length > 0) {
          return NextResponse.json(
            { error: `Quantidade maior que o saldo pendente de entrega: ${excessos.join("; ")}.` },
            { status: 422 },
          );
        }
      }

      // O estoque fica "baixado" quando a minuta está em SAIU_PARA_ENTREGA ou ENTREGUE.
      // A reconciliação abaixo reverte as movimentações atuais da minuta e reaplica
      // a saída conforme o status efetivo (newOut), atualizando as linhas no lugar
      // (sem lançar "Ajuste"). Saiu/Entregue → baixa; Pendente/Cancelada → devolve.
      // Local agora é resolvido por item (categoria/saldo); newLocal é só fallback
      // e pode ser null. A validação de "sem local" é por item, no passo 2.
      const newOut = effectiveStatus === "SAIU_PARA_ENTREGA" || effectiveStatus === "ENTREGUE";

      // Estado desejado de SAÍDA por item (no local efetivo), somando linhas do mesmo item.
      const desejado = new Map<string, { itemId: string; qty: number; unidadeId: string | null; pedidoVendaItemId: string | null }>();
      if (newOut) {
        for (const it of novosItens) {
          const cur = desejado.get(it.itemId) ?? { itemId: it.itemId, qty: 0, unidadeId: it.unidadeId ?? null, pedidoVendaItemId: it.pedidoVendaItemId ?? null };
          cur.qty += Number(it.quantidade) || 0;
          if (!cur.unidadeId) cur.unidadeId = it.unidadeId ?? null;
          if (!cur.pedidoVendaItemId) cur.pedidoVendaItemId = it.pedidoVendaItemId ?? null;
          desejado.set(it.itemId, cur);
        }
      }

      await prisma.$transaction(async (tx) => {
        // Lock otimista: a reconciliação abaixo reverte e reaplica o efeito da
        // minuta no estoque a partir do snapshot lido FORA da transação. Se a
        // minuta mudou nesse meio tempo (outra aba/usuário), aborta com 409 em
        // vez de reconciliar sobre dados defasados.
        const claimed = await tx.minuta.updateMany({
          where: { id: params.id, updatedAt: minuta.updatedAt },
          data:  { status: effectiveStatus },
        });
        if (claimed.count === 0) {
          throw new ConflictError("A minuta foi alterada por outra pessoa enquanto você editava — recarregue e tente de novo.");
        }

        // Substitui os itens da minuta
        await tx.minutaItem.deleteMany({ where: { minutaId: params.id } });
        await tx.minutaItem.createMany({
          data: novosItens.map((it) => ({
            minutaId: params.id,
            pedidoVendaItemId: it.pedidoVendaItemId,
            itemId: it.itemId,
            quantidade: it.quantidade,
            quantidadeConvertida: it.quantidadeConvertida ?? null,
            unidadeId: it.unidadeId || null,
          })),
        });

        // ── Reconcilia o estoque ATUALIZANDO as movimentações da própria minuta ──
        // Em vez de lançar uma movimentação de "Ajuste", revertemos o efeito atual
        // da minuta no estoque e reescrevemos a saída com as quantidades novas,
        // reaproveitando a linha de saída de cada item (atualização no lugar). No
        // fim, o saldo corrido de cada (item + local) afetado é recalculado.
        const num = (d: unknown) => parseFloat(String(d));
        const existentes = await tx.movimentacaoEstoque.findMany({
          where: { documento: minuta.numero },
          select: { id: true, itemId: true, localEstoqueId: true, tipo: true, quantidade: true, saldoAntes: true, saldoDepois: true, loteId: true },
        });

        const afetados = new Set<string>(); // "itemId|localId" a recalcular
        const marca = (itemId: string, localId: string | null) => { if (localId) afetados.add(`${itemId}|${localId}`); };

        // 1) Reverte o efeito atual de cada movimentação da minuta no estoque e
        //    reaproveita 1 linha de SAÍDA por item que continua na minuta.
        const reusaveis = new Map<string, string>(); // itemId -> movimentacaoEstoque.id reaproveitada
        let saidaLoteId: string | null = existentes.find((m) => m.tipo === "SAIDA")?.loteId ?? null;

        for (const mv of existentes) {
          if (mv.localEstoqueId) {
            const efeito = mv.tipo === "ENTRADA" ? num(mv.quantidade) : mv.tipo === "SAIDA" ? -num(mv.quantidade) : num(mv.saldoDepois) - num(mv.saldoAntes);
            await tx.estoqueItem.updateMany({
              where: { itemId: mv.itemId, localEstoqueId: mv.localEstoqueId, clienteDonoId: null },
              data:  { quantidadeAtual: { decrement: efeito } },
            });
            marca(mv.itemId, mv.localEstoqueId);
          }
          const reaproveita = newOut && desejado.has(mv.itemId) && mv.tipo === "SAIDA" && !reusaveis.has(mv.itemId);
          if (reaproveita) {
            reusaveis.set(mv.itemId, mv.id);
          } else {
            await tx.movimentacaoEstoque.delete({ where: { id: mv.id } });
          }
        }

        // 2) Aplica a saída nova: baixa o estoque e grava/atualiza 1 movimentação por item.
        if (newOut) {
          // Cada item sai do SEU local (categoria/saldo); newLocal é só fallback.
          const locaisPorItem = await resolverLocaisSaida(
            tx, minuta.empresaId, Array.from(desejado.keys()), newLocal,
          );
          const semLocal = Array.from(desejado.values()).filter((d) => d.qty > 0 && !(locaisPorItem.get(d.itemId) ?? newLocal));
          if (semLocal.length > 0) {
            throw new ConflictError("Não foi possível determinar o local de saída de algum item (sem categoria/saldo). Cadastre o local do produto e tente de novo.");
          }
          const descrsEd = await tx.item.findMany({
            where: { id: { in: Array.from(desejado.keys()) } },
            select: { id: true, descricao: true },
          });
          const descrPorItem = new Map(descrsEd.map((x) => [x.id, x.descricao]));
          for (const d of Array.from(desejado.values())) {
            if (!(d.qty > 0)) continue;
            const loc = locaisPorItem.get(d.itemId) ?? newLocal;
            let estoque = await tx.estoqueItem.findFirst({ where: { empresaId: minuta.empresaId, itemId: d.itemId, localEstoqueId: loc, clienteDonoId: null } });
            if (!estoque) {
              estoque = await tx.estoqueItem.create({ data: { empresaId: minuta.empresaId, itemId: d.itemId, localEstoqueId: loc, quantidadeAtual: 0, quantidadeMin: 0, clienteDonoId: null } });
            }
            // Hard block de saldo negativo ANTES do delta negativo: o efeito
            // antigo da minuta já foi revertido acima, então o saldo lido aqui é
            // a base real — a saída nova não pode deixá-lo negativo (a menos que
            // o usuário autorize explicitamente via permitirSaldoNegativo).
            const saldoAtual = parseFloat(String(estoque.quantidadeAtual));
            if (body.permitirSaldoNegativo !== true) {
              assertSaldoNaoNegativo([{
                itemId: d.itemId,
                descricao: descrPorItem.get(d.itemId) ?? null,
                saldoAtual,
                saldoDepois: saldoAtual - d.qty,
              }]);
            }
            await tx.estoqueItem.update({ where: { id: estoque.id }, data: { quantidadeAtual: { decrement: d.qty } } });
            marca(d.itemId, loc);

            const reusedId = reusaveis.get(d.itemId);
            if (reusedId) {
              await tx.movimentacaoEstoque.update({
                where: { id: reusedId },
                data: {
                  localEstoqueId:    loc,
                  unidadeId:         d.unidadeId,
                  pedidoVendaItemId: d.pedidoVendaItemId,
                  tipo:              "SAIDA",
                  quantidade:        d.qty,
                  documento:         minuta.numero,
                  observacoes:       `Saída por minuta ${minuta.numero}`,
                },
              });
            } else {
              if (!saidaLoteId) {
                const year = new Date().getFullYear();
                const seqMov = await proximaSequenciaDaEmpresa(minuta.empresaId, "MOV");
                const lote = await tx.loteMovimentacao.create({ data: { empresaId: minuta.empresaId, numero: `MOV-${year}-${String(seqMov).padStart(4, "0")}`, tipo: "SAIDA", documento: minuta.numero, observacoes: `Saída por minuta ${minuta.numero}` } });
                saidaLoteId = lote.id;
              }
              await tx.movimentacaoEstoque.create({
                data: {
                  empresaId:         minuta.empresaId,
                  itemId:            d.itemId,
                  localEstoqueId:    loc,
                  unidadeId:         d.unidadeId,
                  pedidoVendaItemId: d.pedidoVendaItemId,
                  loteId:            saidaLoteId,
                  tipo:              "SAIDA",
                  quantidade:        d.qty,
                  saldoAntes:        0,
                  saldoDepois:       0,
                  documento:         minuta.numero,
                  observacoes:       `Saída por minuta ${minuta.numero}`,
                },
              });
            }
          }
        }

        // 3) Recalcula a cadeia de saldos de cada (item + local) afetado.
        for (const key of Array.from(afetados)) {
          const [itemId, localId] = key.split("|");
          await recalcularSaldos(tx, itemId, localId, null);
        }

        // Atualiza logística + local de estoque
        await tx.minuta.update({
          where: { id: params.id },
          data:  { ...updateData, localEstoqueId: newLocal },
        });
      });

      const updated = await prisma.minuta.findUnique({
        where: { id: params.id },
        include: MINUTA_INCLUDE,
      });

      // Se a minuta ficou (ou continuou) ENTREGUE, reavalia a conclusão do pedido.
      if (minuta.status === "ENTREGUE" || effectiveStatus === "ENTREGUE") {
        await checkAndConcludePedido(prisma, minuta.pedidoVendaId);
        await espelharEntregaMinuta(params.id); // intragrupo: entrada na compradora
        if (entregaAOrdem) await gerarCompraVirtualVendaOrdem(params.id); // venda à ordem: compra virtual + financeiro na empresa da venda
        // Rede de segurança do faturamento (o título nasce na CONFIRMAÇÃO):
        // garante o CR de pedidos confirmados antes da regra e contabiliza.
        await faturarPedido(minuta.pedidoVendaId).catch((e) =>
          console.error(`[Minutas] faturarPedido(${minuta.pedidoVendaId}) falhou:`, e));
        await contabilizarPedidoVenda(minuta.pedidoVendaId).catch(() => {});
      }

      await recontabilizarMinuta(params.id).catch(() => {});
      return NextResponse.json({ data: updated });
    }

    // ── All other updates (ENTREGUE, CANCELADA, metadata) ────────────────────
    // ENTREGUE pela ação rápida: CLAIM atômico — só UMA requisição move a minuta
    // para ENTREGUE. Sem isso, duplo clique/duas abas disparavam os gatilhos
    // pós-commit (compra virtual, intragrupo, faturamento) em dobro.
    if (newStatus === "ENTREGUE") {
      const claimed = await prisma.minuta.updateMany({
        where: { id: params.id, status: { not: "ENTREGUE" } },
        data:  updateData as Prisma.MinutaUpdateManyMutationInput,
      });
      if (claimed.count === 0) {
        return NextResponse.json(
          { error: "A minuta já foi marcada como entregue (ação duplicada?) — recarregue a página." },
          { status: 409 },
        );
      }
    } else {
      await prisma.minuta.update({ where: { id: params.id }, data: updateData });
    }
    const updated = await prisma.minuta.findUnique({
      where: { id: params.id },
      include: MINUTA_INCLUDE,
    });

    // ── Auto-conclusão do PedidoVenda quando Minuta vai para ENTREGUE ─────────
    if (newStatus === "ENTREGUE") {
      await checkAndConcludePedido(prisma, minuta.pedidoVendaId);
      await espelharEntregaMinuta(params.id); // intragrupo: entrada na compradora
      if (entregaAOrdem) await gerarCompraVirtualVendaOrdem(params.id); // venda à ordem: compra virtual + financeiro na empresa da venda
      // Rede de segurança do faturamento (o título nasce na CONFIRMAÇÃO):
      // garante o CR de pedidos confirmados antes da regra e contabiliza.
      await faturarPedido(minuta.pedidoVendaId).catch((e) =>
        console.error(`[Minutas] faturarPedido(${minuta.pedidoVendaId}) falhou:`, e));
      await contabilizarPedidoVenda(minuta.pedidoVendaId).catch(() => {});
      // Receita na entrega (CPC 47): a ação rápida também reconhece. Antes só a
      // tela de edição e o caixa faziam, e a minuta entregue ficava sem receita.
      await recontabilizarMinuta(params.id).catch(() => {});
    } else if (minuta.status === "ENTREGUE" && newStatus) {
      // Saiu de ENTREGUE (ex.: cancelada) → o saldo entregue mudou: reavalia o
      // pedido (pode reverter de Concluído para Em Agendamento).
      await checkAndConcludePedido(prisma, minuta.pedidoVendaId);
    }

    return NextResponse.json({ data: updated });
  } catch (err: unknown) {
    if (err instanceof SaldoNegativoError) return respostaSaldoNegativo(err);
    if (err instanceof ConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : "Erro interno";
    console.error("[PATCH /api/comercial/minutas/[id]]", err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ── DELETE /api/comercial/minutas/[id] ───────────────────────────────────────
// Exclui a minuta. Minutas que já saíram/entregaram movimentaram estoque —
// excluí-las exige ADMIN e ESTORNA a saída (devolve o estoque). PENDENTE (sem
// movimentação) continua excluível por qualquer usuário.
export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("comercial");
  if (!auth.ok) return auth.response;

  try {
    const minuta = await prisma.minuta.findUnique({
      where: { id: params.id },
      select: { id: true, numero: true, status: true, pedidoVendaId: true, empresaId: true },
    });
    if (!minuta) return NextResponse.json({ error: "Minuta não encontrada" }, { status: 404 });

    if (minuta.status !== "PENDENTE" && auth.session.perfil !== "ADMIN") {
      return NextResponse.json(
        { error: "Apenas administradores podem excluir minutas que já saíram ou foram entregues." },
        { status: 403 },
      );
    }

    await prisma.$transaction(async (tx) => {
      const num = (d: unknown) => parseFloat(String(d));

      // 0) Snapshot na LIXEIRA (com os dados ainda vivos) — permite restaurar
      // uma exclusão acidental em /admin/lixeira (caso MIN-0201).
      const cheia = await tx.minuta.findUnique({
        where: { id: params.id },
        include: {
          itens: true,
          pedidoVenda: { select: { numero: true, cliente: { select: { razaoSocial: true } } } },
        },
      });
      if (cheia) {
        const { pedidoVenda: pv, ...minutaSnap } = cheia;
        await salvarNaLixeira(tx, {
          empresaId: minuta.empresaId,
          tipo: "MINUTA",
          origemId: minuta.id,
          numero: minuta.numero,
          descricao: `${cheia.status}${pv?.numero ? ` · Pedido ${pv.numero}` : ""}${pv?.cliente?.razaoSocial ? ` · ${pv.cliente.razaoSocial}` : ""} · ${cheia.itens.length} item(ns)`,
          snapshot: minutaSnap,
          apagadoPor: auth.session.nome,
        });
      }

      // 1) Estorna no estoque o efeito das movimentações da minuta e as remove.
      const movs = await tx.movimentacaoEstoque.findMany({
        where: { documento: minuta.numero },
        select: { id: true, itemId: true, localEstoqueId: true, tipo: true, quantidade: true, saldoAntes: true, saldoDepois: true, loteId: true },
      });
      const afetados = new Set<string>(); // "itemId|localId" a recalcular
      const loteIds = new Set<string>();
      for (const mv of movs) {
        if (mv.localEstoqueId) {
          const efeito = mv.tipo === "ENTRADA" ? num(mv.quantidade) : mv.tipo === "SAIDA" ? -num(mv.quantidade) : num(mv.saldoDepois) - num(mv.saldoAntes);
          await tx.estoqueItem.updateMany({
            where: { itemId: mv.itemId, localEstoqueId: mv.localEstoqueId, clienteDonoId: null },
            data:  { quantidadeAtual: { decrement: efeito } },
          });
          afetados.add(`${mv.itemId}|${mv.localEstoqueId}`);
        }
        if (mv.loteId) loteIds.add(mv.loteId);
      }
      if (movs.length > 0) {
        await tx.movimentacaoEstoque.deleteMany({ where: { id: { in: movs.map((m) => m.id) } } });
      }

      // 2) Remove a minuta (MinutaItem sai em cascata).
      await tx.minuta.delete({ where: { id: params.id } });

      // 3) Remove os lotes que ficaram sem nenhuma movimentação.
      for (const loteId of Array.from(loteIds)) {
        const restante = await tx.movimentacaoEstoque.count({ where: { loteId } });
        if (restante === 0) await tx.loteMovimentacao.delete({ where: { id: loteId } });
      }

      // 4) Recalcula a cadeia de saldos de cada (item + local) afetado.
      for (const key of Array.from(afetados)) {
        const [itemId, localId] = key.split("|");
        await recalcularSaldos(tx, itemId, localId, null);
      }

      // 5) A entrega mudou → reavalia conclusão e recomputa os status do pedido
      //    (pode reverter de Concluído se a minuta excluída era a que fechava).
      if (minuta.pedidoVendaId) await checkAndConcludePedido(tx, minuta.pedidoVendaId);

      // 6) Reverte a contabilidade da entrega DENTRO da transação (atômico): CMV
      //    (ESTOQUE_SAIDA) e receita (RECEITA_ENTREGA), ambos com origem na minuta.
      //    Se falhar, a exclusão inteira faz rollback e não fica órfão no razão.
      await apagarLancamentosContabeis({
        empresaId: minuta.empresaId,
        origemTipo: { in: ["ESTOQUE_SAIDA", "RECEITA_ENTREGA"] },
        origemId: params.id,
      }, tx);
    });

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Erro interno";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
