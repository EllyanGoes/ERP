export const dynamic = "force-dynamic";
// PDV › liberar retirada: o vendedor diz quanto o cliente leva agora. Vira uma
// minuta de retirada, que é o que aparece para o estoquista.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { itemQtd } from "@/lib/pdv/esquemas";
import { liberarRetirada } from "@/lib/pdv/expedir";
import { minutasRetirada, pendentesDaLoja } from "@/lib/pdv/painel-expedicao";

/** O que falta liberar de um pedido e as minutas dele que esperam o cliente. */
export async function GET(req: NextRequest) {
  return rotaPdv(["vende", "gerente", "expedicao"], async (a) => {
    const id = req.nextUrl.searchParams.get("pedidoId");
    if (!id) throw new ErroPdv("Diga o pedido.");
    const saldo = (await pendentesDaLoja(a.empresaId)).find((p) => p.pedidoId === id && p.tipo === "RETIRADA") ?? null;
    return { saldo, minutas: await minutasRetirada(a.empresaId, { pedidoId: id, todas: true }) };
  });
}

const schema = z.object({ pedidoId: z.string().min(1), itens: z.array(itemQtd).min(1) });
export async function POST(req: NextRequest) {
  return rotaPdv(["vende", "gerente"], async (a) => { const d = await corpo(req, schema); return liberarRetirada(a, d.pedidoId, d.itens); });
}
