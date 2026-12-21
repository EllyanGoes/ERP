export const dynamic = "force-dynamic";
// PDV › cancelar uma minuta de retirada que o cliente não buscou (volta ao saldo).
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { cancelarMinutaRetirada } from "@/lib/pdv/expedir";

const schema = z.object({ minutaId: z.string().min(1) });
export async function POST(req: NextRequest) {
  return rotaPdv(["vende", "gerente", "expedicao"], async (a) => { const d = await corpo(req, schema); return cancelarMinutaRetirada(a, d.minutaId); });
}
