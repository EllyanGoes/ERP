export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { salvarNaLixeira } from "@/lib/lixeira";
import { apagarLancamentosContabeis, recontabilizarConferencia } from "@/lib/contabilidade";
import { recomputarStatusFinanceiroCompra } from "@/lib/pedido-totais";
import { regerarGradeDocumento } from "@/lib/compras-regerar-grade";

// ROTA DE USO ÚNICO (01/12/2026) — NF 148.593 (FRW/PEMAZA, R$ 1.697,93, cartão
// de crédito) estava dividida em DUAS compras: PC-0439/DE-0366 (Motorcraft) e
// PC-0443/DE-0365 (Urania), com o desconto do pedido aplicado de novo sobre o
// preço da NF (títulos em 60% do valor). Unifica em PC-0439/DE-0366: move os
// itens (pedido e entrada) e o estoque, refaz o contábil da entrada, preenche a
// nota pelo XML e ajusta o contas a pagar para o total da NF. PC-0443 fica
// CANCELADO ("unificado") e a DE-0365 vazia vai para a lixeira. Idempotente.
// Remover após a execução.
const EMPRESA = "emp_tramontin";
const DE_DESTINO = "cmrkpub870001jv04lug5fs0a"; // DE-0366
const DE_ORIGEM = "cmrjo2rsu0001le04ik09xt72";  // DE-0365
const PC_DESTINO = "cmrj75fqd0001l704f03zbm82"; // PC-0439
const PC_ORIGEM = "cmrjgixu60001l5040zji439h";  // PC-0443
const NF = { numero: "148593", serie: "1", chave: "16260745882223000168550010001485931001485947", emissao: "2026-07-13", total: 1697.93, cnpj: "45882223000168" };
const PRECO_NF: Record<string, { unit: number; total: number }> = {
  cmqb7x3w7001aks04m5qqeok5: { unit: 28.72, total: 1148.82 }, // Motorcraft HD CI4 15W40 (40 L)
  cmqs9w2nb0001l404txjouwtl: { unit: 549.11, total: 549.11 }, // Urania 3000 CI4 15W40 (1 balde)
};

async function exigirAdmin() {
  const s = await getSession();
  if (!s || s.perfil !== "ADMIN") return { erro: NextResponse.json({ error: "Apenas administradores" }, { status: 403 }) };
  return { s };
}

async function estado() {
  const [destino, origem, pcO, titulos] = await Promise.all([
    db.conferenciaCompra.findUnique({ where: { id: DE_DESTINO }, select: { numero: true, numeroNF: true, chaveNFe: true, vrTotal: true, itens: { select: { vlrTotal: true, item: { select: { descricao: true } } } } } }),
    db.conferenciaCompra.findUnique({ where: { id: DE_ORIGEM }, select: { numero: true, itens: { select: { id: true } } } }),
    db.pedidoCompra.findUnique({ where: { id: PC_ORIGEM }, select: { numero: true, status: true } }),
    db.contaPagar.findMany({ where: { conferenciaId: { in: [DE_DESTINO, DE_ORIGEM] }, status: { not: "CANCELADA" } }, select: { numero: true, valorOriginal: true, valorPago: true, status: true, dataVencimento: true, conferenciaId: true } }),
  ]);
  return {
    destino, origemExiste: !!origem, pcOrigem: pcO,
    titulos: titulos.map((t) => ({ numero: t.numero, valor: Number(t.valorOriginal), pago: Number(t.valorPago), status: t.status, vencimento: t.dataVencimento?.toISOString().slice(0, 10) ?? null, de: t.conferenciaId === DE_DESTINO ? "DE-0366" : "DE-0365" })),
    somaTitulos: Math.round(titulos.reduce((s, t) => s + Number(t.valorOriginal), 0) * 100) / 100,
  };
}

export async function GET() {
  const a = await exigirAdmin();
  if (a.erro) return a.erro;
  return NextResponse.json({ data: await estado() });
}

