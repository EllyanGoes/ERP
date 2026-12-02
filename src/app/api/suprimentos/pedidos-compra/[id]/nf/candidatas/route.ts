export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo as db } from "@/lib/prisma";
import { dadosDaChave } from "@/lib/fiscal/entrada";

// GET /api/suprimentos/pedidos-compra/{id}/nf/candidatas?q=&todos=1
// "Vincular NF → Já está no radar fiscal": NF-e recebidas da empresa do pedido,
// por padrão só do CNPJ do fornecedor, ordenadas pela proximidade de valor e
// data com o DE (ou o pedido). Busca por número, chave, valor ou emitente.
// Notas já vinculadas a OUTRA compra vêm marcadas (a tela avisa).
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const pedido = await prisma.pedidoCompra.findUnique({
    where: { id: params.id },
    select: {
      id: true, empresaId: true, valorTotal: true, createdAt: true,
      fornecedor: { select: { cpfCnpj: true, razaoSocial: true, nomeFantasia: true } },
      conferencia: { select: { vrTotal: true, dtEmissao: true, dataConferencia: true, fornecedor: { select: { cpfCnpj: true } } } },
    },
  });
  if (!pedido) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const sp = req.nextUrl.searchParams;
  const cnpj = (pedido.conferencia?.fornecedor?.cpfCnpj ?? pedido.fornecedor?.cpfCnpj ?? "").replace(/\D/g, "");
  const todos = sp.get("todos") === "1" || !cnpj;
  const q = (sp.get("q") ?? "").trim();

  const where: Prisma.DocumentoFiscalRecebidoWhereInput = { empresaId: pedido.empresaId, tipoDocumento: { not: "CTE" } };
  if (!todos) where.emitenteCnpj = cnpj;
  if (q) {
    const dig = q.replace(/\D/g, "");
    const valor = /^[\d.]+,\d{1,2}$|^\d+(\.\d{1,2})?$/.test(q) ? Number(q.includes(",") ? q.replace(/\./g, "").replace(",", ".") : q) : null;
    where.OR = [
      { emitenteNome: { contains: q, mode: "insensitive" } },
      ...(dig.length >= 3 ? [{ chave: { contains: dig.length >= 20 ? dig : dig.padStart(9, "0") } }] : []),
      ...(valor != null && Number.isFinite(valor) ? [{ valorTotal: valor }] : []),
    ];
  }
  const notas = await db.documentoFiscalRecebido.findMany({ where, orderBy: { dataEmissao: "desc" }, take: 300 });

  const refValor = Number(pedido.conferencia?.vrTotal ?? pedido.valorTotal ?? 0) || null;
  const refData = (pedido.conferencia?.dtEmissao ?? pedido.conferencia?.dataConferencia ?? pedido.createdAt).getTime();
  const pcs = await db.pedidoCompra.findMany({ where: { id: { in: notas.map((n) => n.pedidoCompraId).filter((x): x is string => !!x) } }, select: { id: true, numero: true, numeroCompra: true } });
  const pn = new Map(pcs.map((p) => [p.id, p]));
  const data = notas.map((n) => {
    const v = n.valorTotal != null ? Number(n.valorTotal) : null;
    const difValor = refValor && v != null ? Math.abs(v - refValor) / refValor : 1;
    const difDias = n.dataEmissao ? Math.abs(n.dataEmissao.getTime() - refData) / 86_400_000 : 90;
    const dc = dadosDaChave(n.chave);
    const outra = n.pedidoCompraId && n.pedidoCompraId !== pedido.id ? pn.get(n.pedidoCompraId) : null;
    return {
      id: n.id, chave: n.chave, numero: dc?.numero ?? null, serie: dc?.serie ?? null, emitenteNome: n.emitenteNome, emitenteCnpj: n.emitenteCnpj,
      dataEmissao: n.dataEmissao, valorTotal: v, situacaoSefaz: n.situacaoSefaz, manifestacao: n.manifestacao, temXml: !!n.xmlUrl,
      statusVinculo: n.statusVinculo, vinculadaAqui: n.pedidoCompraId === pedido.id,
      outraCompra: outra ? (outra.numeroCompra ?? outra.numero) : null,
      // Proximidade: diferença relativa de valor pesa mais que a de data (30 dias ≈ 100% do valor).
      score: (n.statusVinculo === "IGNORADA" ? 0.5 : 0) + (outra ? 1 : 0) + difValor * 3 + Math.min(difDias, 180) / 30 * 0.5 + (n.situacaoSefaz === "CANCELADA" ? 5 : 0),
      valorIgual: refValor != null && v != null && Math.abs(v - refValor) < 0.01,
    };
  }).sort((a, b) => a.score - b.score).slice(0, 60);
  return NextResponse.json({
    data, filtro: { cnpj, todos, fornecedor: pedido.fornecedor ? pedido.fornecedor.nomeFantasia || pedido.fornecedor.razaoSocial : null },
    referencia: { valor: refValor, data: new Date(refData) },
  });
}
