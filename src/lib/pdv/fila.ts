// Pedidos esperando pagamento: mesma regra da fila do Caixa (?pdv=1 em
// /api/pedidos-venda), no formato que o aparelho guarda.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { FORMA_CREDITO, round2 } from "./calculo";
import type { PdvPedidoFila, PdvSaida } from "./tipos";

export async function filaDoCaixa(empresaId: string): Promise<PdvPedidoFila[]> {
  const pedidos = await db.pedidoVenda.findMany({
    where: {
      empresaId, status: { in: ["ORCAMENTO", "CONFIRMADO"] }, intragrupo: false,
      minutas: { none: { status: { not: "CANCELADA" } } }, contasReceber: { none: { status: "PAGA" } }, creditosUsados: { none: {} },
      // Faturado a prazo (confirmado sem passar pelo caixa): recebe no financeiro.
      NOT: { necessidadePagamento: "A_PRAZO", status: "CONFIRMADO" },
    },
    orderBy: { createdAt: "desc" }, take: 100,
    select: {
      id: true, numero: true, pdvNumero: true, createdAt: true, valorTotal: true, formaPagamento: true, condicaoPagamento: true,
      necessidadePagamento: true, necessidadeEntrega: true, observacoes: true, pdvRecebimento: true, clienteId: true, valorFrete: true, cpfNota: true,
      cliente: { select: { razaoSocial: true, nomeFantasia: true } }, pagamentos: { select: { forma: true, valor: true } },
      itens: { select: { itemId: true, quantidade: true, precoUnitario: true, valorDesconto: true, valorTotal: true, pdvSaida: true, pdvLiberar: true, item: { select: { codigo: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } } } },
    },
  });
  return pedidos.map((p) => ({
    id: p.id, numero: p.numero, pdvNumero: p.pdvNumero, emitidoEm: p.createdAt.toISOString(),
    clienteId: p.clienteId, frete: n(p.valorFrete), cpfNota: p.cpfNota, clienteNome: p.cliente.nomeFantasia || p.cliente.razaoSocial, total: n(p.valorTotal),
    credito: round2(p.pagamentos.filter((x) => x.forma === FORMA_CREDITO).reduce((s, x) => s + n(x.valor), 0)),
    forma: p.pagamentos.find((x) => x.forma !== FORMA_CREDITO)?.forma ?? (p.pagamentos.length ? null : p.formaPagamento),
    condicao: p.condicaoPagamento, prazo: p.necessidadePagamento === "A_PRAZO",
    entrega: p.necessidadeEntrega === "ENTREGA" ? "ENTREGA" : "RETIRADA", observacoes: p.observacoes, conferir: !!p.pdvRecebimento,
    itens: p.itens.map((i) => ({
      itemId: i.itemId, codigo: i.item.codigo, descricao: i.item.descricao, un: i.item.unidade?.sigla || i.item.unidadeMedida,
      quantidade: n(i.quantidade), precoUnitario: n(i.precoUnitario), valorDesconto: n(i.valorDesconto), valorTotal: n(i.valorTotal), saida: (i.pdvSaida as PdvSaida | null) ?? undefined, liberar: i.pdvLiberar == null ? null : n(i.pdvLiberar),
    })),
  }));
}
