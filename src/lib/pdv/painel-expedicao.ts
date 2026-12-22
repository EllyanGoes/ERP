// Leitura da expedição: o que falta sair, os romaneios e as ocorrências. Serve o
// computador (Expedição) e os apps.
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { diaSP, round2 } from "./calculo";
import { enderecoDeEntrega, SELECT_ENTREGA } from "./endereco-entrega";
import { documentosDosPedidos, r3 } from "./expedir";
import { unidadesDoItem } from "./saida";
import type { CargaPdv, MinutaRetiradaPdv, OcorrenciaPdv, PendentePdv } from "./tipos-expedicao";

const CLIENTE = { select: { id: true, razaoSocial: true, nomeFantasia: true, celular: true, telefone: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true } } as const;
const ITEM = { select: { codigo: true, descricao: true, unidadeMedida: true, pesoBruto: true, unidade: { select: { sigla: true } } } } as const;
const ITEM_UN = { select: { ...ITEM.select, itemUnidades: { select: { fatorConversao: true, unidade: { select: { sigla: true } } } } } } as const;
type ClienteLido = Prisma.ClienteGetPayload<typeof CLIENTE>;

const un = (i: { unidadeMedida: string; unidade: { sigla: string } | null }) => i.unidade?.sigla ?? i.unidadeMedida;
const cliente = (c: ClienteLido) => ({ id: c.id, nome: c.nomeFantasia || c.razaoSocial, fone: c.celular || c.telefone || null });
const endereco = (p: Parameters<typeof enderecoDeEntrega>[0], c: ClienteLido) => {
  const e = enderecoDeEntrega(p, c);
  return { rua: e.endereco, bairro: e.bairro, cidade: e.cidade, uf: e.uf, referencia: e.referencia, texto: [e.endereco, e.bairro, e.cidade].filter(Boolean).join(", ") || null };
};

/** Pedidos com algo a sair que ainda não está em romaneio nem foi retirado. */
export async function pendentesDaLoja(empresaId: string): Promise<PendentePdv[]> {
  // Sem financeiro no ERP, o pedido que esperava o caixa também é saldo (o Liberar confirma).
  const semFin = !(await db.pdvConfig.findUnique({ where: { empresaId }, select: { financeiroNoErp: true } }))?.financeiroNoErp;
  const pedidos = await db.pedidoVenda.findMany({
    where: { empresaId, pdvChave: { not: null }, status: { in: semFin ? ["ORCAMENTO", "CONFIRMADO", "EM_AGENDAMENTO"] : ["CONFIRMADO", "EM_AGENDAMENTO"] }, estoqueOrigemEmpresaId: null },
    orderBy: [{ dataEmissao: "asc" }, { createdAt: "asc" }], take: 800,
    select: {
      id: true, numero: true, pdvNumero: true, dataEmissao: true, createdAt: true, necessidadePagamento: true, condicaoPagamento: true, cobrarNaEntrega: true, criadoPor: true, observacoes: true, ...SELECT_ENTREGA, cliente: CLIENTE,
      itens: { select: { id: true, itemId: true, quantidade: true, pdvSaida: true, item: ITEM_UN, minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true, minuta: { select: { numero: true, status: true, cargaId: true } } } } } },
    },
  });
  const docs = await documentosDosPedidos(pedidos.map((p) => p.id));
  const r: PendentePdv[] = [];
  for (const p of pedidos) {
    for (const tipo of ["RETIRADA", "ENTREGA"] as const) {
      const vales = new Set<string>();
      const itens = p.itens.filter((i) => (i.pdvSaida === "ENTREGA") === (tipo === "ENTREGA")).map((i) => {
        const saiu = i.minutaItens.filter((m) => m.minuta.status === "ENTREGUE").reduce((s, m) => s + n(m.quantidade), 0);
        // Toda minuta liberada (entrega ou retirada) já saiu do saldo: o saldo é o que falta liberar.
        for (const m of i.minutaItens) if (m.minuta.status === "PENDENTE" && !m.minuta.cargaId) vales.add(m.minuta.numero);
        const preso = i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0);
        const peso = n(i.item.pesoBruto);
        return { id: i.id, itemId: i.itemId, codigo: i.item.codigo, descricao: i.item.descricao, un: un(i.item), quantidade: n(i.quantidade), saiu: r3(saiu), emCarga: r3(preso - saiu), saldo: r3(n(i.quantidade) - preso), peso: peso > 0 ? peso : null, unidades: unidadesDoItem(i.item) };
      }).filter((i) => i.saldo > 0.0005);
      if (itens.length === 0) continue;
      r.push({
        pedidoId: p.id, numero: p.numero, codigo: p.pdvNumero, tipo, vendidoEm: p.createdAt.toISOString(), aPrazo: p.necessidadePagamento === "A_PRAZO", condicao: p.condicaoPagamento, cobrarNaEntrega: p.cobrarNaEntrega,
        cliente: cliente(p.cliente), endereco: endereco(p, p.cliente), vales: Array.from(vales), documento: docs.get(p.id)!, itens, observacoes: null, vendedor: p.criadoPor,
      });
    }
  }
  return r;
}

