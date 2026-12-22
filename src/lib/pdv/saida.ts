// PDV › Vendas e Expedição: do saldo pendente dos pedidos às minutas e cargas.
//  Saldo pendente → Liberar (minuta de entrega e/ou de retirada, com o que sai agora)
//  → Minutas liberadas → entregas marcadas viram uma carga (caminhão + motorista).
// A retirada não entra em carga: o estoquista entrega ao cliente no pátio.
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { decimalToNumber as n, generateSimpleDocNumber } from "@/lib/utils";
import { ErroPdv, type Acesso } from "./acesso";
import { round2 } from "./calculo";
import { enderecoDeEntrega, SELECT_ENTREGA } from "./endereco-entrega";
import { r3, type ItemQtd } from "./expedir";
import { faturarPedidoPdv } from "./faturar";
import type { MinutaHistoricoPdv, MinutaPdv } from "./tipos-expedicao";

type Tx = Prisma.TransactionClient;
const EPS = 0.0005;
export type TipoSaida = "ENTREGA" | "RETIRADA";
const ehEntrega = (pdvSaida: string | null) => pdvSaida === "ENTREGA";

/** Quem organiza a saída: vendedor, expedição e gerente. */
export function podeOrganizar(a: Acesso) {
  if (!a.vende && !a.expedicao && !a.gerente) throw new ErroPdv("Você não organiza a expedição.", 403);
}

/** Minuta com o que cabe no saldo do item (entregue ou já liberado não conta de novo). */
export async function criarMinuta(tx: Tx, p: { empresaId: string; pedidoId: string; tipo: TipoSaida; itens: ItemQtd[]; por: string | null; exato?: boolean }): Promise<{ id: string; numero: string } | null> {
  await tx.$executeRaw`SELECT id FROM "PedidoVenda" WHERE id = ${p.pedidoId} FOR UPDATE`;
  const itens = await tx.pedidoVendaItem.findMany({
    where: { pedidoVendaId: p.pedidoId, ...(p.tipo === "ENTREGA" ? { pdvSaida: "ENTREGA" } : { NOT: { pdvSaida: "ENTREGA" } }) },
    select: { id: true, itemId: true, quantidade: true, item: { select: { descricao: true } }, minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true } } },
  });
  const linhas = [];
  for (const x of p.itens) {
    const i = itens.find((y) => y.id === x.id);
    if (!i) { if (p.exato) throw new ErroPdv("Um item mudou de saída ou saiu do pedido. Atualize a tela.", 409); continue; }
    const saldo = r3(n(i.quantidade) - i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0));
    if (p.exato && x.quantidade > saldo + EPS) throw new ErroPdv(`${i.item.descricao}: faltam liberar ${saldo.toLocaleString("pt-BR")}.`, 409);
    const q = r3(Math.min(saldo, x.quantidade));
    if (q > EPS) linhas.push({ empresaId: p.empresaId, pedidoVendaItemId: i.id, itemId: i.itemId, quantidade: q });
  }
  if (!linhas.length) return null;
  const numero = generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(p.empresaId, "MIN"));
  return tx.minuta.create({
    data: { numero, empresaId: p.empresaId, pedidoVendaId: p.pedidoId, tipo: p.tipo, status: "PENDENTE", observacoes: `PDV — ${p.tipo === "ENTREGA" ? "entrega" : "retirada"} liberada`, criadoPor: p.por, itens: { create: linhas } },
    select: { id: true, numero: true },
  });
}

