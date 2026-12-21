// PDV › "Faturar a prazo": o pedido não passa pelo caixa. Confirma o pedido (o
// título nasce no Contas a Receber pela condição, via mudarStatusPedidoVenda).
// Nenhum material sai aqui: a retirada baixa o estoque quando é confirmada e a
// entrega, quando o caminhão sai (Expedição e apps).
// Idempotente: reenvio do aparelho não confirma de novo.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { mudarStatusPedidoVenda } from "@/lib/pedido-venda-status";
import { decimalToNumber as n } from "@/lib/utils";
import { criarMinutaRetirada } from "./expedir";

/** erro = não faturou. aviso = faturou, mas algo ficou para conferir. */
export type Faturado = { erro: string | null; aviso?: string | null };

export async function faturarPedidoPdv(pedidoVendaId: string, perfil: string | null | undefined): Promise<Faturado> {
  const pedido = await db.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: { status: true, necessidadePagamento: true, intragrupo: true, empresaId: true, criadoPor: true, estoqueOrigemEmpresaId: true, itens: { select: { id: true, quantidade: true, pdvSaida: true, pdvLiberar: true } } },
  });
  if (!pedido || pedido.necessidadePagamento !== "A_PRAZO" || pedido.intragrupo || pedido.status !== "ORCAMENTO") return { erro: null };
  const r = await mudarStatusPedidoVenda({ pedidoVendaId, novoStatus: "CONFIRMADO", perfil });
  if (!r.ok) return { erro: r.error };
  // Faturado: a retirada que o vendedor liberou já vai para o estoquista.
  const liberar = pedido.estoqueOrigemEmpresaId ? [] : pedido.itens.filter((i) => i.pdvSaida && i.pdvSaida !== "ENTREGA").map((i) => ({ id: i.id, quantidade: n(i.pdvLiberar ?? i.quantidade) })).filter((i) => i.quantidade > 0);
  if (liberar.length) {
    try { await db.$transaction((tx) => criarMinutaRetirada(tx, { empresaId: pedido.empresaId, pedidoId: pedidoVendaId, itens: liberar, por: pedido.criadoPor })); }
    catch (e) { console.error("[pdv/faturar] minuta de retirada", e); return { erro: null, aviso: "Faturado, mas a retirada não foi liberada: libere pelo pedido." }; }
  }
  return { erro: null };
}
