export const dynamic = "force-dynamic";
// PDV › Saldo pendente › Liberar: o que sai agora vira a minuta de entrega e/ou a de retirada.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { itemQtd } from "@/lib/pdv/esquemas";
import { liberarSaida } from "@/lib/pdv/saida";

const schema = z.object({ pedidoId: z.string().min(1), itens: z.array(itemQtd).min(1).max(200) });

export async function POST(req: NextRequest) {
  return rotaPdv(["vende", "expedicao", "gerente"], async (a) => { const d = await corpo(req, schema); return liberarSaida(a, d.pedidoId, d.itens); });
}
