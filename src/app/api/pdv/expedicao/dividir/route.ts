export const dynamic = "force-dynamic";
// PDV › Saldo pendente › Dividir saída: parte do produto passa para o outro tipo (entrega ↔ retirada).
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { dividirSaida } from "@/lib/pdv/saida";

const schema = z.object({ itemId: z.string().min(1), quantidade: z.number().positive().max(1e9) });

export async function POST(req: NextRequest) {
  return rotaPdv(["vende", "expedicao", "gerente"], async (a) => { const d = await corpo(req, schema); return dividirSaida(a, d.itemId, d.quantidade); });
}
