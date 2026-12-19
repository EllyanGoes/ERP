export const dynamic = "force-dynamic";
// PDV › Caixa › Receber do motorista: confere o dinheiro e o Pix das entregas.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { receberDoMotorista } from "@/lib/pdv/acerto";
import { valor } from "@/lib/pdv/esquemas";

const FORMA = z.enum(["DINHEIRO", "PIX", "CARTAO"]);
const destino = z.object({ forma: z.string().min(1), contaBancariaId: z.string().min(1).nullable(), maquinetaId: z.string().min(1).nullable().optional() }).optional();
const schema = z.object({
  chave: z.string().uuid(), contado: valor, linhas: z.array(z.object({ eventoId: z.string().min(1), forma: FORMA })).min(1, "Marque o que foi conferido."),
  destino: z.object({ DINHEIRO: destino, PIX: destino, CARTAO: destino }),
});

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["caixa"], async (a) => receberDoMotorista(a, params.id, await corpo(req, schema)));
}
