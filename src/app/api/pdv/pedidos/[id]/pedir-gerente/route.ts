export const dynamic = "force-dynamic";
// PDV › "Pedir ao gerente": avisa quem pode alterar, cancelar ou corrigir a nota.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { avisarGerentes } from "@/lib/pdv/estoque-app";
import { prismaSemEscopo as db } from "@/lib/prisma";

const schema = z.object({ acao: z.enum(["alterar", "cancelar", "corrigir a nota"]), texto: z.string().trim().min(3, "Diga o que precisa mudar.").max(300) });
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["vende", "caixa"], async (a) => {
    const d = await corpo(req, schema);
    const p = await db.pedidoVenda.findFirst({ where: { id: params.id, empresaId: a.empresaId, pdvChave: { not: null } }, select: { numero: true, cliente: { select: { razaoSocial: true } } } });
    if (!p) throw new ErroPdv("Pedido não encontrado nesta loja.", 404);
    await avisarGerentes(a.empresaId, `${a.nome} pede para ${d.acao}: ${p.numero}`, `${p.cliente.razaoSocial}. ${d.texto}`);
  });
}
