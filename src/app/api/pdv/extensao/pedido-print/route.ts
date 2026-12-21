export const dynamic = "force-dynamic";
// Extensão "PDV no WhatsApp" › PDF de um pedido da lista do painel: devolve os
// dados de impressão (o PDF é gerado na aba do PDV, igual ao botão do PDV).
// Qualquer pedido da empresa ativa (do PDV ou do ERP), como na lista do painel.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { pedidoPrintData } from "@/lib/print-pedido-server";

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.vendas.inserir");
  if (!auth.ok) return auth.response;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!id || id.length > 64) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  const p = await db.pedidoVenda.findFirst({
    where: { id, empresaId: empresaDaSessao(auth.session) },
    include: {
      cliente: true, empresa: true, vendedor: { select: { nome: true } },
      itens: { orderBy: { id: "asc" }, include: { item: { include: { unidade: { select: { sigla: true } } } } } },
    },
  });
  if (!p) return NextResponse.json({ error: "Pedido não encontrado nesta empresa." }, { status: 404 });
  return NextResponse.json({ data: pedidoPrintData(p) });
}
