export const dynamic = "force-dynamic";
// PDV › Fiscal: pedidos do PDV desta loja e as notas deles. A emissão é a do
// módulo Fiscal (Notas Emitidas), aberta em popup a partir do pedido.
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { empresaDaSessao } from "@/lib/pdv/servidor";

export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const dias = Math.min(180, Math.max(1, Number(req.nextUrl.searchParams.get("dias")) || 30));
  const desde = new Date(Date.now() - dias * 24 * 3600 * 1000);
  const pedidos = await db.pedidoVenda.findMany({
    where: { empresaId, pdvChave: { not: null }, status: { notIn: ["CANCELADO", "ORCAMENTO"] }, dataEmissao: { gte: desde } },
    orderBy: [{ dataEmissao: "desc" }, { createdAt: "desc" }],
    take: 500,
    select: {
      id: true, numero: true, pdvNumero: true, dataEmissao: true, valorTotal: true, documentoFiscal: true, cpfNota: true,
      cliente: { select: { razaoSocial: true, nomeFantasia: true, cpfCnpj: true } },
    },
  });
  const notas = await db.notaFiscal.findMany({
    where: { pedidoVendaId: { in: pedidos.map((p) => p.id) } },
    orderBy: { dataEmissao: "desc" },
    select: { id: true, pedidoVendaId: true, modelo: true, serie: true, numero: true, status: true, dataEmissao: true, vTotal: true, chave: true },
  });
  return NextResponse.json({
    data: pedidos.map((p) => ({
      id: p.id, numero: p.numero, codigo: p.pdvNumero, dia: p.dataEmissao.toISOString().slice(0, 10), total: n(p.valorTotal),
      documento: p.documentoFiscal ?? "INTERNO",
      cliente: p.cliente.nomeFantasia || p.cliente.razaoSocial, doc: p.cpfNota || p.cliente.cpfCnpj || null,
      notas: notas.filter((x) => x.pedidoVendaId === p.id).map((x) => ({
        id: x.id, modelo: x.modelo, serie: x.serie, numero: x.numero > 0 ? x.numero : null, status: x.status, total: n(x.vTotal), chave: x.chave,
      })),
    })),
  });
}