/** Liberar: o que sai agora de cada item vira a minuta de entrega e/ou a de retirada. */
export async function liberarSaida(a: Acesso, pedidoId: string, itens: ItemQtd[]) {
  podeOrganizar(a);
  const p = await db.pedidoVenda.findFirst({ where: { id: pedidoId, empresaId: a.empresaId, pdvChave: { not: null } }, select: { numero: true, status: true, estoqueOrigemEmpresaId: true, itens: { select: { id: true, pdvSaida: true } } } });
  if (!p) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
  if (p.estoqueOrigemEmpresaId) throw new ErroPdv(`${p.numero} é venda à ordem: a saída é feita pela outra empresa.`);
  if (p.status === "ORCAMENTO") {
    // Sem financeiro no ERP, o pedido antigo que esperava o caixa é confirmado aqui.
    const f = await faturarPedidoPdv(pedidoId, a.session.perfil);
    if (f.erro) throw new ErroPdv(`${p.numero}: ${f.erro}`, 409);
    const st = (await db.pedidoVenda.findUnique({ where: { id: pedidoId }, select: { status: true } }))?.status;
    if (st === "ORCAMENTO") throw new ErroPdv(`${p.numero} ainda não foi confirmado.`, 409);
  } else if (!["CONFIRMADO", "EM_AGENDAMENTO"].includes(p.status)) throw new ErroPdv(`${p.numero} ${p.status === "CANCELADO" ? "foi cancelado" : "já saiu todo"}.`, 409);
  const vale = itens.filter((i) => i.quantidade > 0);
  if (!vale.length) throw new ErroPdv("Diga quanto sai agora.");
  const de = (tipo: TipoSaida) => vale.filter((i) => ehEntrega(p.itens.find((x) => x.id === i.id)?.pdvSaida ?? null) === (tipo === "ENTREGA"));
  const r = await db.$transaction(async (tx) => {
    const feitas: { id: string; numero: string; tipo: TipoSaida }[] = [];
    for (const tipo of ["ENTREGA", "RETIRADA"] as const) {
      const its = de(tipo);
      if (!its.length) continue;
      const m = await criarMinuta(tx, { empresaId: a.empresaId, pedidoId, tipo, itens: its, por: a.nome, exato: true });
      if (m) feitas.push({ ...m, tipo });
    }
    return feitas;
  }, { timeout: 30_000 });
  if (!r.length) throw new ErroPdv("Nada a liberar: o saldo já foi liberado.");
  await recomputarStatusPedido(db, pedidoId).catch(() => {});
  return { minutas: r };
}

/** Cancela uma minuta que ainda não entrou em carga nem saiu: volta para o saldo. */
export async function cancelarMinuta(a: Acesso, minutaId: string) {
  podeOrganizar(a);
  const m = await db.minuta.findFirst({ where: { id: minutaId, empresaId: a.empresaId }, select: { id: true, numero: true, status: true, cargaId: true, pedidoVendaId: true } });
  if (!m) throw new ErroPdv("Minuta não encontrada nesta loja.", 404);
  if (m.status !== "PENDENTE") throw new ErroPdv(m.status === "ENTREGUE" ? `${m.numero} já saiu.` : `${m.numero} não pode mais ser cancelada.`, 409);
  if (m.cargaId) throw new ErroPdv(`${m.numero} está numa carga. Tire da carga antes de cancelar.`, 409);
  await db.$transaction(async (tx) => {
    await tx.minutaItem.deleteMany({ where: { minutaId: m.id } });
    await tx.minuta.update({ where: { id: m.id }, data: { status: "CANCELADA", observacoes: `Minuta cancelada por ${a.nome}: voltou para o saldo.` } });
  });
  await recomputarStatusPedido(db, m.pedidoVendaId).catch(() => {});
  return { numero: m.numero };
}

