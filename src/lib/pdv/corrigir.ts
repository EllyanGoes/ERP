// PDV › alterar e cancelar um pedido depois de enviado.
//   Vendedor: só os pedidos dele, enquanto não há nota nem material carregado ou
//   entregue. Depois disso, só o gerente. Com nota autorizada, primeiro se cancela a
//   nota (Fiscal › Corrigir). Com o caminhão na rua, espera voltar.
// Toda mudança guarda motivo, antes e depois (PdvEvento).
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { faturarPedido } from "@/lib/contas-receber";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { mudarStatusPedidoVenda } from "@/lib/pedido-venda-status";
import { checkAndConcludePedido } from "@/lib/minuta-mover";
import { contabilizarDepositoCredito, recontabilizarClientePedido, recontabilizarMinuta } from "@/lib/contabilidade";
import { decimalToNumber as n, generateDocNumber } from "@/lib/utils";
import { round2 } from "./calculo";
import { ErroPdv, type Acesso } from "./acesso";
import { r3, registrarEvento } from "./expedir";

type Tx = Prisma.TransactionClient;
const EPS = 0.0005;

const SELECT = {
  id: true, numero: true, status: true, criadoPor: true, statusFinanceiro: true, valorTotal: true, valorFrete: true, valorProdutos: true, clienteId: true, pdvRecebimento: true, empresaId: true,
  intragrupo: true, estoqueOrigemEmpresaId: true, documentoFiscal: true, condicaoPagamento: true,
  itens: { select: { id: true, itemId: true, quantidade: true, precoUnitario: true, valorTotal: true, valorDesconto: true, pdvSaida: true, item: { select: { descricao: true } }, minutaItens: { where: { minuta: { status: "ENTREGUE" as const } }, select: { quantidade: true } } } },
  minutas: { where: { status: { not: "CANCELADA" as const } }, select: { id: true, numero: true, status: true, carga: { select: { numero: true, status: true } }, itens: { select: { carregado: true } } } },
  contasReceber: { where: { status: { not: "CANCELADA" as const } }, select: { id: true, numero: true, valorOriginal: true, valorPago: true, status: true } },
} satisfies Prisma.PedidoVendaSelect;
export type PedidoSituacao = Prisma.PedidoVendaGetPayload<{ select: typeof SELECT }>;

export type Permitido = {
  /** Pode alterar / cancelar agora. */
  alterar: boolean; cancelar: boolean;
  /** Por que não (para a tela). */
  porque: string | null;
  nota: { id: string; numero: number } | null;
  pago: number; entregue: "NADA" | "PARTE" | "TUDO"; naRua: boolean; carregando: boolean;
};

export async function situacaoDoPedido(a: Acesso, pedidoId: string): Promise<{ p: PedidoSituacao; s: Permitido }> {
  const p = await db.pedidoVenda.findFirst({ where: { id: pedidoId, empresaId: a.empresaId, pdvChave: { not: null } }, select: SELECT });
  if (!p) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
  const nota = await db.notaFiscal.findFirst({ where: { pedidoVendaId: p.id, tipoOperacao: 1, status: { in: ["AUTORIZADA", "ENVIANDO"] } }, select: { id: true, numero: true } });
  const algum = p.itens.some((i) => i.minutaItens.length > 0);
  const tudo = algum && p.itens.every((i) => i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0) >= n(i.quantidade) - EPS);
  const naRua = p.minutas.some((m) => m.status === "SAIU_PARA_ENTREGA");
  const carregando = p.minutas.some((m) => m.status === "PENDENTE" && (m.itens.some((i) => i.carregado) || (m.carga && m.carga.status !== "MONTADA")));
  const pago = round2(p.contasReceber.reduce((s, c) => s + n(c.valorPago), 0));
  const dele = p.criadoPor === a.nome && a.vende;
  const base = { nota, pago, entregue: tudo ? "TUDO" as const : algum ? "PARTE" as const : "NADA" as const, naRua, carregando };
  const nao = (porque: string): Permitido => ({ ...base, alterar: false, cancelar: false, porque });
  const s: Permitido =
    p.status === "CANCELADO" ? nao("O pedido está cancelado.")
    : p.intragrupo || p.estoqueOrigemEmpresaId ? nao("Venda entre empresas do grupo se altera no Faturamento.")
    : p.pdvRecebimento && p.status === "ORCAMENTO" ? nao("O dinheiro foi recebido e falta conferir no caixa.")
    : tudo ? nao("Tudo já foi entregue. Use Devolução.")
    : naRua ? nao("O material está no caminhão. Espere a carga voltar.")
    : !a.gerente && !dele ? nao("Só quem fez o pedido ou o gerente pode alterar.")
    : !a.gerente && (nota || algum || carregando) ? nao(nota ? "Com nota emitida, só o gerente altera." : algum ? "Parte já foi entregue: só o gerente altera." : "O caminhão já está sendo carregado: só o gerente altera.")
    : nota ? nao(`A NF-e ${nota.numero} está valendo. Cancele a nota primeiro (Fiscal › Corrigir).`)
    : { ...base, alterar: true, cancelar: true, porque: null };
  return { p, s };
}

