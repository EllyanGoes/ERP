// PDV › expedição: romaneio, carregamento, saída, entrega, retirada e material que
// volta. Regra única do computador (Expedição) e dos apps do estoquista e do
// motorista. A baixa do estoque, a conclusão do pedido e o contábil são os das
// minutas (src/lib/minuta-mover.ts).
import { notificarUsuario } from "@/lib/notificacoes";
import { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { decimalToNumber as n, generateSimpleDocNumber } from "@/lib/utils";
import { concluirEntregaMinuta, checkAndConcludePedido, darSaidaMinuta, SELECT_MOVER } from "@/lib/minuta-mover";
import { recontabilizarMinuta, contabilizarLoteMovimentacao } from "@/lib/contabilidade";
import { recalcularSaldos } from "@/lib/estoque-saldos";
import { ErroPdv, type Acesso } from "./acesso";

type Tx = Prisma.TransactionClient;
export const r3 = (v: number) => Math.round(v * 1000) / 1000;
const EPS = 0.0005;

export type Origem = { chave: string; feitoEm?: string; fotos?: number; app?: boolean; /** observação livre do app */ observacao?: string | null };
export type Recebido = { DINHEIRO?: number; PIX?: number; CARTAO?: number };

// ── Eventos ─────────────────────────────────────────────────────────────────

/** Já registrado: o aparelho reenviou o que tinha chegado. */
export const jaFeito = (chave: string) => db.pdvEvento.findUnique({ where: { chave }, select: { id: true, detalhe: true } });

export async function registrarEvento(a: Acesso, o: Origem, d: Omit<Prisma.PdvEventoUncheckedCreateInput, "chave" | "empresaId" | "feitoEm" | "responsavel">) {
  const feito = o.feitoEm ? new Date(Math.min(Date.parse(o.feitoEm) || Date.now(), Date.now())) : new Date();
  const obs = o.observacao?.trim();
  if (obs) d = { ...d, detalhe: { ...(d.detalhe && typeof d.detalhe === "object" && !Array.isArray(d.detalhe) ? (d.detalhe as Prisma.JsonObject) : {}), observacao: obs } };
  await db.pdvEvento.create({ data: { ...d, chave: o.chave, empresaId: a.empresaId, feitoEm: feito, responsavel: a.nome, usuarioId: a.session.sub } })
    .catch((e) => { if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e; });
}

async function exigirFoto(a: Acesso, o: Origem) {
  if (!o.app || (o.fotos ?? 0) > 0) return;
  const c = await db.pdvConfig.findUnique({ where: { empresaId: a.empresaId }, select: { fotoObrigatoria: true } });
  if (c?.fotoObrigatoria ?? true) throw new ErroPdv("Tire ao menos uma foto antes de confirmar.");
}

// ── Nota ────────────────────────────────────────────────────────────────────

export type Documento = { tipo: "NFE" | "NFCE" | "INTERNO"; nota: number | null; liberado: boolean; rotulo: string };

/** Documento de cada pedido e se o material pode sair: venda com NF-e só sai com a nota autorizada. */
export async function documentosDosPedidos(ids: string[]): Promise<Map<string, Documento>> {
  const [pedidos, notas] = await Promise.all([
    db.pedidoVenda.findMany({ where: { id: { in: ids } }, select: { id: true, documentoFiscal: true, empresaId: true } }),
    db.notaFiscal.findMany({
      where: { pedidoVendaId: { in: ids }, status: "AUTORIZADA", tipoOperacao: 1 },
      orderBy: { dataEmissao: "desc" }, select: { pedidoVendaId: true, numero: true, modelo: true },
    }),
  ]);
  // NF-e emitida em outro sistema: a nota não segura a saída.
  const fora = new Set((await db.pdvConfig.findMany({ where: { empresaId: { in: Array.from(new Set(pedidos.map((p) => p.empresaId))) }, notaNoErp: false }, select: { empresaId: true } })).map((c) => c.empresaId));
  return new Map(pedidos.map((p): [string, Documento] => {
    const nota = notas.find((x) => x.pedidoVendaId === p.id);
    if (!nota && fora.has(p.empresaId)) return [p.id, { tipo: "INTERNO", nota: null, liberado: true, rotulo: "Nota no outro sistema" }];
    if (nota) return [p.id, { tipo: nota.modelo === "NFCE" ? "NFCE" : "NFE", nota: nota.numero, liberado: true, rotulo: `${nota.modelo === "NFCE" ? "NFC-e" : "NF-e"} ${nota.numero}` }];
    if (p.documentoFiscal === "NFE") return [p.id, { tipo: "NFE", nota: null, liberado: false, rotulo: "NF-e a emitir" }];
    if (p.documentoFiscal === "NFCE") return [p.id, { tipo: "NFCE", nota: null, liberado: true, rotulo: "NFC-e a emitir" }];
    return [p.id, { tipo: "INTERNO", nota: null, liberado: true, rotulo: "Controle interno" }];
  }));
}

async function exigirNota(pedidoIds: string[]) {
  const docs = await documentosDosPedidos(pedidoIds);
  const presos = pedidoIds.filter((id) => docs.get(id)?.liberado === false);
  if (presos.length === 0) return;
  const ps = await db.pedidoVenda.findMany({ where: { id: { in: presos } }, select: { numero: true } });
  throw new ErroPdv(`Falta emitir a NF-e de ${ps.map((p) => p.numero).join(", ")}. O material só sai com a nota autorizada.`, 422, "NOTA");
}

// ── Separar o material de um pedido numa minuta ─────────────────────────────

export type ItemQtd = { id: string; quantidade: number; motivo?: string | null };

/**
 * Minuta PENDENTE de um pedido com as quantidades pedidas. Aproveita a que já
 * existe fora de carga (a do caixa, que vale como vale-retirada) e devolve ao
 * saldo o que não vai agora. Trava o pedido: dois aparelhos não separam o mesmo.
 */
export async function separar(tx: Tx, p: { empresaId: string; pedidoId: string; tipo: "RETIRADA" | "ENTREGA"; itens: ItemQtd[]; data: Prisma.MinutaUncheckedUpdateInput }): Promise<string> {
  await tx.$executeRaw`SELECT id FROM "PedidoVenda" WHERE id = ${p.pedidoId} FOR UPDATE`;
  const ped = await tx.pedidoVenda.findFirst({
    where: { id: p.pedidoId, empresaId: p.empresaId, pdvChave: { not: null } },
    select: {
      numero: true, status: true, estoqueOrigemEmpresaId: true,
      minutas: { where: { status: "PENDENTE", tipo: p.tipo, cargaId: null }, orderBy: { createdAt: "asc" }, select: { id: true, observacoes: true } },
      itens: {
        select: {
          id: true, itemId: true, quantidade: true, pdvSaida: true, item: { select: { descricao: true } },
          minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { minutaId: true, quantidade: true } },
        },
      },
    },
  });
  if (!ped) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
  if (!["CONFIRMADO", "EM_AGENDAMENTO"].includes(ped.status)) throw new ErroPdv(`${ped.numero} não está liberado para sair (${ped.status === "ORCAMENTO" ? "ainda não foi pago nem faturado" : ped.status === "CANCELADO" ? "cancelado" : "já entregue"}).`, 409);
  if (ped.estoqueOrigemEmpresaId) throw new ErroPdv(`${ped.numero} é venda à ordem: a saída é feita pela outra empresa.`);
  const livres = new Set(ped.minutas.map((m) => m.id));
  const linhas = p.itens.map((x) => {
    const i = ped.itens.find((y) => y.id === x.id);
    if (!i) throw new ErroPdv(`Um item não é mais do pedido ${ped.numero}. Atualize a tela.`, 409);
    if ((i.pdvSaida === "ENTREGA") !== (p.tipo === "ENTREGA")) throw new ErroPdv(`${i.item.descricao} (${ped.numero}) mudou de saída. Atualize a tela.`, 409);
    const usado = i.minutaItens.filter((m) => !livres.has(m.minutaId)).reduce((s, m) => s + n(m.quantidade), 0);
    const saldo = r3(n(i.quantidade) - usado);
    if (!(x.quantidade > 0) || x.quantidade > saldo + EPS) throw new ErroPdv(`${i.item.descricao} (${ped.numero}): faltam sair ${saldo.toLocaleString("pt-BR")}, e foi pedido ${x.quantidade.toLocaleString("pt-BR")}.`, 409);
    return { empresaId: p.empresaId, pedidoVendaItemId: i.id, itemId: i.itemId, quantidade: r3(x.quantidade) };
  });
  const [primeira, ...outras] = ped.minutas;
  if (primeira) {
    await tx.minutaItem.deleteMany({ where: { minutaId: { in: ped.minutas.map((m) => m.id) } } });
    if (outras.length) await tx.minuta.updateMany({ where: { id: { in: outras.map((m) => m.id) } }, data: { status: "CANCELADA", observacoes: "Juntada a outra minuta do mesmo pedido." } });
    await tx.minuta.update({ where: { id: primeira.id }, data: { ...p.data, itens: { create: linhas } } as Prisma.MinutaUncheckedUpdateInput });
    return primeira.id;
  }
  const numero = generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(p.empresaId, "MIN"));
  const m = await tx.minuta.create({
    data: { ...(p.data as Prisma.MinutaUncheckedCreateInput), numero, empresaId: p.empresaId, pedidoVendaId: p.pedidoId, tipo: p.tipo, status: "PENDENTE", itens: { create: linhas } },
    select: { id: true },
  });
  return m.id;
}