/** Minutas de retirada liberadas e ainda não entregues. Pedido à vista só aparece depois de pago. */
export async function minutasRetirada(empresaId: string, f: { pedidoId?: string; todas?: boolean } = {}): Promise<MinutaRetiradaPdv[]> {
  const ms = await db.minuta.findMany({
    where: {
      empresaId, tipo: "RETIRADA", status: "PENDENTE", cargaId: null,
      pedidoVenda: { pdvChave: { not: null }, estoqueOrigemEmpresaId: null, ...(f.pedidoId ? { id: f.pedidoId } : {}), status: f.todas ? { not: "CANCELADO" } : { in: ["CONFIRMADO", "EM_AGENDAMENTO"] } },
    },
    orderBy: { createdAt: "asc" }, take: 500,
    select: {
      id: true, numero: true, createdAt: true, criadoPor: true,
      pedidoVenda: { select: { id: true, numero: true, pdvNumero: true, cliente: CLIENTE } },
      itens: { select: { id: true, quantidade: true, pedidoVendaItemId: true, item: ITEM } },
    },
  });
  const docs = await documentosDosPedidos(Array.from(new Set(ms.map((m) => m.pedidoVenda.id))));
  return ms.filter((m) => m.itens.length).map((m) => ({
    id: m.id, numero: m.numero, liberadaEm: m.createdAt.toISOString(), liberadaPor: m.criadoPor,
    pedido: { id: m.pedidoVenda.id, numero: m.pedidoVenda.numero, codigo: m.pedidoVenda.pdvNumero }, cliente: cliente(m.pedidoVenda.cliente), documento: docs.get(m.pedidoVenda.id)!,
    itens: m.itens.map((i) => ({ id: i.id, pviId: i.pedidoVendaItemId ?? "", descricao: i.item.descricao, codigo: i.item.codigo, un: un(i.item), quantidade: n(i.quantidade) })),
  }));
}