/** Dividir saída: parte do mesmo produto passa para o outro tipo (nova linha, mesmo preço). */
export async function dividirSaida(a: Acesso, pedidoVendaItemId: string, quantidade: number) {
  podeOrganizar(a);
  const it = await db.pedidoVendaItem.findFirst({
    where: { id: pedidoVendaItemId, pedidoVenda: { empresaId: a.empresaId, pdvChave: { not: null } } },
    include: { item: { select: { descricao: true } }, pedidoVenda: { select: { status: true, clienteId: true, estoqueOrigemEmpresaId: true } }, minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true } } },
  });
  if (!it) throw new ErroPdv("Item não encontrado nos pedidos do PDV desta loja.", 404);
  if (!["CONFIRMADO", "EM_AGENDAMENTO", "ORCAMENTO"].includes(it.pedidoVenda.status)) throw new ErroPdv("Este pedido não tem mais saldo.", 409);
  if (it.pedidoVenda.estoqueOrigemEmpresaId) throw new ErroPdv("Venda à ordem: a saída é feita pela outra empresa.");
  const total = n(it.quantidade);
  const livre = r3(total - it.minutaItens.reduce((s, m) => s + n(m.quantidade), 0));
  const q = r3(quantidade);
  if (!(q > EPS) || q > livre + EPS) throw new ErroPdv(`${it.item.descricao}: dá para dividir até ${livre.toLocaleString("pt-BR")}.`, 409);
  if (q > total - EPS) throw new ErroPdv("Para passar tudo, use Mudar saída.", 409);
  const para = ehEntrega(it.pdvSaida) ? "DEPOSITO" : "ENTREGA";
  if (para === "ENTREGA") {
    const { CONSUMIDOR_FINAL_ID } = await import("@/lib/consumidor-final");
    if (it.pedidoVenda.clienteId === CONSUMIDOR_FINAL_ID) throw new ErroPdv("Entrega exige cliente cadastrado, com endereço.");
  }
  const f = q / total;
  const parte = (v: Prisma.Decimal | null) => round2(n(v) * f);
  const novo = { desconto: parte(it.desconto), valorDesconto: parte(it.valorDesconto), descontoPdv: parte(it.descontoPdv), descontoPdvItem: parte(it.descontoPdvItem), valorTotal: parte(it.valorTotal) };
  await db.$transaction(async (tx) => {
    await tx.pedidoVendaItem.update({ where: { id: it.id }, data: {
      quantidade: r3(total - q), desconto: round2(n(it.desconto) - novo.desconto), valorDesconto: round2(n(it.valorDesconto) - novo.valorDesconto),
      descontoPdv: round2(n(it.descontoPdv) - novo.descontoPdv), descontoPdvItem: round2(n(it.descontoPdvItem) - novo.descontoPdvItem), valorTotal: round2(n(it.valorTotal) - novo.valorTotal),
    } });
    await tx.pedidoVendaItem.create({ data: {
      empresaId: it.empresaId, pedidoVendaId: it.pedidoVendaId, itemId: it.itemId, quantidade: q, precoUnitario: it.precoUnitario, precoTransferencia: it.precoTransferencia,
      estoqueOrigemEmpresaId: it.estoqueOrigemEmpresaId, descontoPct: it.descontoPct, observacao: it.observacao, pdvSaida: para, ...novo,
    } });
    const entrega = await tx.pedidoVendaItem.count({ where: { pedidoVendaId: it.pedidoVendaId, pdvSaida: "ENTREGA" } });
    await tx.pedidoVenda.update({ where: { id: it.pedidoVendaId }, data: { necessidadeEntrega: entrega > 0 ? "ENTREGA" : "RETIRADA" } });
  });
  return { para: para === "ENTREGA" ? "ENTREGA" : "RETIRADA", quantidade: q };
}

const ITEM = { select: { codigo: true, descricao: true, unidadeMedida: true, pesoBruto: true, unidade: { select: { sigla: true } }, itemUnidades: { select: { fatorConversao: true, unidade: { select: { sigla: true } } } } } } as const;

/** Unidades para contar e liberar: a do estoque (fator 1) e as do cadastro (PLT = peças por palete). */
export function unidadesDoItem(i: { unidadeMedida: string; unidade: { sigla: string } | null; itemUnidades: { fatorConversao: Prisma.Decimal | null; unidade: { sigla: string } }[] }) {
  const un = i.unidade?.sigla ?? i.unidadeMedida;
  return [{ sigla: un, fator: 1 }, ...i.itemUnidades.map((u) => ({ sigla: u.unidade.sigla, fator: n(u.fatorConversao) })).filter((u) => u.sigla !== un && u.fator > 0).sort((x, y) => x.fator - y.fator)];
}

/** Minutas liberadas que ainda não saíram: entregas sem carga e retiradas esperando o cliente. */
const SELECT_MINUTA = {
  id: true, numero: true, tipo: true, createdAt: true, criadoPor: true,
  pedidoVenda: { select: { id: true, numero: true, pdvNumero: true, ...SELECT_ENTREGA, cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true, celular: true, telefone: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true } } } },
  itens: { select: { id: true, quantidade: true, pedidoVendaItemId: true, item: ITEM } },
} as const;
type MinutaSel = Prisma.MinutaGetPayload<{ select: typeof SELECT_MINUTA }>;

function paraMinutaPdv(m: MinutaSel): MinutaPdv {
  const c = m.pedidoVenda.cliente, e = enderecoDeEntrega(m.pedidoVenda, c);
  return {
    id: m.id, numero: m.numero, tipo: m.tipo === "ENTREGA" ? "ENTREGA" : "RETIRADA", liberadaEm: m.createdAt.toISOString(), liberadaPor: m.criadoPor,
    pedido: { id: m.pedidoVenda.id, numero: m.pedidoVenda.numero, codigo: m.pedidoVenda.pdvNumero },
    cliente: { id: c.id, nome: c.nomeFantasia || c.razaoSocial, fone: c.celular || c.telefone || null },
    endereco: { rua: e.endereco, bairro: e.bairro, cidade: e.cidade, uf: e.uf, referencia: e.referencia, texto: [e.endereco, e.bairro, e.cidade].filter(Boolean).join(", ") || null },
    itens: m.itens.map((i) => {
      const us = unidadesDoItem(i.item), peso = n(i.item.pesoBruto);
      return { id: i.id, pviId: i.pedidoVendaItemId, descricao: i.item.descricao, codigo: i.item.codigo, un: us[0].sigla, quantidade: n(i.quantidade), peso: peso > 0 ? peso : null, unidades: us };
    }),
  };
}