// ── Romaneio ────────────────────────────────────────────────────────────────

export type NovaCarga = {
  motoristaId: string; placa?: string | null; veiculo?: string | null; pesoMax?: number | null; data: string; hora?: string | null;
  /** Itens por pedido, na ordem de entrega. */
  entregas: { pedidoId: string; itens: ItemQtd[] }[];
};

export async function montarCarga(a: Acesso, d: NovaCarga, cargaId?: string) {
  const mot = await db.motorista.findFirst({ where: { id: d.motoristaId, ativo: true }, select: { id: true } });
  if (!mot) throw new ErroPdv("Escolha um motorista ativo.");
  const dia = new Date(`${d.data}T00:00:00.000Z`);
  const placa = d.placa?.trim().toUpperCase() || null;
  const dados = { motoristaId: mot.id, placa, veiculo: d.veiculo?.trim() || null, pesoMax: d.pesoMax ?? null, dataSaida: dia, horaPrevista: d.hora || null };
  // Três dígitos: ROM-089.
  const numero = cargaId ? null : `ROM-${String(await proximaSequenciaDaEmpresa(a.empresaId, "ROM")).padStart(3, "0")}`;
  return db.$transaction(async (tx) => {
    let carga: { id: string; numero: string };
    let base = 0;
    if (cargaId) {
      const c = await tx.pdvCarga.findFirst({ where: { id: cargaId, empresaId: a.empresaId }, select: { id: true, numero: true, status: true, minutas: { where: { status: { not: "CANCELADA" } }, select: { ordemEntrega: true } } } });
      if (!c) throw new ErroPdv("Romaneio não encontrado.", 404);
      if (c.status !== "MONTADA") throw new ErroPdv(`${c.numero} já foi carregado. Monte outro romaneio.`, 409);
      base = Math.max(0, ...c.minutas.map((m) => m.ordemEntrega ?? 0));
      await tx.pdvCarga.update({ where: { id: c.id }, data: dados });
      await tx.minuta.updateMany({ where: { cargaId: c.id, status: "PENDENTE" }, data: { motoristaId: mot.id, placa, dataEntrega: dia } });
      carga = c;
    } else {
      if (d.entregas.length === 0) throw new ErroPdv("Escolha ao menos uma entrega.");
      carga = await tx.pdvCarga.create({ data: { ...dados, empresaId: a.empresaId, numero: numero!, criadoPor: a.nome }, select: { id: true, numero: true } });
    }
    for (let i = 0; i < d.entregas.length; i++) {
      const e = d.entregas[i];
      await separar(tx, {
        empresaId: a.empresaId, pedidoId: e.pedidoId, tipo: "ENTREGA", itens: e.itens,
        data: { cargaId: carga.id, motoristaId: mot.id, placa, dataEntrega: dia, ordemEntrega: base + i + 1, observacoes: `PDV — ${carga.numero}` },
      });
    }
    return carga;
  }, { timeout: 30_000 });
}

