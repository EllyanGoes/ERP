// PDV › dinheiro depois da venda: conferência do que o motorista recebeu e o
// acerto por cliente dos pedidos "A combinar".
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { baixarTitulo, type LinhaBaixa } from "@/lib/baixa-titulo";
import { recontabilizarTituloReceber } from "@/lib/contabilidade";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { decimalToNumber as n, generateDocNumber } from "@/lib/utils";
import { diaSP, round2 } from "./calculo";
import { ErroPdv, type Acesso } from "./acesso";
import { jaFeito, registrarEvento } from "./expedir";

const ABERTOS = ["ABERTA", "PARCIAL", "VENCIDA"] as const;
const hojeUtc = () => new Date(`${diaSP(new Date())}T00:00:00.000Z`);
const FORMAS = ["DINHEIRO", "PIX", "CARTAO"] as const;
type Forma = (typeof FORMAS)[number];

// ── Receber do motorista ────────────────────────────────────────────────────

/** Cargas com dinheiro a conferir, entrega por entrega. */
export async function aReceberDosMotoristas(empresaId: string) {
  const cargas = await db.pdvCarga.findMany({ where: { empresaId, dinheiroEm: null, status: { in: ["NA_RUA", "ENCERRADA"] } }, orderBy: { dataSaida: "asc" }, select: { id: true, numero: true, status: true, dataSaida: true, motorista: { select: { nome: true } } } });
  const evs = await db.pdvEvento.findMany({ where: { cargaId: { in: cargas.map((c) => c.id) }, tipo: "ENTREGUE" }, orderBy: { feitoEm: "asc" } });
  const peds = await db.pedidoVenda.findMany({ where: { id: { in: evs.map((e) => e.pedidoVendaId).filter((x): x is string => !!x) } }, select: { id: true, numero: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } });
  const abertas = await db.minuta.groupBy({ by: ["cargaId"], where: { cargaId: { in: cargas.map((c) => c.id) }, status: "SAIU_PARA_ENTREGA" }, _count: true });
  return cargas.map((c) => {
    const linhas = evs.filter((e) => e.cargaId === c.id).flatMap((e) => {
      const rec = (e.recebido ?? {}) as Partial<Record<Forma, number>>, feito = ((e.detalhe ?? {}) as { baixado?: string[] }).baixado ?? [], p = peds.find((x) => x.id === e.pedidoVendaId);
      return FORMAS.filter((f) => (rec[f] ?? 0) > 0 && !feito.includes(f)).map((forma) => ({ eventoId: e.id, forma, valor: rec[forma]!, pedido: p?.numero ?? "", cliente: p ? p.cliente.nomeFantasia || p.cliente.razaoSocial : "", em: e.feitoEm.toISOString() }));
    });
    return { id: c.id, numero: c.numero, motorista: c.motorista.nome, data: c.dataSaida.toISOString().slice(0, 10), naRua: c.status === "NA_RUA", faltamEntregas: abertas.find((x) => x.cargaId === c.id)?._count ?? 0, linhas };
  }).filter((c) => c.linhas.length > 0);
}

export type Conferencia = {
  chave: string; contado: number;
  /** Linhas conferidas (dinheiro contado, Pix visto na conta, cartão na maquininha). */
  linhas: { eventoId: string; forma: Forma }[];
  destino: Partial<Record<Forma, { forma: string; contaBancariaId: string | null; maquinetaId?: string | null }>>;
};