export async function minutasLiberadas(empresaId: string): Promise<MinutaPdv[]> {
  const ms = await db.minuta.findMany({
    where: { empresaId, status: "PENDENTE", cargaId: null, pedidoVenda: { pdvChave: { not: null }, estoqueOrigemEmpresaId: null, status: { not: "CANCELADO" } } },
    orderBy: { createdAt: "asc" }, take: 800, select: SELECT_MINUTA,
  });
  return ms.filter((m) => m.itens.length).map(paraMinutaPdv);
}

/** Expedição › Histórico: minutas que já saíram, foram entregues ou canceladas no período. */
export async function historicoMinutas(empresaId: string, dias: number): Promise<MinutaHistoricoPdv[]> {
  const desde = new Date(Date.now() - Math.min(Math.max(dias, 1), 365) * 86_400_000);
  const ms = await db.minuta.findMany({
    where: { empresaId, status: { in: ["ENTREGUE", "SAIU_PARA_ENTREGA", "CANCELADA"] }, updatedAt: { gte: desde }, pedidoVenda: { pdvChave: { not: null }, estoqueOrigemEmpresaId: null } },
    orderBy: { updatedAt: "desc" }, take: 600,
    select: { ...SELECT_MINUTA, status: true, updatedAt: true, placa: true, cargaId: true, carga: { select: { numero: true, placa: true, motorista: { select: { nome: true } } } } },
  });
  const ev = await db.pdvEvento.findMany({
    where: { empresaId, minutaId: { in: ms.map((m) => m.id) }, tipo: { in: ["RETIRADO", "ENTREGUE", "NAO_ENTREGUE"] } },
    orderBy: { feitoEm: "desc" }, select: { chave: true, minutaId: true, tipo: true, feitoEm: true, responsavel: true, pessoa: true, placa: true, detalhe: true },
  });
  const daCarga = await db.pdvEvento.findMany({
    where: { empresaId, cargaId: { in: Array.from(new Set(ms.flatMap((m) => m.cargaId ?? []))) }, tipo: { in: ["CARREGADO", "SAIDA"] } },
    select: { chave: true, cargaId: true },
  });
  const fotos = await db.pdvFoto.findMany({
    where: { empresaId, eventoChave: { in: [...ev, ...daCarga].map((e) => e.chave) } },
    orderBy: { tiradaEm: "asc" }, select: { id: true, eventoChave: true, tipo: true, tiradaEm: true, autor: true },
  });
  return ms.filter((m) => m.itens.length).map((m) => {
    const e = ev.find((x) => x.minutaId === m.id);
    const chaves = [...ev.filter((x) => x.minutaId === m.id), ...daCarga.filter((x) => m.cargaId && x.cargaId === m.cargaId)].map((x) => x.chave);
    return {
      ...paraMinutaPdv(m), status: m.status === "ENTREGUE" ? "CONCLUIDA" : m.status === "CANCELADA" ? "CANCELADA" : "NA_RUA",
      concluidaEm: e?.feitoEm.toISOString() ?? (m.status === "PENDENTE" ? null : m.updatedAt.toISOString()), concluidaPor: e?.responsavel ?? null,
      recebeu: e?.pessoa ?? null, placa: e?.placa ?? m.placa ?? m.carga?.placa ?? null,
      carga: m.carga ? { numero: m.carga.numero, motorista: m.carga.motorista.nome } : null,
      observacao: ((e?.detalhe ?? {}) as { observacao?: string }).observacao ?? null,
      fotos: fotos.filter((f) => chaves.includes(f.eventoChave)).map((f) => ({ id: f.id, tipo: f.tipo, tiradaEm: f.tiradaEm.toISOString(), autor: f.autor })),
    };
  });
}

export type NovaCargaMinutas = { motoristaId: string; caminhaoId?: string | null; placa?: string | null; data: string; hora?: string | null; minutaIds: string[] };