/** Retrato do pedido para o antes/depois do histórico. */
export const retrato = (p: { valorTotal: unknown; condicaoPagamento: string | null; itens: { quantidade: unknown; valorTotal: unknown; pdvSaida: string | null; item: { descricao: string } }[] }) => ({
  total: n(p.valorTotal as never), condicao: p.condicaoPagamento,
  itens: p.itens.map((i) => ({ item: i.item.descricao, quantidade: n(i.quantidade as never), valor: n(i.valorTotal as never), saida: i.pdvSaida === "ENTREGA" ? "Entrega" : "Retira" })),
});
export const lerRetrato = async (id: string) => retrato(await db.pedidoVenda.findUniqueOrThrow({ where: { id }, select: SELECT }));

/** Devolve ao saldo o que estava separado e ainda não saiu. */
export async function soltarMinutas(tx: Tx, pedidoId: string, porque: string) {
  const ms = await tx.minuta.findMany({ where: { pedidoVendaId: pedidoId, status: "PENDENTE" }, select: { id: true, cargaId: true } });
  if (ms.length === 0) return;
  const ids = ms.map((m) => m.id);
  await tx.minutaItem.deleteMany({ where: { minutaId: { in: ids } } });
  await tx.minuta.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELADA", observacoes: porque, cargaId: null } });
  for (const c of Array.from(new Set(ms.map((m) => m.cargaId).filter((x): x is string => !!x)))) {
    if ((await tx.minuta.count({ where: { cargaId: c } })) === 0) await tx.pdvCarga.deleteMany({ where: { id: c, status: { in: ["MONTADA", "CARREGADA"] } } });
  }
}

/** Apaga linhas do pedido e o que sobrou delas em minutas canceladas (o histórico fica no PdvEvento). */
export async function apagarItens(tx: Tx, ids: string[]) {
  await tx.minutaItem.deleteMany({ where: { pedidoVendaItemId: { in: ids }, minuta: { status: "CANCELADA" } } });
  await tx.pedidoVendaItem.deleteMany({ where: { id: { in: ids } } });
}

export type Devolver = { forma: "CREDITO" | "DINHEIRO" } | null;

/**
 * O pedido ficou menor: reduz primeiro o que está em aberto; do que já foi pago,
 * a sobra volta em crédito ou dinheiro. Devolve o valor pago que sobrou.
 */
async function reduzirTitulos(tx: Tx, p: PedidoSituacao, novoTotal: number, devolver: Devolver, quem: string): Promise<{ sobra: number; creditos: string[] }> {
  const credUsado = n((await tx.creditoClienteUso.aggregate({ where: { pedidoVendaId: p.id }, _sum: { valor: true } }))._sum.valor);
  const crs = await tx.contaReceber.findMany({ where: { pedidoVendaId: p.id, status: { not: "CANCELADA" } }, orderBy: [{ dataVencimento: "desc" }, { createdAt: "desc" }] });
  const abatido = n((await tx.devolucao.aggregate({ where: { pedidoVendaId: p.id, status: "CONCLUIDA" }, _sum: { valorAbatidoCr: true } }))._sum.valorAbatidoCr);
  let excesso = round2(crs.reduce((s, c) => s + n(c.valorOriginal), 0) + credUsado + abatido - novoTotal);
  for (const c of crs) {
    if (excesso <= 0.005) break;
    const aberto = round2(n(c.valorOriginal) - n(c.valorPago));
    const tira = Math.min(aberto, excesso);
    if (tira <= 0.005) continue;
    const fica = round2(n(c.valorOriginal) - tira);
    await tx.contaReceber.update({ where: { id: c.id }, data: { valorOriginal: fica, status: fica <= 0.005 ? "CANCELADA" : n(c.valorPago) >= fica - 0.005 ? "PAGA" : c.status } });
    excesso = round2(excesso - tira);
  }
  const creditos: string[] = [];
  const sobra = Math.max(0, excesso);
  if (sobra <= 0.005) return { sobra: 0, creditos };
  if (!devolver) throw new ErroPdv(`O cliente já pagou ${sobra.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} a mais do que o novo total. Escolha: crédito ou dinheiro de volta.`, 422, "SOBRA");
  if (credUsado > 0) throw new ErroPdv("Esta venda usou crédito do cliente. Cancele o pedido e refaça.");
  creditos.push(...(await devolverPago(tx, p, sobra, devolver, quem)));
  return { sobra, creditos };
}

