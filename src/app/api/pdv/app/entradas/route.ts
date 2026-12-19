export const dynamic = "force-dynamic";
// App do estoquista › entradas: do dia (GET), nova (POST) e correção (PATCH).
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { dia, origemSchema } from "@/lib/pdv/esquemas";
import { corrigirEntrada, darEntrada, entradasDoDia } from "@/lib/pdv/estoque-app";

export async function GET(req: NextRequest) {
  return rotaPdv(["estoquista", "expedicao", "gerente"], (a) => { const d = dia.safeParse(req.nextUrl.searchParams.get("dia")); return entradasDoDia(a, d.success ? d.data : undefined); });
}
const nova = z.object({
  origem: z.enum(["PRODUCAO", "FORNECEDOR"]), itemId: z.string().min(1, "Escolha o produto."), localEstoqueId: z.string().min(1, "Escolha o local."),
  quantidade: z.number().min(0.001, "Informe a quantidade.").max(10_000_000), documento: z.string().trim().max(60).nullable().optional(), confirmouAlerta: z.boolean().optional(),
}).merge(origemSchema);
export async function POST(req: NextRequest) {
  return rotaPdv(["estoquista", "gerente"], async (a) => { const d = await corpo(req, nova); await darEntrada(a, d, d); });
}
const corrige = z.object({ id: z.string().min(1), quantidade: z.number().min(0).max(10_000_000), motivo: z.string().trim().min(3, "Diga o motivo.").max(200), chave: z.string().uuid() });
export async function PATCH(req: NextRequest) {
  return rotaPdv(["estoquista", "gerente"], async (a) => { const d = await corpo(req, corrige); await corrigirEntrada(a, d.id, d.quantidade, d.motivo, d.chave); });
}