export async function POST() {
  const a = await exigirAdmin();
  if (a.erro) return a.erro;
  const usuario = a.s!.nome;
  const passos: string[] = [];
  const cartao = await db.formaPagamento.findFirst({ where: { ativo: true, tipo: "CARTAO_CREDITO" }, select: { id: true } });

  const origem = await db.conferenciaCompra.findUnique({ where: { id: DE_ORIGEM }, include: { itens: true, contasPagar: true, pedido: { select: { numero: true } }, fornecedor: { select: { razaoSocial: true } } } });
  if (origem) {
    const pagos = origem.contasPagar.filter((t) => t.status !== "ABERTA" || Number(t.valorPago) > 0.005);
    if (pagos.length) return NextResponse.json({ error: `A DE-0365 tem título com pagamento (${pagos.map((t) => t.numero).join(", ")}) — unificação cancelada.` }, { status: 409 });
    await db.$transaction(async (tx) => {
      // Itens da entrada e do pedido → compra destino.
      await tx.conferenciaCompraItem.updateMany({ where: { conferenciaId: DE_ORIGEM }, data: { conferenciaId: DE_DESTINO } });
      await tx.movimentacaoEstoque.updateMany({ where: { empresaId: EMPRESA, documento: origem.numero }, data: { documento: "DE-0366" } });
      await tx.pedidoCompraItem.updateMany({ where: { pedidoId: PC_ORIGEM }, data: { pedidoId: PC_DESTINO } });
      // Títulos da DE-0365 (em aberto, sem pagamento) e o contábil da entrada dela.
      for (const t of origem.contasPagar) {
        await tx.contaPagarNatureza.deleteMany({ where: { contaPagarId: t.id } });
        await apagarLancamentosContabeis({ origemTipo: { in: ["COMPRA", "PAGAMENTO"] }, origemId: t.id }, tx);
        await tx.contaPagar.delete({ where: { id: t.id } });
      }
      await apagarLancamentosContabeis({ origemTipo: "ESTOQUE_ENTRADA", origemId: DE_ORIGEM }, tx);
      await salvarNaLixeira(tx, {
        empresaId: origem.empresaId, tipo: "CONFERENCIA_COMPRA", origemId: origem.id, numero: origem.numero,
        descricao: `Unificada na DE-0366 (NF 148.593) · Pedido ${origem.pedido?.numero ?? "—"} · ${origem.fornecedor?.razaoSocial ?? ""}`,
        snapshot: origem, apagadoPor: usuario,
      });
      await tx.conferenciaCompra.delete({ where: { id: DE_ORIGEM } });
      const pcO = await tx.pedidoCompra.findUnique({ where: { id: PC_ORIGEM }, select: { observacoes: true } });
      await tx.pedidoCompra.update({
        where: { id: PC_ORIGEM },
        data: { status: "CANCELADO", observacoes: `${pcO?.observacoes ? `${pcO.observacoes}\n` : ""}Unificado no PC-0439 — mesma NF 148.593 (01/12/2026, ${usuario}).` },
      });
    });
    passos.push("Item do PC-0443/DE-0365 movido para o PC-0439/DE-0366 (com o estoque); PC-0443 cancelado como unificado; DE-0365 na lixeira; CP-0118 removido.");
  }

  // Pedido unificado com os preços da NF (o desconto já está no preço).
  for (const [itemId, p] of Object.entries(PRECO_NF)) {
    await db.pedidoCompraItem.updateMany({ where: { pedidoId: PC_DESTINO, itemId }, data: { precoUnitario: p.unit, valorTotal: p.total } });
  }
  const pcD = await db.pedidoCompra.findUnique({ where: { id: PC_DESTINO }, select: { observacoes: true } });
  await db.pedidoCompra.update({
    where: { id: PC_DESTINO },
    data: {
      vrDesconto: 0, valorTotal: NF.total,
      ...(pcD?.observacoes?.includes("148.593") ? {} : { observacoes: `${pcD?.observacoes ? `${pcD.observacoes}\n` : ""}Inclui o item do PC-0443 (mesma NF 148.593) — preços pela NF (01/12/2026).` }),
    },
  });
  // Nota pelo XML na entrada; CNPJ no fornecedor (cadastro estava sem).
  await db.conferenciaCompra.update({
    where: { id: DE_DESTINO },
    data: { numeroNF: NF.numero, serie: NF.serie, chaveNFe: NF.chave, dtEmissao: new Date(`${NF.emissao}T12:00:00.000Z`), vrTotal: NF.total, ...(cartao ? { formaPagamentoId: cartao.id } : {}) },
  });
  await db.fornecedor.updateMany({ where: { id: "cmqb8bz2g001ejg04u5yeikod", cpfCnpj: null }, data: { cpfCnpj: NF.cnpj } });
  passos.push("DE-0366 com número, série, chave, emissão e total da NF; forma Cartão de Crédito; CNPJ no cadastro do PEMAZA.");

  await db.$transaction(async (tx) => {
    await recomputarStatusFinanceiroCompra(tx, PC_DESTINO);
  });
  await recontabilizarConferencia(DE_DESTINO);
  passos.push("Contábil da entrada DE-0366 refeito com os dois itens.");

  // Contas a pagar = total da NF.
  const est = await estado();
  if (Math.abs(est.somaTitulos - NF.total) > 0.005) {
    const g = await regerarGradeDocumento(DE_DESTINO, { valorAlvo: NF.total, notaFiscal: NF.numero, ...(cartao ? { formaPagamentoPrevistaId: cartao.id } : {}) });
    passos.push(`Contas a pagar refeito: ${g.removidos} título(s) substituído(s) por ${g.criados}, somando R$ ${g.soma.toFixed(2)}.`);
  }
  await db.contaPagar.updateMany({ where: { conferenciaId: DE_DESTINO }, data: { notaFiscal: NF.numero } });
  return NextResponse.json({ data: { passos, estado: await estado() } });
}
