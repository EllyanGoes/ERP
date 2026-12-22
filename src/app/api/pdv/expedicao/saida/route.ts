export const dynamic = "force-dynamic";
// PDV › muda a saída de um item (Retira ↔ Entrega): Expedição ou gerente.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { baseSchema } from "@/lib/pdv/preparar-pedido";
import { SAIDAS_PDV, trocarSaidaItem } from "@/lib/pdv/trocar-saida";

const schema = z.object({ itemId: z.string().min(1), saida: z.enum(SAIDAS_PDV), endereco: baseSchema.shape.endereco });

export async function POST(req: NextRequest) {
  return rotaPdv(["expedicao", "gerente", "vende"], async (a) => {
    const d = await corpo(req, schema);
    const r = await trocarSaidaItem(d.itemId, d.saida, a.empresaId, d.endereco);
    if (r.erro) throw new ErroPdv(r.erro, 409);
    return { aviso: r.aviso ?? null };
  });
}
