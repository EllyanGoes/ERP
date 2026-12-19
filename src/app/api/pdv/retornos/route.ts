export const dynamic = "force-dynamic";
// PDV › voltou do caminhão: o estoquista diz quanto está bom; o resto é perda.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { conferirRetorno } from "@/lib/pdv/expedir";
import { retornosPendentes } from "@/lib/pdv/retornos";

export const GET = () => rotaPdv(["expedicao", "estoquista", "gerente"], (a) => retornosPendentes(a.empresaId));

const schema = z.object({ itens: z.array(z.object({ id: z.string().min(1), boa: z.number().min(0) })).min(1) });
export async function POST(req: NextRequest) {
  return rotaPdv(["expedicao", "estoquista"], async (a) => { for (const i of (await corpo(req, schema)).itens) await conferirRetorno(a, i.id, i.boa); });
}