/** Romaneios: os em andamento e, dos encerrados, os do período. */
export async function cargasDaLoja(empresaId: string, f: { id?: string; motoristaId?: string; encerradasDesde?: Date; abertas?: boolean }): Promise<CargaPdv[]> {
  const semFin = !(await db.pdvConfig.findUnique({ where: { empresaId }, select: { financeiroNoErp: true } }))?.financeiroNoErp;
  const cargas = await db.pdvCarga.findMany({
    where: {
      empresaId, ...(f.id ? { id: f.id } : {}), ...(f.motoristaId ? { motoristaId: f.motoristaId } : {}),
      ...(f.id ? {} : { OR: [{ status: { not: "ENCERRADA" } }, ...(f.encerradasDesde ? [{ status: "ENCERRADA", encerradaEm: { gte: f.encerradasDesde } }] : []), { status: "ENCERRADA", dinheiroEm: null, encerradaEm: { gte: new Date(Date.now() - 30 * 86_400_000) } }] }),
    },
    orderBy: [{ dataSaida: "asc" }, { createdAt: "asc" }], take: 200,
    include: { motorista: { select: { id: true, nome: true, telefone: true } }, minutas: { orderBy: { ordemEntrega: "asc" }, select: MINUTA } },
  });
  const ids = cargas.map((c) => c.id);
  const eventos = await db.pdvEvento.findMany({ where: { cargaId: { in: ids } }, orderBy: { feitoEm: "asc" } });
  const fotos = await db.pdvFoto.findMany({ where: { eventoChave: { in: eventos.map((e) => e.chave) } }, orderBy: { tiradaEm: "asc" }, select: { id: true, eventoChave: true, tipo: true, tiradaEm: true, autor: true } });
  const retornos = await db.pdvRetorno.count({ where: { cargaId: { in: ids }, status: "PENDENTE" } }) ? await db.pdvRetorno.groupBy({ by: ["cargaId"], where: { cargaId: { in: ids }, status: "PENDENTE" }, _count: true }) : [];
  const docs = await documentosDosPedidos(Array.from(new Set(cargas.flatMap((c) => c.minutas.map((m) => m.pedidoVenda.id)))));
  const fotosDe = (chave?: string) => fotos.filter((x) => x.eventoChave === chave).map((x) => ({ id: x.id, tipo: x.tipo, tiradaEm: x.tiradaEm.toISOString(), autor: x.autor }));
  const hoje = diaSP(new Date());
  return cargas.map((c) => {
    const doEvento = eventos.filter((e) => e.cargaId === c.id);
    const entregas = c.minutas.map((m) => {
      const ev = doEvento.filter((e) => e.minutaId === m.id && (e.tipo === "ENTREGUE" || e.tipo === "NAO_ENTREGUE")).at(-1);
      const p = m.pedidoVenda;
      const aberto = round2(p.contasReceber.reduce((s, t) => s + n(t.valorOriginal) - n(t.valorPago), 0));
      return {
        id: m.id, numero: m.numero, status: (m.status === "CANCELADA" ? "NAO_ENTREGUE" : m.status) as CargaPdv["entregas"][number]["status"], ordem: m.ordemEntrega ?? 0,
        pedido: { id: p.id, numero: p.numero, codigo: p.pdvNumero }, cliente: cliente(p.cliente), endereco: endereco(p, p.cliente), documento: docs.get(p.id)!,
        receber: p.cobrarNaEntrega && !semFin ? aberto : 0, condicao: p.condicaoPagamento,
        itens: m.itens.map((i) => ({ id: i.id, descricao: i.item.descricao, codigo: i.item.codigo, un: un(i.item), quantidade: n(i.quantidade), carregado: i.carregado, peso: n(i.item.pesoBruto) || null })),
        evento: ev ? { em: ev.feitoEm.toISOString(), por: ev.responsavel, pessoa: ev.pessoa, motivo: ev.motivo, recebido: ev.recebido as Record<string, number> | null, fotos: fotosDe(ev.chave) } : null,
      };
    });
    const carga = doEvento.find((e) => e.tipo === "CARREGADO"), saida = doEvento.find((e) => e.tipo === "SAIDA");
    const recebido: Record<string, number> = {};
    for (const e of doEvento) if (e.tipo === "ENTREGUE") for (const [k, v] of Object.entries((e.recebido ?? {}) as Record<string, number>)) recebido[k] = round2((recebido[k] ?? 0) + v);
    const marcados = entregas.flatMap((e) => e.itens);
    const dia = c.dataSaida.toISOString().slice(0, 10);
    return {
      id: c.id, numero: c.numero, status: c.status as CargaPdv["status"], data: dia, hora: c.horaPrevista, motorista: { id: c.motorista.id, nome: c.motorista.nome, fone: c.motorista.telefone },
      placa: c.placa, veiculo: c.veiculo, pesoMax: n(c.pesoMax) || null, carregadaEm: c.carregadaEm?.toISOString() ?? null, carregadaPor: c.carregadaPor, saiuEm: c.saiuEm?.toISOString() ?? null, encerradaEm: c.encerradaEm?.toISOString() ?? null,
      dinheiroEm: c.dinheiroEm?.toISOString() ?? null, dinheiroPor: c.dinheiroPor,
      progresso: { feitos: c.status === "MONTADA" ? marcados.filter((i) => i.carregado).length : marcados.length, total: marcados.length },
      faltaNota: entregas.filter((e) => e.status === "PENDENTE" && !e.documento.liberado).map((e) => e.pedido.numero),
      recebido, aConferir: retornos.find((r) => r.cargaId === c.id)?._count ?? 0, esquecida: c.status === "NA_RUA" && dia < hoje,
      fotosCarregamento: fotosDe(carga?.chave), fotosSaida: fotosDe(saida?.chave), entregas,
    };
  });
}

const MINUTA = {
  id: true, numero: true, status: true, ordemEntrega: true,
  pedidoVenda: { select: { id: true, numero: true, pdvNumero: true, cobrarNaEntrega: true, condicaoPagamento: true, ...SELECT_ENTREGA, cliente: CLIENTE, contasReceber: { where: { status: { in: ["ABERTA" as const, "PARCIAL" as const, "VENCIDA" as const] } }, select: { valorOriginal: true, valorPago: true } } } },
  itens: { select: { id: true, quantidade: true, carregado: true, item: ITEM } },
} satisfies Prisma.MinutaSelect;

