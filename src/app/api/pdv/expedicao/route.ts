export const dynamic = "force-dynamic";
// PDV › Expedição: o que já foi pago no caixa e ainda falta sair — retirada no
// depósito (vale-retirada) e entrega. As minutas nascem no caixa (pago) ou em
// Expedição › Itens pendentes (a prazo); a saída é a regra das minutas do Faturamento.
import { NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { enderecoDeEntrega, SELECT_ENTREGA } from "@/lib/pdv/endereco-entrega";

export async function GET() {
  const auth = await requireModuloOuPermissao(null, "pdv.expedicao.ver");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const desde = new Date(Date.now() - 2 * 24 * 3600 * 1000); // entregues recentes, para conferência
  const minutas = await db.minuta.findMany({
    where: {
      empresaId,
      pedidoVenda: { pdvChave: { not: null } },
      OR: [{ status: { in: ["PENDENTE", "SAIU_PARA_ENTREGA"] } }, { status: "ENTREGUE", updatedAt: { gte: desde }, tipo: { in: ["RETIRADA", "ENTREGA"] }, observacoes: { startsWith: "PDV" } }],
    },
    orderBy: { createdAt: "asc" },
    take: 300,
    select: {
      id: true, numero: true, tipo: true, status: true, createdAt: true, updatedAt: true, dataEntrega: true,
      motorista: { select: { id: true, nome: true } }, localEstoque: { select: { nome: true } }, placa: true, ordemEntrega: true,
      pedidoVenda: {
        select: {
          id: true, numero: true, pdvNumero: true, observacoes: true, necessidadePagamento: true, ...SELECT_ENTREGA,
          cliente: { select: { razaoSocial: true, nomeFantasia: true, telefone: true, logradouro: true, numero: true, bairro: true, cidade: true } },
        },
      },
      itens: { select: { id: true, quantidade: true, item: { select: { codigo: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } } } },
    },
  });
  return NextResponse.json({
    data: minutas.map((m) => ({
      id: m.id, numero: m.numero, tipo: m.tipo, status: m.status, criadaEm: m.createdAt, atualizadaEm: m.updatedAt,
      motorista: m.motorista?.nome ?? null, motoristaId: m.motorista?.id ?? null, placa: m.placa, ordemEntrega: m.ordemEntrega,
      dataEntrega: m.dataEntrega ? m.dataEntrega.toISOString().slice(0, 10) : null, local: m.localEstoque?.nome ?? null, aPrazo: m.pedidoVenda.necessidadePagamento === "A_PRAZO",
      pedido: { id: m.pedidoVenda.id, numero: m.pedidoVenda.numero, codigo: m.pedidoVenda.pdvNumero },
      cliente: {
        nome: m.pedidoVenda.cliente.nomeFantasia || m.pedidoVenda.cliente.razaoSocial, telefone: m.pedidoVenda.cliente.telefone,
        endereco: (() => { const e = enderecoDeEntrega(m.pedidoVenda, m.pedidoVenda.cliente); return [e.endereco, e.bairro, e.cidade, e.referencia].filter(Boolean).join(", ") || null; })(),
      },
      itens: m.itens.map((i) => ({ id: i.id, codigo: i.item.codigo, descricao: i.item.descricao, un: i.item.unidade?.sigla ?? i.item.unidadeMedida ?? "", quantidade: n(i.quantidade) })),
    })),
  });
}
