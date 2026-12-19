export const dynamic = "force-dynamic";
// PDV › uma entrega na rua: o cliente recebeu (tudo ou parte) ou não foi entregue.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { origemSchema, valor } from "@/lib/pdv/esquemas";
import { entregar, naoEntregue } from "@/lib/pdv/expedir";

const schema = z.discriminatedUnion("acao", [
  z.object({
    acao: z.literal("entregue"), pessoa: z.string().trim().min(2, "Diga quem recebeu.").max(120),
    itens: z.array(z.object({ id: z.string().min(1), recebida: z.number().min(0), motivo: z.string().trim().max(200).nullable().optional() })),
    recebido: z.object({ DINHEIRO: valor.optional(), PIX: valor.optional(), CARTAO: valor.optional() }).nullable().optional(), obs: z.string().trim().max(300).nullable().optional(),
  }).merge(origemSchema),
  z.object({ acao: z.literal("nao_entregue"), motivo: z.string().trim().min(3, "Diga o motivo.").max(200), obs: z.string().trim().max(300).nullable().optional() }).merge(origemSchema),
]);

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["expedicao", "motorista"], async (a) => {
    const d = await corpo(req, schema);
    if (d.acao === "entregue") await entregar(a, params.id, d, d); else await naoEntregue(a, params.id, d, d);
  });
}