/** O que saiu do esperado nos últimos `dias`: faltou, quebrou, não entregou, saldo que o sistema não tinha. */
export async function ocorrenciasDaLoja(empresaId: string, dias = 30): Promise<OcorrenciaPdv[]> {
  const desde = new Date(Date.now() - dias * 86_400_000);
  const [eventos, retornos] = await Promise.all([
    db.pdvEvento.findMany({ where: { empresaId, feitoEm: { gte: desde }, tipo: { in: ["CARREGADO", "SAIDA", "ENTREGUE", "NAO_ENTREGUE", "RETIRADO", "PRESTACAO", "ENTRADA", "CORRECAO_ENTRADA"] } }, orderBy: { feitoEm: "desc" }, take: 1500 }),
    db.pdvRetorno.findMany({ where: { empresaId, createdAt: { gte: desde } } }),
  ]);
  const tem = (v: string | null): v is string => !!v;
  type Linha = { itemId: string; saiu?: number; recebida: number; motivo?: string | null };
  const [pedidos, cargas, itens] = await Promise.all([
    db.pedidoVenda.findMany({ where: { id: { in: eventos.map((e) => e.pedidoVendaId).filter(tem) } }, select: { id: true, numero: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } }),
    db.pdvCarga.findMany({ where: { id: { in: eventos.map((e) => e.cargaId).filter(tem) } }, select: { id: true, numero: true, motorista: { select: { nome: true } } } }),
    db.item.findMany({ where: { id: { in: retornos.map((r) => r.itemId) } }, select: { id: true, descricao: true } }),
  ]);
  const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const r: OcorrenciaPdv[] = [];
  for (const e of eventos) {
    const p = pedidos.find((x) => x.id === e.pedidoVendaId), c = cargas.find((x) => x.id === e.cargaId);
    const por = (tipo: string, texto: string, pendente = false) => r.push({
      id: `${e.id}-${r.length}`, em: e.feitoEm.toISOString(), tipo, texto, pendente, pedido: p ? { id: p.id, numero: p.numero } : null, cliente: p ? p.cliente.nomeFantasia || p.cliente.razaoSocial : null,
      carga: c?.numero ?? null, quem: e.responsavel,
    });
    const d = (e.detalhe ?? {}) as { semSaldo?: string[]; diferenca?: number; alerta?: string; observacao?: string };
    if (d.observacao) por("Observação", `${{ CARREGADO: "No carregamento", RETIRADO: "Na retirada", ENTRADA: "Na entrada" }[e.tipo] ?? "Do app"}: ${d.observacao}`);
    if (d.semSaldo?.length) por("Saldo", `Saiu sem saldo no sistema: ${d.semSaldo.join(", ")}. Confira a contagem.`);
    if (e.tipo === "CARREGADO") { const f = (e.itens as { faltou?: { item: string; quantidade: number; motivo?: string | null }[] } | null)?.faltou; if (f?.length) por("Faltou material", f.map((x) => `${num(x.quantidade)} de ${x.item}${x.motivo ? ` (${x.motivo.toLowerCase()})` : ""}`).join("; ")); }
    if (e.tipo === "PRESTACAO" && d.diferenca) por("Dinheiro", `${d.diferenca < 0 ? "Faltaram" : "Sobraram"} ${Math.abs(d.diferenca).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} no dinheiro do motorista.`);
    if (e.tipo === "ENTRADA" && d.alerta) por("Entrada", d.alerta);
    if (e.tipo === "CORRECAO_ENTRADA") por("Entrada", `Entrada corrigida: ${e.motivo ?? ""}`);
    if (e.tipo === "ENTREGUE" || e.tipo === "NAO_ENTREGUE") {
      const meus = retornos.filter((x) => x.eventoChave === e.chave);
      if (e.tipo === "ENTREGUE" && !(e.itens as Linha[] | null)?.some?.((l) => (l.saiu ?? 0) > l.recebida)) continue;
      const texto = meus.map((x) => {
        const nome = itens.find((i) => i.id === x.itemId)?.descricao ?? "Produto", q = n(x.quantidade), bom = n(x.conferido);
        return `${num(q)} de ${nome}${x.status === "PENDENTE" ? "" : bom >= q ? " (voltou bom)" : bom <= 0 ? " (perda)" : ` (${num(bom)} bom, ${num(r3(q - bom))} perda)`}${e.tipo === "ENTREGUE" && x.motivo ? `: ${x.motivo}` : ""}`;
      }).join("; ");
      por(e.tipo === "NAO_ENTREGUE" ? "Não entregue" : "Entrega parcial", [e.tipo === "NAO_ENTREGUE" ? e.motivo : null, texto].filter(Boolean).join(" · "), meus.some((x) => x.status === "PENDENTE"));
    }
  }
  return r;
}