/** O dinheiro entra no caixa só aqui, depois de conferido. Pix não achado na conta continua pendente. */
export async function receberDoMotorista(a: Acesso, cargaId: string, d: Conferencia) {
  if (await jaFeito(d.chave)) return { diferenca: 0, total: 0, entradas: [] as { forma: string; valor: number; dinheiro: boolean }[] };
  const todas = await aReceberDosMotoristas(a.empresaId);
  const c = todas.find((x) => x.id === cargaId);
  if (!c) throw new ErroPdv("O dinheiro desta carga já foi conferido.", 409);
  const escolhidas = c.linhas.filter((l) => d.linhas.some((x) => x.eventoId === l.eventoId && x.forma === l.forma));
  if (escolhidas.length === 0) throw new ErroPdv("Marque o que foi conferido.");
  const usadas = Array.from(new Set(escolhidas.map((l) => l.forma)));
  for (const f of usadas) if (!d.destino[f]) throw new ErroPdv("Diga em que conta entra cada forma de pagamento.");
  const contas = usadas.map((f) => d.destino[f]!.contaBancariaId).filter((x): x is string => !!x);
  if (contas.length && (await db.contaBancaria.count({ where: { id: { in: contas }, empresaId: a.empresaId, ativo: true } })) !== new Set(contas).size) throw new ErroPdv("A conta escolhida não é desta empresa.");

  const tocados = new Set<string>();
  await db.$transaction(async (tx) => {
    for (const eventoId of Array.from(new Set(escolhidas.map((l) => l.eventoId)))) {
      const ev = await tx.pdvEvento.findUniqueOrThrow({ where: { id: eventoId } });
      const minhas = escolhidas.filter((l) => l.eventoId === eventoId);
      let linhas: LinhaBaixa[] = minhas.map((l) => ({ forma: d.destino[l.forma]!.forma, contaBancariaId: d.destino[l.forma]!.contaBancariaId, maquinetaId: d.destino[l.forma]!.maquinetaId ?? null, valor: round2(l.valor) }));
      const crs = await tx.contaReceber.findMany({ where: { pedidoVendaId: ev.pedidoVendaId!, status: { in: [...ABERTOS] } }, orderBy: [{ dataVencimento: "asc" }, { createdAt: "asc" }] });
      for (const cr of crs) {
        let cabe = round2(n(cr.valorOriginal) - n(cr.valorPago));
        const usar: LinhaBaixa[] = [], resto: LinhaBaixa[] = [];
        for (const l of linhas) {
          const v = round2(Math.min(cabe, l.valor)); cabe = round2(cabe - v);
          if (v > 0) usar.push({ ...l, valor: v });
          if (l.valor - v > 0.005) resto.push({ ...l, valor: round2(l.valor - v) });
        }
        linhas = resto;
        if (usar.length === 0) continue;
        const r = await baixarTitulo(tx, { tipo: "RECEBER", tituloId: cr.id, linhas: usar, dataPagamento: hojeUtc() });
        if (r.erro) throw new ErroPdv(`${minhas[0].pedido}: ${r.erro.msg}`, r.erro.status);
        tocados.add(cr.id);
      }
      if (linhas.length) throw new ErroPdv(`${minhas[0].pedido}: o cliente já deve menos do que o motorista recebeu. Confira o pedido antes.`, 409);
      const det = (ev.detalhe ?? {}) as Prisma.JsonObject & { baixado?: string[] };
      await tx.pdvEvento.update({ where: { id: ev.id }, data: { detalhe: { ...det, baixado: [...(det.baixado ?? []), ...minhas.map((l) => l.forma)] } } });
    }
  }, { timeout: 30_000 });
  for (const id of Array.from(tocados)) await recontabilizarTituloReceber(id).catch(() => {});

  const soma = (f: Forma) => round2(escolhidas.filter((l) => l.forma === f).reduce((s, l) => s + l.valor, 0));
  const diferenca = usadas.includes("DINHEIRO") ? round2(d.contado - soma("DINHEIRO")) : 0;
  if (!c.naRua && escolhidas.length === c.linhas.length) await db.pdvCarga.update({ where: { id: c.id }, data: { dinheiroEm: new Date(), dinheiroPor: a.nome } });
  await registrarEvento(a, { chave: d.chave }, { tipo: "PRESTACAO", cargaId: c.id, recebido: Object.fromEntries(usadas.map((f) => [f, soma(f)])), detalhe: { contado: d.contado, diferenca } });
  return { diferenca, total: round2(escolhidas.reduce((s, l) => s + l.valor, 0)), entradas: usadas.map((f) => ({ forma: d.destino[f]!.forma, valor: f === "DINHEIRO" ? d.contado : soma(f), dinheiro: f === "DINHEIRO" })) };
}

// ── Acerto por cliente ──────────────────────────────────────────────────────

/** Pedidos do PDV sem data combinada, com o que já foi entregue de cada um. */
export async function emAberto(empresaId: string, clienteId?: string) {
  const crs = await db.contaReceber.findMany({
    where: { empresaId, status: { in: [...ABERTOS] }, dataVencimento: null, pedidoVenda: { pdvChave: { not: null }, status: { not: "CANCELADO" } }, ...(clienteId ? { clienteId } : {}) },
    orderBy: { createdAt: "asc" }, take: 3000,
    select: {
      id: true, numero: true, valorOriginal: true, valorPago: true, clienteId: true, cliente: { select: { razaoSocial: true, nomeFantasia: true, celular: true, telefone: true } },
      pedidoVenda: { select: { id: true, numero: true, dataEmissao: true, valorTotal: true, valorFrete: true, documentoFiscal: true, cobrarNaEntrega: true, itens: { select: { quantidade: true, valorTotal: true, minutaItens: { where: { minuta: { status: "ENTREGUE" } }, select: { quantidade: true } } } }, contasReceber: { where: { status: { not: "CANCELADA" } }, select: { valorPago: true } } } },
    },
  });
  const agora = Date.now();
  const restoDe = new Map<string, number>(); // entregue ainda não coberto, por pedido
  const linhas = crs.map((c) => {
    const p = c.pedidoVenda!, saldo = round2(n(c.valorOriginal) - n(c.valorPago));
    if (!restoDe.has(p.id)) {
      let foi = 0, tudo = true, algo = false;
      for (const i of p.itens) { const q = n(i.quantidade), e = i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0); if (e > 0) algo = true; if (e < q - 0.0005) tudo = false; foi += q > 0 ? n(i.valorTotal) * Math.min(1, e / q) : 0; }
      const entregue = tudo ? n(p.valorTotal) : algo ? foi + n(p.valorFrete) : 0;
      restoDe.set(p.id, Math.max(0, round2(entregue - p.contasReceber.reduce((s, x) => s + n(x.valorPago), 0))));
    }
    const pode = Math.min(saldo, restoDe.get(p.id)!);
    restoDe.set(p.id, round2(restoDe.get(p.id)! - pode));
    return { id: c.id, numero: c.numero, clienteId: c.clienteId!, cliente: c.cliente?.nomeFantasia || c.cliente?.razaoSocial || "", fone: c.cliente?.celular || c.cliente?.telefone || null, pedidoId: p.id, pedido: p.numero, data: p.dataEmissao.toISOString().slice(0, 10), dias: Math.max(0, Math.floor((agora - p.dataEmissao.getTime()) / 86_400_000)), saldo, entregue: round2(pode), documento: p.documentoFiscal ?? "INTERNO", naEntrega: p.cobrarNaEntrega };
  });
  return linhas;
}

