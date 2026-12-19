// Material que voltou no caminhão e espera a conferência do estoquista.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import type { RetornoPdv } from "./tipos-expedicao";

export async function retornosPendentes(empresaId: string): Promise<RetornoPdv[]> {
  const rs = await db.pdvRetorno.findMany({ where: { empresaId, status: "PENDENTE" }, orderBy: { createdAt: "asc" } });
  if (rs.length === 0) return [];
  const tem = (v: string | null): v is string => !!v;
  const [itens, cargas, pedidos] = await Promise.all([
    db.item.findMany({ where: { id: { in: rs.map((r) => r.itemId) } }, select: { id: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } }),
    db.pdvCarga.findMany({ where: { id: { in: rs.map((r) => r.cargaId).filter(tem) } }, select: { id: true, numero: true } }),
    db.pedidoVenda.findMany({ where: { id: { in: rs.map((r) => r.pedidoVendaId).filter(tem) } }, select: { id: true, numero: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } }),
  ]);
  return rs.map((r) => {
    const i = itens.find((x) => x.id === r.itemId), p = pedidos.find((x) => x.id === r.pedidoVendaId);
    return { id: r.id, eventoChave: r.eventoChave, item: { id: r.itemId, descricao: i?.descricao ?? "Produto", un: i?.unidade?.sigla ?? i?.unidadeMedida ?? "" }, quantidade: n(r.quantidade), motivo: r.motivo, carga: cargas.find((c) => c.id === r.cargaId)?.numero ?? null, pedido: p?.numero ?? null, cliente: p ? p.cliente.nomeFantasia || p.cliente.razaoSocial : null, em: r.createdAt.toISOString() };
  });
}