/** Motorista, caminhão e dia conferidos, prontos para gravar na carga. */
async function dadosDaCarga(a: Acesso, d: NovaCargaMinutas) {
  const mot = await db.motorista.findFirst({ where: { id: d.motoristaId, ativo: true }, select: { id: true } });
  if (!mot) throw new ErroPdv("Escolha um motorista ativo.");
  const cam = d.caminhaoId ? await db.pdvCaminhao.findFirst({ where: { id: d.caminhaoId, empresaId: a.empresaId, ativo: true } }) : null;
  if (d.caminhaoId && !cam) throw new ErroPdv("Caminhão não encontrado.");
  const placa = (cam?.placa ?? d.placa)?.trim().toUpperCase() || null;
  const dia = new Date(`${d.data}T00:00:00.000Z`);
  if (Number.isNaN(dia.getTime())) throw new ErroPdv("Dia da saída inválido.");
  const dados = { motoristaId: mot.id, caminhaoId: cam?.id ?? null, placa, veiculo: cam?.tipo ?? null, pesoMax: cam?.capacidadeKg ?? null, dataSaida: dia, horaPrevista: d.hora || null };
  return { mot, placa, dia, dados };
}
const proximoRomaneio = async (a: Acesso) => `ROM-${String(await proximaSequenciaDaEmpresa(a.empresaId, "ROM")).padStart(3, "0")}`;

/** Põe as minutas na carga, a partir da parada `base` + 1. */
async function porNaCarga(tx: Tx, a: Acesso, carga: { id: string; numero: string }, minutaIds: string[], base: number, { mot, placa, dia }: Awaited<ReturnType<typeof dadosDaCarga>>) {
  for (let i = 0; i < minutaIds.length; i++) {
    const r = await tx.minuta.updateMany({
      where: { id: minutaIds[i], empresaId: a.empresaId, tipo: "ENTREGA", status: "PENDENTE", cargaId: null },
      data: { cargaId: carga.id, motoristaId: mot.id, placa, dataEntrega: dia, ordemEntrega: base + i + 1, observacoes: `PDV — ${carga.numero}` },
    });
    if (r.count === 0) throw new ErroPdv("Uma das minutas já entrou em outra carga ou foi cancelada. Atualize a tela.", 409);
  }
}

/** Um romaneio para cada minuta, com o mesmo motorista, caminhão e dia. Ou cria todos, ou nenhum. */
export async function umaCargaPorMinuta(a: Acesso, d: NovaCargaMinutas) {
  podeOrganizar(a);
  if (!d.minutaIds.length) throw new ErroPdv("Marque ao menos uma entrega.");
  const x = await dadosDaCarga(a, d);
  const numeros: string[] = [];
  for (let i = 0; i < d.minutaIds.length; i++) numeros.push(await proximoRomaneio(a));
  return db.$transaction(async (tx) => {
    const cargas: { id: string; numero: string }[] = [];
    for (let i = 0; i < d.minutaIds.length; i++) {
      const carga = await tx.pdvCarga.create({ data: { ...x.dados, empresaId: a.empresaId, numero: numeros[i], criadoPor: a.nome }, select: { id: true, numero: true } });
      await porNaCarga(tx, a, carga, [d.minutaIds[i]], 0, x);
      cargas.push(carga);
    }
    return cargas;
  }, { timeout: 30_000 });
}

/** Junta minutas de entrega numa carga (nova ou montada), na ordem dada. */
export async function cargaDeMinutas(a: Acesso, d: NovaCargaMinutas, cargaId?: string) {
  podeOrganizar(a);
  if (!d.minutaIds.length && !cargaId) throw new ErroPdv("Marque ao menos uma entrega.");
  const x = await dadosDaCarga(a, d), { mot, placa, dia, dados } = x;
  const numero = cargaId ? null : await proximoRomaneio(a);
  return db.$transaction(async (tx) => {
    let carga: { id: string; numero: string }, base = 0;
    if (cargaId) {
      const c = await tx.pdvCarga.findFirst({ where: { id: cargaId, empresaId: a.empresaId }, select: { id: true, numero: true, status: true, minutas: { where: { status: { not: "CANCELADA" } }, select: { ordemEntrega: true } } } });
      if (!c) throw new ErroPdv("Carga não encontrada.", 404);
      if (c.status !== "MONTADA") throw new ErroPdv(`${c.numero} já foi carregada. Monte outra carga.`, 409);
      base = Math.max(0, ...c.minutas.map((m) => m.ordemEntrega ?? 0));
      await tx.pdvCarga.update({ where: { id: c.id }, data: dados });
      await tx.minuta.updateMany({ where: { cargaId: c.id, status: "PENDENTE" }, data: { motoristaId: mot.id, placa, dataEntrega: dia } });
      carga = c;
    } else carga = await tx.pdvCarga.create({ data: { ...dados, empresaId: a.empresaId, numero: numero!, criadoPor: a.nome }, select: { id: true, numero: true } });
    await porNaCarga(tx, a, carga, d.minutaIds, base, x);
    return carga;
  }, { timeout: 30_000 });
}
