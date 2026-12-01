export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// PATCH { statusVinculo?: "NOVA"|"IGNORADA", pedidoCompraId?: string|null } — vínculo manual / ignorar.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const nota = await db.documentoFiscalRecebido.findFirst({ where: { id, empresaId }, select: { id: true, chave: true } });
  if (!nota) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  if (b.pedidoCompraId !== undefined) {
    if (b.pedidoCompraId) {
      const pc = await db.pedidoCompra.findFirst({ where: { id: b.pedidoCompraId, empresaId }, select: { id: true } });
      if (!pc) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
      await db.documentoFiscalRecebido.update({ where: { id }, data: { pedidoCompraId: pc.id, statusVinculo: "VINCULADA", atualizadoPor: auth.session.nome } });
      // Chave da NF no documento de entrada do pedido (se ainda não tiver).
      await db.conferenciaCompra.updateMany({ where: { pedidoId: pc.id, chaveNFe: null }, data: { chaveNFe: nota.chave } });
    } else {
      await db.documentoFiscalRecebido.update({ where: { id }, data: { pedidoCompraId: null, statusVinculo: "NOVA", atualizadoPor: auth.session.nome } });
    }
  } else if (b.statusVinculo === "IGNORADA" || b.statusVinculo === "NOVA") {
    await db.documentoFiscalRecebido.update({ where: { id }, data: { statusVinculo: b.statusVinculo, atualizadoPor: auth.session.nome } });
  } else return NextResponse.json({ error: "Nada para alterar." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