/** Tira `valor` do que foi pago: o dinheiro sai do caixa ou vira crédito do cliente. */
async function devolverPago(tx: Tx, p: PedidoSituacao, valor: number, devolver: NonNullable<Devolver>, quem: string): Promise<string[]> {
  const lancs = await tx.lancamentoFinanceiro.findMany({ where: { contaReceber: { pedidoVendaId: p.id, status: { not: "CANCELADA" } }, tipo: "RECEITA" }, orderBy: { createdAt: "desc" } });
  if (lancs.some((l) => l.maquinetaId)) throw new ErroPdv("Venda paga no cartão: faça o estorno na maquininha e cancele o pedido com dinheiro de volta.");
  const cliente = await tx.cliente.findUnique({ where: { id: p.clienteId }, select: { razaoSocial: true } });
  const criados: string[] = [];
  let resta = valor;
  for (const l of lancs) {
    if (resta <= 0.005) break;
    const tira = Math.min(n(l.valor), resta);
    resta = round2(resta - tira);
    const fica = round2(n(l.valor) - tira);
    if (fica <= 0.005) await tx.lancamentoFinanceiro.delete({ where: { id: l.id } });
    else await tx.lancamentoFinanceiro.update({ where: { id: l.id }, data: { valor: fica } });
    if (l.contaReceberId) await tx.contaReceber.update({ where: { id: l.contaReceberId }, data: { valorOriginal: { decrement: tira }, valorPago: { decrement: tira } } });
    if (devolver.forma === "CREDITO") {
      const id = randomUUID();
      const numero = generateDocNumber("CRC", await proximaSequenciaDaEmpresa(p.empresaId, "CRC"));
      await tx.creditoCliente.create({ data: { id, empresaId: p.empresaId, numero, clienteId: p.clienteId, origem: "CONTA_CORRENTE", forma: "Pedido alterado", valor: tira, observacoes: `Sobra do pedido ${p.numero}`, criadoPor: quem } });
      // O dinheiro continua na mesma conta: muda de recebimento da venda para crédito.
      await tx.lancamentoFinanceiro.create({ data: { empresaId: p.empresaId, tipo: "RECEITA", valor: tira, contaBancariaId: l.contaBancariaId, creditoClienteId: id, descricao: `Crédito do cliente — ${numero} (pedido ${p.numero})`, favorecido: cliente?.razaoSocial ?? null, dataLancamento: l.dataLancamento, criadoPor: quem } });
      criados.push(id);
    }
  }
  if (resta > 0.005) throw new ErroPdv("O valor a devolver não bate com o que foi recebido. Use Devolução.");
  return criados;
}

/** Depois de mudar itens e total: títulos, situação e contábil do pedido. */
export async function realinhar(a: Acesso, p: PedidoSituacao, novoTotal: number, devolver: Devolver): Promise<number> {
  const r = await db.$transaction((tx) => reduzirTitulos(tx, p, novoTotal, devolver, a.nome));
  // Total maior: aumenta o título em aberto; sem um, nasce outro pela diferença.
  const crs = await db.contaReceber.findMany({ where: { pedidoVendaId: p.id, status: { in: ["ABERTA", "PARCIAL", "VENCIDA", "PAGA"] } } });
  const usado = n((await db.creditoClienteUso.aggregate({ where: { pedidoVendaId: p.id }, _sum: { valor: true } }))._sum.valor);
  const abatido = n((await db.devolucao.aggregate({ where: { pedidoVendaId: p.id, status: "CONCLUIDA" }, _sum: { valorAbatidoCr: true } }))._sum.valorAbatidoCr);
  const falta = round2(novoTotal - usado - abatido - crs.reduce((s, c) => s + n(c.valorOriginal), 0));
  const abertos = crs.filter((c) => c.status !== "PAGA");
  if (falta > 0.005 && abertos.length === 1) await db.contaReceber.update({ where: { id: abertos[0].id }, data: { valorOriginal: { increment: falta } } });
  else if (falta > 0.005) await faturarPedido(p.id);
  await checkAndConcludePedido(db, p.id);
  await recomputarStatusPedido(db, p.id);
  for (const id of r.creditos) await contabilizarDepositoCredito(id).catch((e) => console.error("[pdv/corrigir] crédito", e));
  await recontabilizarClientePedido(p.id).catch((e) => console.error("[pdv/corrigir] contábil", e));
  return r.sobra;
}

