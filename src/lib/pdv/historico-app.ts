// App do estoquista › Histórico: o que esta pessoa registrou nos últimos 30 dias
// (carregamentos, retiradas e entradas), com as minutas, itens, observação e fotos.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import type { Acesso } from "./acesso";

export type ItemHistorico = { descricao: string; quantidade: number; un: string };
export type MinutaHistorico = { numero: string; tipo: "ENTREGA" | "RETIRADA"; status: string; pedido: string | null; cliente: string | null; itens: ItemHistorico[] };
export type RegistroHistorico = {
  id: string; tipo: "CARREGADO" | "RETIRADO" | "ENTRADA"; em: string; titulo: string; sub: string;
  pessoa: string | null; placa: string | null; observacao: string | null;
  faltou: { item: string; quantidade: number; motivo: string | null }[];
  minutas: MinutaHistorico[]; entrada: { item: string; quantidade: number; local: string; origem: string; documento: string | null } | null;
  fotos: { id: string; tipo: string; em: string }[];
};

const ITENS = { select: { quantidade: true, item: { select: { descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } }, unidade: { select: { sigla: true } } } } as const;
const MINUTA = {
  select: {
    numero: true, tipo: true, status: true, cargaId: true,
    pedidoVenda: { select: { numero: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } },
    itens: ITENS,
  },
} as const;
type MinutaSel = { numero: string; tipo: "ENTREGA" | "RETIRADA"; status: string; pedidoVenda: { numero: string; cliente: { razaoSocial: string; nomeFantasia: string | null } } | null; itens: { quantidade: unknown; item: { descricao: string; unidadeMedida: string; unidade: { sigla: string } | null }; unidade: { sigla: string } | null }[] };

const minutaDe = (m: MinutaSel): MinutaHistorico => ({
  numero: m.numero, tipo: m.tipo, status: m.status, pedido: m.pedidoVenda?.numero ?? null,
  cliente: m.pedidoVenda ? m.pedidoVenda.cliente.nomeFantasia || m.pedidoVenda.cliente.razaoSocial : null,
  itens: m.itens.map((i) => ({ descricao: i.item.descricao, quantidade: n(i.quantidade as never), un: i.unidade?.sigla ?? i.item.unidade?.sigla ?? i.item.unidadeMedida })),
});

export async function historicoDoApp(a: Acesso): Promise<RegistroHistorico[]> {
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const eventos = await db.pdvEvento.findMany({
    where: { empresaId: a.empresaId, usuarioId: a.session.sub, tipo: { in: ["CARREGADO", "RETIRADO", "ENTRADA"] }, feitoEm: { gte: desde } },
    orderBy: { feitoEm: "desc" }, take: 80,
  });
  const ids = (k: "cargaId" | "minutaId") => Array.from(new Set(eventos.map((e) => e[k]).filter((x): x is string => !!x)));
  const [cargas, minutas, fotos] = await Promise.all([
    db.pdvCarga.findMany({ where: { id: { in: ids("cargaId") } }, select: { id: true, numero: true, placa: true, veiculo: true, motorista: { select: { nome: true } }, minutas: { ...MINUTA, where: { status: { not: "CANCELADA" } }, orderBy: { numero: "asc" } } } }),
    db.minuta.findMany({ where: { id: { in: ids("minutaId") } }, select: { id: true, ...MINUTA.select } }),
    db.pdvFoto.findMany({ where: { empresaId: a.empresaId, eventoChave: { in: eventos.map((e) => e.chave) } }, select: { id: true, eventoChave: true, tipo: true, tiradaEm: true }, orderBy: { tiradaEm: "asc" } }),
  ]);
  return eventos.map((e) => {
    const d = (e.detalhe ?? {}) as { observacao?: string; item?: string; quantidade?: number; local?: string; origem?: string; documento?: string | null };
    const base = {
      id: e.id, em: e.feitoEm.toISOString(), pessoa: e.pessoa, placa: e.placa, observacao: d.observacao ?? null,
      faltou: ((e.itens as { faltou?: { item: string; quantidade: number; motivo?: string | null }[] } | null)?.faltou ?? []).map((f) => ({ item: f.item, quantidade: f.quantidade, motivo: f.motivo ?? null })),
      fotos: fotos.filter((f) => f.eventoChave === e.chave).map((f) => ({ id: f.id, tipo: f.tipo, em: f.tiradaEm.toISOString() })),
      minutas: [] as MinutaHistorico[], entrada: null as RegistroHistorico["entrada"],
    };
    if (e.tipo === "CARREGADO") {
      const c = cargas.find((x) => x.id === e.cargaId);
      return { ...base, tipo: "CARREGADO" as const, titulo: `Carregamento ${c?.numero ?? ""}`.trim(), sub: [c?.motorista.nome, c?.veiculo, c?.placa].filter(Boolean).join(" · "), placa: c?.placa ?? null, minutas: (c?.minutas ?? []).map((m) => minutaDe(m as MinutaSel)) };
    }
    if (e.tipo === "RETIRADO") {
      const m = minutas.find((x) => x.id === e.minutaId);
      const mh = m ? minutaDe(m as MinutaSel) : null;
      return { ...base, tipo: "RETIRADO" as const, titulo: `Retirada ${mh?.numero ?? ""}`.trim(), sub: [mh?.cliente, mh?.pedido].filter(Boolean).join(" · "), minutas: mh ? [mh] : [] };
    }
    return {
      ...base, tipo: "ENTRADA" as const, titulo: `Entrada de ${d.item ?? "material"}`, sub: [d.origem === "FORNECEDOR" ? "Fornecedor" : "Produção", d.local].filter(Boolean).join(" · "),
      entrada: { item: d.item ?? "", quantidade: d.quantidade ?? 0, local: d.local ?? "", origem: d.origem ?? "", documento: d.documento ?? null },
    };
  });
}
