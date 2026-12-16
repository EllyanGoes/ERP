export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET — mensagens da conversa (marca como lida) + ficha do lead/cliente.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("pdv.whatsapp");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const c = await db.waConversa.findFirst({
    where: { id: params.id, empresaId },
    include: {
      contato: { include: { lead: { select: { id: true, nome: true, status: true, etapa: { select: { nome: true } }, linkCanal: { select: { nome: true, tipo: true } } } } } },
      canalOrigem: { select: { nome: true, tipo: true, codigo: true } },
      mensagens: { orderBy: { enviadaEm: "asc" }, take: 500 },
    },
  });
  if (!c) return NextResponse.json({ error: "Conversa não encontrada" }, { status: 404 });
  if (c.naoLidas) await db.waConversa.update({ where: { id: c.id }, data: { naoLidas: 0 } });
  const cliente = c.contato.clienteId
    ? await db.cliente.findUnique({ where: { id: c.contato.clienteId }, select: { id: true, razaoSocial: true, nomeFantasia: true } })
    : null;
  const pedidos = await db.pedidoVenda.findMany({
    where: { empresaId, OR: [{ waConversaId: c.id }, ...(cliente ? [{ clienteId: cliente.id }] : [])] }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, numero: true, status: true, valorTotal: true, createdAt: true },
  });
  return NextResponse.json({ data: { ...c, cliente, pedidos } });
}