/** Tira a entrega do romaneio (volta para as pendentes). Romaneio vazio some. */
export async function tirarDaCarga(a: Acesso, cargaId: string, minutaId: string | null) {
  const c = await db.pdvCarga.findFirst({ where: { id: cargaId, empresaId: a.empresaId }, select: { id: true, numero: true, status: true } });
  if (!c) throw new ErroPdv("Romaneio não encontrado.", 404);
  if (c.status !== "MONTADA" && c.status !== "CARREGADA") throw new ErroPdv(`${c.numero} já saiu.`, 409);
  await db.$transaction(async (tx) => {
    await tx.minutaItem.updateMany({ where: { minuta: { cargaId: c.id, status: "PENDENTE", ...(minutaId ? { id: minutaId } : {}) } }, data: { carregado: false } });
    await tx.minuta.updateMany({
      where: { cargaId: c.id, status: "PENDENTE", ...(minutaId ? { id: minutaId } : {}) },
      data: { cargaId: null, motoristaId: null, placa: null, ordemEntrega: null },
    });
    if ((await tx.minuta.count({ where: { cargaId: c.id } })) === 0) await tx.pdvCarga.delete({ where: { id: c.id } });
  });
}

export async function ordenarCarga(a: Acesso, cargaId: string, minutaIds: string[]) {
  await db.$transaction(minutaIds.map((id, i) => db.minuta.updateMany({ where: { id, cargaId, empresaId: a.empresaId, status: "PENDENTE" }, data: { ordemEntrega: i + 1 } })));
}

const SELECT_CARGA = {
  id: true, numero: true, status: true, motoristaId: true,
  minutas: {
    where: { status: { not: "CANCELADA" as const } }, orderBy: { ordemEntrega: "asc" as const },
    select: { ...SELECT_MOVER, status: true, itens: { select: { id: true, itemId: true, quantidade: true, pedidoVendaItemId: true, unidadeId: true, carregado: true, item: { select: { descricao: true } } } } },
  },
} satisfies Prisma.PdvCargaSelect;

async function cargaDe(a: Acesso, id: string) {
  const c = await db.pdvCarga.findFirst({ where: { id, empresaId: a.empresaId }, select: SELECT_CARGA });
  if (!c) throw new ErroPdv("Romaneio não encontrado.", 404);
  if (!a.expedicao && !a.estoquista && !a.gerente && c.motoristaId !== a.motoristaId) throw new ErroPdv("Esta carga é de outro motorista.", 403);
  return c;
}

