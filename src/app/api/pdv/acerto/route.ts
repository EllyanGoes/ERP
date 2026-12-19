export const dynamic = "force-dynamic";
// PDV › Clientes › Em aberto: quem deve sem data (GET), os pedidos de um cliente
// (GET ?clienteId) e o acerto que dá data e forma (POST).
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { clientesEmAberto, emAberto, fazerAcerto } from "@/lib/pdv/acerto";
import { dia } from "@/lib/pdv/esquemas";

export async function GET(req: NextRequest) {
  return rotaPdv(["caixa", "vende", "gerente"], async (a): Promise<unknown> => { const c = req.nextUrl.searchParams.get("clienteId"); return c ? emAberto(a.empresaId, c) : clientesEmAberto(a.empresaId); });
}
const schema = z.object({ clienteId: z.string().min(1), titulos: z.array(z.string().min(1)).min(1, "Marque ao menos um pedido.").max(500), vencimento: dia, forma: z.string().trim().max(60).nullable().optional() });
export async function POST(req: NextRequest) {
  return rotaPdv(["caixa", "gerente"], async (a) => fazerAcerto(a, await corpo(req, schema)));
}