/**
 * Cancela o pedido. Nada entregue: cancela tudo (estoque, títulos, contábil).
 * Entregue em parte: cancela só o que falta sair.
 */
export async function cancelarPedidoPdv(a: Acesso, pedidoId: string, d: { motivo: string; devolver: Devolver; chave: string }) {
  if (await db.pdvEvento.findUnique({ where: { chave: d.chave }, select: { id: true } })) return { resumo: "Já registrado." };
  const { p, s } = await situacaoDoPedido(a, pedidoId);
  if (!s.cancelar) throw new ErroPdv(s.porque ?? "Este pedido não pode ser cancelado.", 409);
  if (await db.pdvRetorno.count({ where: { pedidoVendaId: p.id, status: "PENDENTE" } })) throw new ErroPdv("Há material deste pedido que voltou do caminhão e ainda não foi conferido pelo estoquista.", 409);
  const antes = retrato(p);

  if (s.entregue === "PARTE") {
    const r = await reduzirAoEntregue(a, p, d.devolver);
    await registrarEvento(a, { chave: d.chave }, { tipo: "CANCELAMENTO", pedidoVendaId: p.id, motivo: d.motivo, detalhe: { antes, depois: await lerRetrato(p.id), parcial: true, sobra: r, forma: d.devolver?.forma ?? null } });
    return { resumo: `O que faltava sair do ${p.numero} foi cancelado. Ficou valendo só o que o cliente já recebeu.` };
  }

  if (s.pago > 0.005 && !d.devolver) throw new ErroPdv("Este pedido já foi pago. Escolha: crédito para o cliente ou dinheiro de volta.", 422, "SOBRA");
  const creditos = s.pago > 0.005 && d.devolver?.forma === "CREDITO" ? await db.$transaction((tx) => devolverPago(tx, p, s.pago, d.devolver!, a.nome)) : [];
  await db.$transaction((tx) => soltarMinutas(tx, p.id, "Pedido cancelado."));
  const r = await mudarStatusPedidoVenda({ pedidoVendaId: p.id, novoStatus: "CANCELADO", perfil: "ADMIN", override: true });
  if (!r.ok) throw new ErroPdv(r.error, r.status);
  for (const id of creditos) await contabilizarDepositoCredito(id).catch((e) => console.error("[pdv/cancelar] crédito", e));
  await registrarEvento(a, { chave: d.chave }, { tipo: "CANCELAMENTO", pedidoVendaId: p.id, motivo: d.motivo, detalhe: { antes, sobra: s.pago, forma: s.pago > 0.005 ? d.devolver?.forma ?? null : null } });
  return { resumo: `${p.numero} cancelado.${s.pago > 0.005 ? d.devolver?.forma === "CREDITO" ? " O valor pago virou crédito do cliente." : " Devolva o dinheiro ao cliente: o recebimento saiu do caixa." : ""}`, dinheiro: s.pago > 0.005 && d.devolver?.forma === "DINHEIRO" ? s.pago : 0 };
}

/** Cada item fica com a quantidade já entregue; o que não saiu nada sai do pedido. */
async function reduzirAoEntregue(a: Acesso, p: PedidoSituacao, devolver: Devolver): Promise<number> {
  const linhas = p.itens.map((i) => {
    const q = n(i.quantidade), foi = r3(i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0));
    const f = q > 0 ? foi / q : 0;
    return { id: i.id, foi, valorTotal: round2(n(i.valorTotal) * f), valorDesconto: round2(n(i.valorDesconto) * f) };
  });
  const total = round2(linhas.reduce((s, l) => s + l.valorTotal, 0) + n(p.valorFrete));
  await db.$transaction(async (tx) => {
    await soltarMinutas(tx, p.id, "O resto do pedido foi cancelado.");
    for (const l of linhas) {
      if (l.foi <= EPS) await apagarItens(tx, [l.id]);
      else await tx.pedidoVendaItem.update({ where: { id: l.id }, data: { quantidade: l.foi, valorTotal: l.valorTotal, valorDesconto: l.valorDesconto, desconto: l.valorDesconto, descontoPdv: 0, descontoPdvItem: 0 } });
    }
    await tx.pedidoVenda.update({ where: { id: p.id }, data: { valorProdutos: round2(total - n(p.valorFrete)), valorTotal: total } });
  });
  const sobra = await realinhar(a, p, total, devolver);
  for (const m of p.minutas) await recontabilizarMinuta(m.id).catch(() => {});
  return sobra;
}
