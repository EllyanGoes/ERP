export const dynamic = "force-dynamic";
// PDV › Expedição › Itens pendentes: o que os pedidos do PDV ainda devem, item a
// item. Saldo = pedido − o que já está em minuta ativa (pendente, saiu ou
// entregue), para não minutar a mesma quantidade duas vezes. Junto vêm os locais
// de estoque e os motoristas, para gerar a entrega e montar a carga.
import { NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { enderecoDeEntrega, SELECT_ENTREGA } from "@/lib/pdv/endereco-entrega";

const EPS = 1e-6;

export async function GET() {
  const auth = await requireModuloOuPermissao(null, "pdv.expedicao.ver");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const [pedidos, locais, motoristas] = await Promise.all([
    db.pedidoVenda.findMany({
      where: { empresaId, pdvChave: { not: null }, status: { in: ["CONFIRMADO", "EM_AGENDAMENTO"] }, estoqueOrigemEmpresaId: null },
      orderBy: { dataEmissao: "asc" },
      take: 500,
      select: {
        id: true, numero: true, pdvNumero: true, dataEmissao: true, ...SELECT_ENTREGA,
        cliente: { select: { razaoSocial: true, nomeFantasia: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true } },
        itens: {
          select: {
            id: true, itemId: true, quantidade: true, pdvSaida: true,
            item: { select: { codigo: true, descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } },
            minutaItens: { where: { minuta: { status: { not: "CANCELADA" } } }, select: { quantidade: true, minuta: { select: { status: true } } } },
          },
        },
      },
    }),
    db.localEstoque.findMany({ where: { empresaId, ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    db.motorista.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
  ]);

  const itens = pedidos.flatMap((p) => p.itens.map((i) => {
    const quantidade = n(i.quantidade);
    const entregue = i.minutaItens.filter((m) => m.minuta.status === "ENTREGUE").reduce((s, m) => s + n(m.quantidade), 0);
    const minutado = i.minutaItens.reduce((s, m) => s + n(m.quantidade), 0);
    const c = p.cliente;
    const e = enderecoDeEntrega(p, c);
    return {
      id: i.id, itemId: i.itemId,
      pedido: { id: p.id, numero: p.numero, codigo: p.pdvNumero },
      vendidoEm: p.dataEmissao,
      opcao: i.pdvSaida === "ENTREGA" ? "ENTREGA" as const : "RETIRADA" as const,
      levaAgora: i.pdvSaida === "AGORA",
      quantidade, entregue, emEntrega: Math.round((minutado - entregue) * 1000) / 1000,
      saldo: Math.round((quantidade - minutado) * 1000) / 1000,
      produto: { codigo: i.item.codigo, descricao: i.item.descricao, un: i.item.unidade?.sigla ?? i.item.unidadeMedida ?? "" },
      cliente: {
        nome: c.nomeFantasia || c.razaoSocial,
        endereco: [e.endereco, e.referencia].filter(Boolean).join(" · ") || null,
        bairro: e.bairro, cidade: e.cidade, uf: e.uf,
      },
    };
  })).filter((i) => i.saldo > EPS);

  return NextResponse.json({ data: { itens, locais, motoristas } });
}
