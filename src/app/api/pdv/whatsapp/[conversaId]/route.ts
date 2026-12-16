export const dynamic = "force-dynamic";
// Contato da conversa do WhatsApp para o Balcão (PDV › WhatsApp › "Fazer pedido
// no Balcão" abre /balcao?wa=<conversaId>). Só pelo id na URL: nome e telefone
// vêm daqui, da empresa do aparelho, nunca do endereço.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { terminalDaSessao } from "@/lib/pdv/servidor";

export async function GET(req: NextRequest, { params }: { params: { conversaId: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.vendas.inserir");
  if (!auth.ok) return auth.response;
  const t = await terminalDaSessao(auth.session, new URL(req.url).searchParams.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  const c = await db.waConversa.findFirst({
    where: { id: params.conversaId, empresaId: t.terminal.empresaId },
    select: { id: true, contato: { select: { telefone: true, nomePerfil: true, clienteId: true, lead: { select: { nome: true } } } } },
  });
  if (!c) return NextResponse.json({ error: "Conversa não encontrada nesta empresa." }, { status: 404 });
  return NextResponse.json({
    data: { conversaId: c.id, telefone: c.contato.telefone, nome: c.contato.lead?.nome || c.contato.nomePerfil || null, clienteId: c.contato.clienteId },
  });
}