/** O estoquista marca um item enquanto carrega: o computador acompanha. */
export async function marcarItem(a: Acesso, cargaId: string, minutaItemId: string, carregado: boolean) {
  const r = await db.minutaItem.updateMany({ where: { id: minutaItemId, minuta: { cargaId, empresaId: a.empresaId, status: "PENDENTE", carga: { status: "MONTADA" } } }, data: { carregado } });
  if (r.count === 0) throw new ErroPdv("Este romaneio já foi carregado ou mudou. Atualize.", 409);
}

/**
 * Carregamento conferido. `itens` diz quanto entrou no caminhão; o que faltou
 * sai da carga e volta para as entregas pendentes.
 */
export async function carregarCarga(a: Acesso, cargaId: string, itens: ItemQtd[], o: Origem) {
  if (await jaFeito(o.chave)) return;
  await exigirFoto(a, o);
  const c = await cargaDe(a, cargaId);
  if (c.status !== "MONTADA") throw new ErroPdv(`${c.numero} já foi carregado.`, 409);
  const qtd = new Map(itens.map((i) => [i.id, i.quantidade])), porque = new Map(itens.map((i) => [i.id, i.motivo?.trim() || null]));
  const faltou: { item: string; quantidade: number; motivo: string | null; pedidoVendaId: string }[] = [];
  await db.$transaction(async (tx) => {
    const ok = await tx.pdvCarga.updateMany({ where: { id: c.id, status: "MONTADA" }, data: { status: "CARREGADA", carregadaEm: new Date(), carregadaPor: a.nome } });
    if (ok.count === 0) throw new ErroPdv(`${c.numero} já foi carregado.`, 409);
    for (const m of c.minutas) {
      if (m.status !== "PENDENTE") continue;
      let restou = 0;
      for (const i of m.itens) {
        const pedido = n(i.quantidade);
        const foi = r3(Math.min(pedido, Math.max(0, qtd.get(i.id) ?? pedido)));
        if (foi < pedido - EPS) faltou.push({ item: i.item.descricao, quantidade: r3(pedido - foi), motivo: porque.get(i.id) ?? null, pedidoVendaId: m.pedidoVendaId });
        if (foi <= EPS) await tx.minutaItem.delete({ where: { id: i.id } });
        else { restou++; await tx.minutaItem.update({ where: { id: i.id }, data: { quantidade: foi, carregado: true } }); }
      }
      if (restou === 0) await tx.minuta.update({ where: { id: m.id }, data: { status: "CANCELADA", cargaId: null, observacoes: `Faltou material no ${c.numero}.` } });
    }
    if ((await tx.minuta.count({ where: { cargaId: c.id, status: "PENDENTE" } })) === 0) throw new ErroPdv("Nada foi carregado. Se a viagem não vai acontecer, desfaça o romaneio.");
  });
  await registrarEvento(a, o, { tipo: "CARREGADO", cargaId: c.id, itens: faltou.length ? { faltou } : Prisma.JsonNull });
  if (faltou.length) await avisarVendedores(c.numero, faltou);
}

/** Quem lançou o pedido fica sabendo do que não coube ou não tinha, para combinar com o cliente. */
async function avisarVendedores(romaneio: string, faltou: { item: string; quantidade: number; pedidoVendaId: string }[]) {
  const pedidos = await db.pedidoVenda.findMany({ where: { id: { in: faltou.map((f) => f.pedidoVendaId) } }, select: { id: true, numero: true, criadoPor: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } });
  for (const p of pedidos) {
    const u = p.criadoPor && (await db.usuario.findFirst({ where: { OR: [{ id: p.criadoPor }, { nome: p.criadoPor }, { email: p.criadoPor }], ativo: true }, select: { id: true } }));
    if (!u) continue;
    const texto = faltou.filter((f) => f.pedidoVendaId === p.id).map((f) => `${f.quantidade.toLocaleString("pt-BR")} de ${f.item}`).join("; ");
    await notificarUsuario({ usuarioId: u.id, tipo: "pdv", titulo: `Faltou material do ${p.numero}`, mensagem: `${p.cliente.nomeFantasia || p.cliente.razaoSocial}: ${texto} não foi no ${romaneio}. Continua na fila de entrega.`, link: "/pdv/expedicao" }).catch(() => {});
  }
}

/** Caminhão saiu: baixa o estoque de cada entrega. */
export async function sairCarga(a: Acesso, cargaId: string, o: Origem) {
  if (await jaFeito(o.chave)) return;
  const c = await cargaDe(a, cargaId);
  if (c.status === "MONTADA") throw new ErroPdv("O carregamento ainda não foi confirmado.", 409);
  if (c.status === "ENCERRADA") throw new ErroPdv(`${c.numero} já foi encerrado.`, 409);
  const vai = c.minutas.filter((m) => m.status === "PENDENTE");
  if (vai.length === 0 && c.status === "NA_RUA") throw new ErroPdv(`${c.numero} já saiu.`, 409);
  await exigirNota(Array.from(new Set(vai.map((m) => m.pedidoVendaId))));
  // O material já está no caminhão: saldo que o sistema não tinha vira ocorrência, não trava.
  const semSaldo: string[] = [];
  for (const m of vai) semSaldo.push(...(await sairConferindo(m)));
  await db.pdvCarga.update({ where: { id: c.id }, data: { status: "NA_RUA", saiuEm: new Date(), saiuPor: a.nome } });
  await registrarEvento(a, o, { tipo: "SAIDA", cargaId: c.id, detalhe: semSaldo.length ? { semSaldo: Array.from(new Set(semSaldo)) } : Prisma.JsonNull });
}

