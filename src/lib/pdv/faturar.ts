// PDV › "Faturar a prazo": o pedido não passa pelo caixa. Confirma (o título
// nasce no Contas a Receber pela condição, via mudarStatusPedidoVenda) e cria
// as minutas PENDENTES na hora, para a Expedição só conferir e dar a saída.
// Idempotente: reenvio do aparelho não confirma nem cria minuta de novo.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { mudarStatusPedidoVenda } from "@/lib/pedido-venda-status";
import { recomputarStatusPedido } from "@/lib/pedido-totais";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { generateSimpleDocNumber } from "@/lib/utils";

export type Faturado = { minutas: string[]; erro: string | null };

export async function faturarEExpedir(pedidoVendaId: string, perfil: string | null | undefined): Promise<Faturado> {
  const pedido = await db.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: {
      id: true, empresaId: true, status: true, necessidadePagamento: true, intragrupo: true,
      itens: { select: { id: true, itemId: true, quantidade: true, pdvSaida: true } },
      minutas: { where: { status: { not: "CANCELADA" } }, select: { numero: true } },
    },
  });
  if (!pedido || pedido.necessidadePagamento !== "A_PRAZO" || pedido.intragrupo) return { minutas: [], erro: null };
  if (pedido.status === "CANCELADO") return { minutas: [], erro: null };

  if (pedido.status === "ORCAMENTO") {
    const r = await mudarStatusPedidoVenda({ pedidoVendaId, novoStatus: "CONFIRMADO", perfil });
    if (!r.ok) return { minutas: [], erro: r.error };
  }
  if (pedido.minutas.length > 0) return { minutas: pedido.minutas.map((m) => m.numero), erro: null };

  // Leva agora e retira no depósito saem pela retirada; entrega, pela entrega.
  const grupos = [
    { tipo: "RETIRADA" as const, obs: "PDV — faturado a prazo (retirada)", itens: pedido.itens.filter((i) => (i.pdvSaida ?? "AGORA") !== "ENTREGA") },
    { tipo: "ENTREGA" as const, obs: "PDV — faturado a prazo (entrega)", itens: pedido.itens.filter((i) => i.pdvSaida === "ENTREGA") },
  ].filter((g) => g.itens.length > 0);
  const numeros: string[] = [];
  for (let i = 0; i < grupos.length; i++) numeros.push(generateSimpleDocNumber("MIN", await proximaSequenciaDaEmpresa(pedido.empresaId, "MIN")));

  const criadas = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT id FROM "PedidoVenda" WHERE id = ${pedidoVendaId} FOR UPDATE`;
    // Outro envio da mesma venda pode ter criado enquanto este esperava a trava.
    const ja = await tx.minuta.findMany({ where: { pedidoVendaId, status: { not: "CANCELADA" } }, select: { numero: true } });
    if (ja.length > 0) return ja.map((m) => m.numero);
    const feitas: string[] = [];
    for (let i = 0; i < grupos.length; i++) {
      const g = grupos[i];
      const m = await tx.minuta.create({
        data: {
          numero: numeros[i], empresaId: pedido.empresaId, pedidoVendaId, tipo: g.tipo, status: "PENDENTE", observacoes: g.obs,
          itens: { create: g.itens.map((it) => ({ empresaId: pedido.empresaId, pedidoVendaItemId: it.id, itemId: it.itemId, quantidade: it.quantidade })) },
        },
        select: { numero: true },
      });
      feitas.push(m.numero);
    }
    await recomputarStatusPedido(tx, pedidoVendaId);
    return feitas;
  });
  return { minutas: criadas, erro: null };
}
