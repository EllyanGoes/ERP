export const dynamic = "force-dynamic";
// PDV › Minutas liberadas › Cancelar: volta para o saldo pendente.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { cancelarMinuta } from "@/lib/pdv/saida";

const schema = z.object({ minutaIds: z.array(z.string().min(1)).min(1).max(100) });

export async function POST(req: NextRequest) {
  return rotaPdv(["vende", "expedicao", "gerente"], async (a) => {
    const d = await corpo(req, schema);
    const feitas: string[] = [];
    for (const id of d.minutaIds) feitas.push((await cancelarMinuta(a, id)).numero);
    return { numeros: feitas };
  });
}