/** Baixa permitindo saldo negativo e diz quais itens ficaram sem saldo. */
async function sairConferindo(m: Prisma.MinutaGetPayload<{ select: typeof SELECT_MOVER }>): Promise<string[]> {
  await darSaidaMinuta(m, { permitirSaldoNegativo: true });
  const movs = await db.movimentacaoEstoque.findMany({ where: { empresaId: m.empresaId, documento: m.numero, tipo: "SAIDA", saldoDepois: { lt: 0 } }, select: { item: { select: { descricao: true } } } });
  return movs.map((x) => x.item.descricao);
}

async function encerrarSeAcabou(cargaId: string | null, quem: string) {
  if (!cargaId) return;
  if (await db.minuta.count({ where: { cargaId, status: { in: ["PENDENTE", "SAIU_PARA_ENTREGA"] } } })) return;
  await db.pdvCarga.updateMany({ where: { id: cargaId, status: "NA_RUA" }, data: { status: "ENCERRADA", encerradaEm: new Date(), encerradaPor: quem } });
}

// ── Entrega ─────────────────────────────────────────────────────────────────

async function minutaNaRua(a: Acesso, id: string) {
  const m = await db.minuta.findFirst({
    where: { id, empresaId: a.empresaId, pedidoVenda: { pdvChave: { not: null } } },
    select: { ...SELECT_MOVER, status: true, cargaId: true, motoristaId: true, pedidoVenda: { select: { numero: true, pedidoVendaOrigemId: true } }, itens: { select: { id: true, itemId: true, quantidade: true, pedidoVendaItemId: true, unidadeId: true } } },
  });
  if (!m) throw new ErroPdv("Entrega não encontrada nesta loja.", 404);
  if (!a.expedicao && !a.gerente && m.motoristaId !== a.motoristaId) throw new ErroPdv("Esta entrega é de outro motorista.", 403);
  if (m.status !== "SAIU_PARA_ENTREGA") throw new ErroPdv(m.status === "ENTREGUE" ? "Esta entrega já foi confirmada." : "O caminhão desta entrega ainda não saiu.", 409);
  return m;
}

export type EntregaFeita = { pessoa: string; itens: { id: string; recebida: number; motivo?: string | null }[]; recebido?: Recebido | null; obs?: string | null };

/** O cliente recebeu (tudo ou parte). O que voltou espera a conferência do estoquista. */
export async function entregar(a: Acesso, minutaId: string, d: EntregaFeita, o: Origem) {
  if (await jaFeito(o.chave)) return;
  await exigirFoto(a, o);
  const m = await minutaNaRua(a, minutaId);
  const por = new Map(d.itens.map((i) => [i.id, i]));
  const linhas = m.itens.map((i) => {
    const q = n(i.quantidade);
    const recebida = r3(Math.min(q, Math.max(0, por.get(i.id)?.recebida ?? q)));
    return { ...i, q, recebida, volta: r3(q - recebida), motivo: por.get(i.id)?.motivo?.trim() || null };
  });
  if (linhas.every((l) => l.recebida <= EPS)) throw new ErroPdv("O cliente não recebeu nada: registre como Não entregue.");
  const semMotivo = linhas.find((l) => l.volta > EPS && !l.motivo);
  if (semMotivo) throw new ErroPdv("Diga o que houve com o que o cliente não recebeu.");
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Minuta" WHERE id = ${m.id} FOR UPDATE`;
    if ((await tx.minuta.count({ where: { id: m.id, status: "SAIU_PARA_ENTREGA" } })) === 0) throw new ErroPdv("Esta entrega já foi confirmada.", 409);
    for (const l of linhas) {
      if (l.volta <= EPS) continue;
      await tx.pdvRetorno.create({ data: { empresaId: a.empresaId, eventoChave: o.chave, cargaId: m.cargaId, pedidoVendaId: m.pedidoVendaId, itemId: l.itemId, quantidade: l.volta, motivo: l.motivo } });
      if (l.recebida <= EPS) await tx.minutaItem.delete({ where: { id: l.id } });
      else await tx.minutaItem.update({ where: { id: l.id }, data: { quantidade: l.recebida } });
    }
  });
  await registrarEvento(a, o, {
    tipo: "ENTREGUE", minutaId: m.id, cargaId: m.cargaId, pedidoVendaId: m.pedidoVendaId, pessoa: d.pessoa.trim(),
    motivo: d.obs?.trim() || null, recebido: temValor(d.recebido) ? (d.recebido as Prisma.InputJsonValue) : Prisma.JsonNull,
    itens: linhas.map((l) => ({ pviId: l.pedidoVendaItemId, itemId: l.itemId, saiu: l.q, recebida: l.recebida, motivo: l.motivo })),
  });
  await concluirEntregaMinuta(m, { dataEntrega: hojeUtc() });
  await encerrarSeAcabou(m.cargaId, a.nome);
}