export async function clientesEmAberto(empresaId: string) {
  const m = new Map<string, { clienteId: string; cliente: string; fone: string | null; pedidos: number; total: number; entregue: number; desde: string; dias: number }>();
  for (const l of await emAberto(empresaId)) {
    const c = m.get(l.clienteId) ?? { clienteId: l.clienteId, cliente: l.cliente, fone: l.fone, pedidos: 0, total: 0, entregue: 0, desde: l.data, dias: l.dias };
    c.pedidos++; c.total = round2(c.total + l.saldo); c.entregue = round2(c.entregue + l.entregue);
    if (l.dias > c.dias) { c.dias = l.dias; c.desde = l.data; }
    m.set(l.clienteId, c);
  }
  return Array.from(m.values()).sort((a, b) => b.dias - a.dias);
}

export type NovoAcerto = { clienteId: string; titulos: string[]; vencimento: string; forma?: string | null };

/** Junta os pedidos numa cobrança: só o que foi entregue ganha data; o resto continua a combinar. */
export async function fazerAcerto(a: Acesso, d: NovoAcerto) {
  const venc = new Date(`${d.vencimento}T00:00:00.000Z`);
  if (venc < hojeUtc()) throw new ErroPdv("O vencimento não pode ser antes de hoje.");
  const linhas = (await emAberto(a.empresaId, d.clienteId)).filter((l) => d.titulos.includes(l.id));
  if (linhas.length !== new Set(d.titulos).size) throw new ErroPdv("Algum pedido já foi acertado ou pago. Atualize a tela.", 409);
  const vao = linhas.filter((l) => l.entregue > 0.005);
  if (vao.length === 0) throw new ErroPdv("Nada destes pedidos foi entregue ainda: não há o que cobrar.");
  const numero = generateDocNumber("ACE", await proximaSequenciaDaEmpresa(a.empresaId, "ACE"));
  const total = round2(vao.reduce((s, l) => s + l.entregue, 0));
  const novos: { id: string; numero: string }[] = [];
  for (const l of vao) if (l.saldo - l.entregue > 0.005) novos.push({ id: l.id, numero: generateDocNumber("CR", await proximaSequenciaDaEmpresa(a.empresaId, "CR")) });
  const acerto = await db.$transaction(async (tx) => {
    for (const l of vao) {
      const cr = await tx.contaReceber.findUniqueOrThrow({ where: { id: l.id } });
      const resto = round2(l.saldo - l.entregue), novo = novos.find((x) => x.id === l.id);
      const ok = await tx.contaReceber.updateMany({
        where: { id: l.id, dataVencimento: null, valorPago: cr.valorPago, status: { in: [...ABERTOS] } },
        data: { dataVencimento: venc, formaPagamento: d.forma || cr.formaPagamento, valorOriginal: round2(n(cr.valorOriginal) - (novo ? resto : 0)), observacoes: [cr.observacoes, `Acerto ${numero}`].filter(Boolean).join(" · ") },
      });
      if (ok.count === 0) throw new ErroPdv(`${l.pedido} mudou agora há pouco. Atualize a tela.`, 409);
      if (novo) await tx.contaReceber.create({ data: { empresaId: cr.empresaId, numero: novo.numero, clienteId: cr.clienteId, pedidoVendaId: cr.pedidoVendaId, naturezaFinanceiraId: cr.naturezaFinanceiraId, descricao: `${cr.descricao} (falta entregar)`, valorOriginal: resto, dataVencimento: null, status: "ABERTA", criadoPor: a.nome } });
    }
    return tx.pdvAcerto.create({ data: { empresaId: a.empresaId, numero, clienteId: d.clienteId, vencimento: venc, forma: d.forma || null, valor: total, titulos: vao.map((l) => ({ id: l.id, numero: l.numero, pedido: l.pedido, valor: l.entregue })), criadoPor: a.nome } });
  });
  return { numero: acerto.numero, total, vencimento: d.vencimento, pedidos: vao.map((l) => ({ pedido: l.pedido, data: l.data, valor: l.entregue })) };
}
