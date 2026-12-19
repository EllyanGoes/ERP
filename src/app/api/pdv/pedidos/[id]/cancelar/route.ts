export const dynamic = "force-dynamic";
// PDV › Cancelar pedido, com motivo. Pago: crédito ou dinheiro de volta.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { cancelarPedidoPdv } from "@/lib/pdv/corrigir";

const schema = z.object({ chave: z.string().uuid(), motivo: z.string().trim().min(3, "Diga o motivo do cancelamento.").max(300), devolver: z.enum(["CREDITO", "DINHEIRO"]).nullable().optional() });
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["vende", "caixa", "gerente"], async (a) => { const d = await corpo(req, schema); return cancelarPedidoPdv(a, params.id, { chave: d.chave, motivo: d.motivo, devolver: d.devolver ? { forma: d.devolver } : null }); });
}