const temValor = (r?: Recebido | null) => !!r && Object.values(r).some((v) => (v ?? 0) > 0);
const hojeUtc = () => new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())}T00:00:00.000Z`);

/** Ninguém recebeu: o pedido volta para as pendentes e o material espera a conferência. */
export async function naoEntregue(a: Acesso, minutaId: string, d: { motivo: string; obs?: string | null }, o: Origem) {
  if (await jaFeito(o.chave)) return;
  await exigirFoto(a, o);
  const m = await minutaNaRua(a, minutaId);
  await db.$transaction(async (tx) => {
    const ok = await tx.minuta.updateMany({ where: { id: m.id, status: "SAIU_PARA_ENTREGA" }, data: { status: "CANCELADA", observacoes: `Não entregue: ${d.motivo}` } });
    if (ok.count === 0) throw new ErroPdv("Esta entrega já foi confirmada.", 409);
    await tx.pdvRetorno.createMany({ data: m.itens.map((i) => ({ empresaId: a.empresaId, eventoChave: o.chave, cargaId: m.cargaId, pedidoVendaId: m.pedidoVendaId, itemId: i.itemId, quantidade: i.quantidade, motivo: d.motivo })) });
  });
  await registrarEvento(a, o, {
    tipo: "NAO_ENTREGUE", minutaId: m.id, cargaId: m.cargaId, pedidoVendaId: m.pedidoVendaId, motivo: d.motivo, detalhe: d.obs?.trim() ? { obs: d.obs.trim() } : Prisma.JsonNull,
    itens: m.itens.map((i) => ({ pviId: i.pedidoVendaItemId, itemId: i.itemId, saiu: n(i.quantidade), recebida: 0 })),
  });
  await checkAndConcludePedido(db, m.pedidoVendaId);
  await encerrarSeAcabou(m.cargaId, a.nome);
}

// ── Retirada ────────────────────────────────────────────────────────────────

export type RetiradaFeita = { itens: ItemQtd[]; pessoa: string; documento?: string | null; placa?: string | null };

// ── Minuta de retirada ─────────────────────────────────────────────────────
// O vendedor diz quanto sai agora; só essa minuta vai para o estoquista. O que
// não foi liberado fica como saldo a retirar do pedido.

/** Cria a minuta com o que cabe no saldo (o que passar é cortado). null = nada a liberar. */
export async function criarMinutaRetirada(tx: Tx, p: { empresaId: string; pedidoId: string; itens: ItemQtd[]; por: string | null; exato?: boolean }): Promise<{ id: string; numero: string } | null> {
  await tx.$executeRaw`SELECT id FROM "PedidoVenda" WHERE id = ${p.pedidoId} FOR UPDATE`;
  const itens = await tx.pedidoVendaItem.findMany({
    where: { pedidoVendaId: p.pedidoId, NOT: { pdvSaida: "ENTREGA" } },
    select: { id: true, itemId: true, quantidade: true, item: { select: { descricao: true } }, minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true } } },
  });
  const linhas = [];
  for (const x of p.itens) {
    const i = itens.find((y) => y.id === x.id);
    if (!i) { if (p.exato) throw new ErroPdv("Um item não é mais de retirada neste pedido. Atualize a tela.", 409); continue; }
    const saldo = r3(n(i.quantidade) - i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0));
    if (p.exato && x.quantidade > saldo + EPS) throw new ErroPdv(`${i.item.descricao}: faltam liberar ${saldo.toLocaleString("pt-BR")}.`, 409);
    const q = r3(Math.min(saldo, x.quantidade));
    if (q > EPS) linhas.push({ empresaId: p.empresaId, pedidoVendaItemId: i.id, itemId: i.itemId, quantidade: q });
  }
  if (!linhas.length) return null;
  const numero = generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(p.empresaId, "MIN"));
  return tx.minuta.create({
    data: { numero, empresaId: p.empresaId, pedidoVendaId: p.pedidoId, tipo: "RETIRADA", status: "PENDENTE", observacoes: "PDV — retirada liberada", criadoPor: p.por, itens: { create: linhas } },
    select: { id: true, numero: true },
  });
}

/** Vendedor libera mais uma retirada do saldo (pedido já pago ou faturado). */
export async function liberarRetirada(a: Acesso, pedidoId: string, itens: ItemQtd[]) {
  const p = await db.pedidoVenda.findFirst({ where: { id: pedidoId, empresaId: a.empresaId, pdvChave: { not: null } }, select: { numero: true, status: true, criadoPor: true, estoqueOrigemEmpresaId: true } });
  if (!p) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
  if (!a.gerente && !(a.vende && p.criadoPor === a.nome)) throw new ErroPdv(`Só quem vendeu o ${p.numero} libera a retirada.`, 403);
  if (p.estoqueOrigemEmpresaId) throw new ErroPdv(`${p.numero} é venda à ordem: a saída é feita pela outra empresa.`);
  if (p.status === "ORCAMENTO") throw new ErroPdv(`${p.numero} ainda não foi pago no caixa.`, 409);
  if (!["CONFIRMADO", "EM_AGENDAMENTO"].includes(p.status)) throw new ErroPdv(`${p.numero} ${p.status === "CANCELADO" ? "foi cancelado" : "já foi todo entregue"}.`, 409);
  const m = await db.$transaction((tx) => criarMinutaRetirada(tx, { empresaId: a.empresaId, pedidoId, itens: itens.filter((i) => i.quantidade > 0), por: a.nome, exato: true }));
  if (!m) throw new ErroPdv("Diga quanto o cliente vai retirar.");
  return m;
}

/** Cancela uma minuta liberada que o cliente não buscou: volta para o saldo. */
export async function cancelarMinutaRetirada(a: Acesso, minutaId: string) {
  const m = await db.minuta.findFirst({ where: { id: minutaId, empresaId: a.empresaId, tipo: "RETIRADA" }, select: { id: true, numero: true, status: true, cargaId: true, pedidoVenda: { select: { criadoPor: true } } } });
  if (!m) throw new ErroPdv("Minuta não encontrada nesta loja.", 404);
  if (!a.gerente && !a.expedicao && !(a.vende && m.pedidoVenda.criadoPor === a.nome)) throw new ErroPdv("Só quem vendeu cancela esta minuta.", 403);
  if (m.status !== "PENDENTE" || m.cargaId) throw new ErroPdv(m.status === "ENTREGUE" ? `${m.numero} já foi entregue.` : `${m.numero} não pode mais ser cancelada.`, 409);
  await db.$transaction(async (tx) => {
    await tx.minutaItem.deleteMany({ where: { minutaId: m.id } });
    await tx.minuta.update({ where: { id: m.id }, data: { status: "CANCELADA", observacoes: `Minuta de retirada cancelada por ${a.nome}.` } });
  });
  return { numero: m.numero };
}

/** O estoquista entregou a minuta (tudo ou parte). O que não saiu volta para o saldo. */
export async function retirar(a: Acesso, minutaId: string, d: RetiradaFeita, o: Origem): Promise<{ minutaId: string | null }> {
  const antes = await db.pdvEvento.findUnique({ where: { chave: o.chave }, select: { minutaId: true } });
  if (antes) return { minutaId: antes.minutaId };
  await exigirFoto(a, o);
  const m0 = await db.minuta.findFirst({
    where: { id: minutaId, empresaId: a.empresaId, tipo: "RETIRADA", pedidoVenda: { pdvChave: { not: null } } },
    select: { id: true, numero: true, status: true, cargaId: true, pedidoVendaId: true, pedidoVenda: { select: { numero: true, status: true } }, itens: { select: { id: true, quantidade: true, item: { select: { descricao: true } } } } },
  });
  if (!m0) throw new ErroPdv("Minuta de retirada não encontrada nesta loja.", 404);
  if (m0.status === "ENTREGUE") throw new ErroPdv(`${m0.numero} já foi entregue.`, 409);
  if (m0.status === "CANCELADA") throw new ErroPdv(`${m0.numero} foi cancelada pela loja.`, 409);
  if (m0.cargaId) throw new ErroPdv(`${m0.numero} está num romaneio.`, 409);
  if (!["CONFIRMADO", "EM_AGENDAMENTO"].includes(m0.pedidoVenda.status)) throw new ErroPdv(`${m0.pedidoVenda.numero} ainda não foi pago no caixa.`, 409);
  await exigirNota([m0.pedidoVendaId]);
  const q = new Map(d.itens.map((i) => [i.id, i.quantidade]));
  const linhas = m0.itens.map((i) => {
    const pedido = n(i.quantidade), foi = r3(Math.max(0, q.get(i.id) ?? pedido));
    if (foi > pedido + EPS) throw new ErroPdv(`${i.item.descricao}: a minuta libera ${pedido.toLocaleString("pt-BR")}.`, 409);
    return { id: i.id, pedido, foi };
  });
  if (linhas.every((l) => l.foi <= EPS)) throw new ErroPdv("Diga o que o cliente está levando.");
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "Minuta" WHERE id = ${m0.id} FOR UPDATE`;
    if ((await tx.minuta.count({ where: { id: m0.id, status: "PENDENTE" } })) === 0) return;
    for (const l of linhas) {
      if (l.foi <= EPS) await tx.minutaItem.delete({ where: { id: l.id } });
      else if (l.foi < l.pedido - EPS) await tx.minutaItem.update({ where: { id: l.id }, data: { quantidade: l.foi } });
    }
    await tx.minuta.update({ where: { id: m0.id }, data: { dataEntrega: hojeUtc(), placa: d.placa?.trim().toUpperCase().slice(0, 10) || null } });
  });
  const m = await db.minuta.findUniqueOrThrow({ where: { id: m0.id }, select: { ...SELECT_MOVER, status: true } });
  const semSaldo = m.status === "PENDENTE" ? await sairConferindo(m) : [];
  await concluirEntregaMinuta(m);
  const faltou = linhas.filter((l) => l.foi < l.pedido - EPS).map((l) => ({ item: m0.itens.find((i) => i.id === l.id)!.item.descricao, quantidade: r3(l.pedido - l.foi) }));
  await registrarEvento(a, o, {
    tipo: "RETIRADO", minutaId: m.id, pedidoVendaId: m0.pedidoVendaId, pessoa: d.pessoa.trim(), placa: d.placa?.trim().toUpperCase() || null,
    itens: m.itens.map((i) => ({ pviId: i.pedidoVendaItemId, itemId: i.itemId, recebida: n(i.quantidade) })),
    detalhe: semSaldo.length || d.documento || faltou.length ? { ...(d.documento ? { documento: d.documento.trim() } : {}), ...(semSaldo.length ? { semSaldo } : {}), ...(faltou.length ? { faltou } : {}) } : Prisma.JsonNull,
  });
  return { minutaId: m.id };
}

