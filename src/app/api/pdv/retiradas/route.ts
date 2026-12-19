export const dynamic = "force-dynamic";
// PDV › retirada no pátio: confirma o que o cliente levou (tudo ou parte).
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { itemQtd, origemSchema } from "@/lib/pdv/esquemas";
import { retirar } from "@/lib/pdv/expedir";
import { pendentesDaLoja } from "@/lib/pdv/painel-expedicao";

export const GET = () => rotaPdv(["expedicao", "estoquista", "gerente"], async (a) => (await pendentesDaLoja(a.empresaId)).filter((p) => p.tipo === "RETIRADA"));

const schema = z.object({
  pedidoId: z.string().min(1), itens: z.array(itemQtd).min(1, "Diga o que o cliente está levando."),
  pessoa: z.string().trim().min(2, "Diga quem está retirando.").max(120), documento: z.string().trim().max(30).nullable().optional(), placa: z.string().trim().max(10).nullable().optional(),
}).merge(origemSchema);

export async function POST(req: NextRequest) {
  return rotaPdv(["expedicao", "estoquista"], async (a) => { const d = await corpo(req, schema); return retirar(a, d.pedidoId, { ...d, itens: d.itens.filter((i) => i.quantidade > 0) }, d); });
}
