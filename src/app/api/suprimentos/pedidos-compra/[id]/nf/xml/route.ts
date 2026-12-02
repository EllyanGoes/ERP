export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo as db } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";

// GET /api/suprimentos/pedidos-compra/{id}/nf/xml — XML completo da NF do radar
// fiscal vinculada a este pedido (para "Conferir/importar pelo XML" no DE, sem
// exigir acesso ao módulo Fiscal). Texto puro.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("compras");
  if (!auth.ok) return auth.response;
  const pedido = await prisma.pedidoCompra.findUnique({ where: { id: params.id }, select: { id: true, empresaId: true, nfRecebidaId: true, conferencia: { select: { chaveNFe: true } } } });
  if (!pedido) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const nota = await db.documentoFiscalRecebido.findFirst({
    where: { empresaId: pedido.empresaId, xmlUrl: { not: null }, OR: [{ pedidoCompraId: pedido.id }, ...(pedido.nfRecebidaId ? [{ id: pedido.nfRecebidaId }] : []), ...(pedido.conferencia?.chaveNFe ? [{ chave: pedido.conferencia.chaveNFe }] : [])] },
    orderBy: { updatedAt: "desc" }, select: { chave: true, xmlUrl: true },
  });
  if (!nota?.xmlUrl) return NextResponse.json({ error: "Esta compra não tem NF do radar fiscal com XML completo." }, { status: 404 });
  const s = await streamBlob(nota.xmlUrl);
  if (!s) return NextResponse.json({ error: "Arquivo XML não encontrado." }, { status: 404 });
  return new NextResponse(s.stream, { headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `inline; filename="NFe${nota.chave}.xml"` } });
}
