export const dynamic = "force-dynamic";
// Inventário pelo app: confere a contagem (sem gravar) e envia ao gerente.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { conferirContagem, enviarInventario, inventariosDoApp } from "@/lib/pdv/estoque-app";

export const GET = () => rotaPdv(["estoquista", "expedicao", "gerente"], (a) => inventariosDoApp(a.empresaId));

const base = { localEstoqueId: z.string().min(1, "Escolha o local."), itens: z.array(z.object({ itemId: z.string().min(1), contado: z.number().min(0).max(100_000_000), contadoEm: z.string().datetime() })).min(1, "Conte ao menos um produto.").max(500) };
const schema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("conferir"), ...base }),
  z.object({ acao: z.literal("enviar"), chave: z.string().uuid(), obs: z.string().trim().max(300).nullable().optional(), ...base }),
]);
export async function POST(req: NextRequest) {
  return rotaPdv(["estoquista", "gerente"], async (a): Promise<unknown> => { const d = await corpo(req, schema); return d.acao === "conferir" ? conferirContagem(a, d.localEstoqueId, d.itens) : enviarInventario(a, d, d.chave); });
}