// ── Voltou do caminhão ──────────────────────────────────────────────────────

/** Conferência do que voltou: o bom entra no estoque; o resto sai como perda. */
export async function conferirRetorno(a: Acesso, retornoId: string, boa: number) {
  const r = await db.pdvRetorno.findFirst({ where: { id: retornoId, empresaId: a.empresaId } });
  if (!r) throw new ErroPdv("Retorno não encontrado.", 404);
  if (r.status !== "PENDENTE") return;
  const total = n(r.quantidade), bom = r3(Math.min(total, Math.max(0, boa))), perda = r3(total - bom);
  const ev = await db.pdvEvento.findUnique({ where: { chave: r.eventoChave }, select: { minutaId: true } });
  const minuta = ev?.minutaId ? await db.minuta.findUnique({ where: { id: ev.minutaId }, select: { id: true, numero: true } }) : null;
  const seq = perda > EPS ? await proximaSequenciaDaEmpresa(a.empresaId, "MOV") : 0;
  let lotePerda: string | null = null;
  await db.$transaction(async (tx) => {
    const ok = await tx.pdvRetorno.updateMany({ where: { id: r.id, status: "PENDENTE" }, data: { status: "CONFERIDO", estado: perda <= EPS ? "BOM" : bom <= EPS ? "QUEBRADO" : "PARTE", conferido: bom, conferidoEm: new Date(), conferidoPor: a.nome } });
    if (ok.count === 0) return;
    // Desfaz a baixa da venda no que não ficou com o cliente. Pedido cancelado
    // depois já devolveu tudo: sem movimento, não há o que devolver.
    const mov = minuta && await tx.movimentacaoEstoque.findFirst({ where: { empresaId: a.empresaId, documento: minuta.numero, itemId: r.itemId, tipo: "SAIDA", quantidade: { gte: total } }, select: { id: true, quantidade: true, localEstoqueId: true, loteId: true } });
    if (!mov?.localEstoqueId) return;
    const onde = { itemId: r.itemId, localEstoqueId: mov.localEstoqueId, clienteDonoId: null };
    const resta = r3(n(mov.quantidade) - total);
    if (resta > EPS) await tx.movimentacaoEstoque.update({ where: { id: mov.id }, data: { quantidade: resta } });
    else {
      await tx.movimentacaoEstoque.delete({ where: { id: mov.id } });
      if (mov.loteId && (await tx.movimentacaoEstoque.count({ where: { loteId: mov.loteId } })) === 0) await tx.loteMovimentacao.delete({ where: { id: mov.loteId } });
    }
    await tx.estoqueItem.updateMany({ where: onde, data: { quantidadeAtual: { increment: bom } } });
    if (perda > EPS) {
      const obs = `Quebra ou falta no transporte — minuta ${minuta!.numero}${r.motivo ? ` (${r.motivo})` : ""}`;
      const lote = await tx.loteMovimentacao.create({ data: { empresaId: a.empresaId, numero: `MOV-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`, tipo: "SAIDA", documento: `RET-${minuta!.numero}`, observacoes: obs } });
      await tx.movimentacaoEstoque.create({ data: { empresaId: a.empresaId, itemId: r.itemId, localEstoqueId: mov.localEstoqueId, loteId: lote.id, tipo: "SAIDA", quantidade: perda, saldoAntes: 0, saldoDepois: 0, documento: `RET-${minuta!.numero}`, observacoes: obs } });
      lotePerda = lote.id;
    }
    await recalcularSaldos(tx, r.itemId, mov.localEstoqueId, null);
  });
  if (minuta) await recontabilizarMinuta(minuta.id).catch(() => {});
  if (lotePerda) await contabilizarLoteMovimentacao(lotePerda).catch(() => {});
}
