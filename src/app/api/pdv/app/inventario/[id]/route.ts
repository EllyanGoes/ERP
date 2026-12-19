export const dynamic = "force-dynamic";
// PDV › Estoque › Inventários: o gerente aprova ou recusa a contagem.
import { NextRequest } from "next/server";
import { z } from "zod";
import { corpo, rotaPdv } from "@/lib/pdv/acesso";
import { decidirInventario } from "@/lib/pdv/estoque-app";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["gerente"], async (a) => decidirInventario(a, params.id, (await corpo(req, z.object({ aprovar: z.boolean() }))).aprovar));
}
