export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET ?q= — conversas da empresa ativa, mais recentes primeiro.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("pdv.whatsapp");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const dig = q?.replace(/\D/g, "");
  const conversas = await db.waConversa.findMany({
    where: {
      empresaId,
      ...(q ? { contato: { OR: [{ nomePerfil: { contains: q, mode: "insensitive" } }, ...(dig ? [{ telefone: { contains: dig } }] : []), { lead: { nome: { contains: q, mode: "insensitive" } } }] } } : {}),
    },
    orderBy: { ultimaMensagemEm: { sort: "desc", nulls: "last" } },
    take: 200,
    include: {
      contato: { include: { lead: { select: { id: true, nome: true, status: true } } } },
      canalOrigem: { select: { nome: true, tipo: true } },
      mensagens: { orderBy: { enviadaEm: "desc" }, take: 1, select: { texto: true, tipo: true, direcao: true } },
    },
  });
  const numero = await db.waNumero.findUnique({ where: { empresaId }, select: { numeroExibicao: true, ultimoEventoEm: true, ativo: true } });
  return NextResponse.json({
    numero,
    data: conversas.map((c) => ({
      id: c.id, telefone: c.contato.telefone, nome: c.contato.lead?.nome ?? c.contato.nomePerfil, nomePerfil: c.contato.nomePerfil,
      lead: c.contato.lead, clienteId: c.contato.clienteId, canal: c.canalOrigem, naoLidas: c.naoLidas,
      ultimaMensagemEm: c.ultimaMensagemEm, ultima: c.mensagens[0] ?? null,
    })),
  });
}
