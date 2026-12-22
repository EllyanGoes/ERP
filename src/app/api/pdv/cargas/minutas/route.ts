export const dynamic = "force-dynamic";
// PDV › Minutas liberadas › Juntar em uma carga (nova) ou Pôr numa carga montada.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { dia } from "@/lib/pdv/esquemas";
import { cargaDeMinutas } from "@/lib/pdv/saida";

const schema = z.object({
  cargaId: z.string().min(1).nullable().optional(),
  motoristaId: z.string().min(1, "Escolha o motorista."), caminhaoId: z.string().min(1).nullable().optional(), placa: z.string().trim().max(10).nullable().optional(),
  data: dia, hora: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), minutaIds: z.array(z.string().min(1)).max(80),
});

export async function POST(req: NextRequest) {
  return rotaPdv(["vende", "expedicao", "gerente"], async (a) => { const { cargaId, ...d } = await corpo(req, schema); return cargaDeMinutas(a, d, cargaId ?? undefined); });
}
