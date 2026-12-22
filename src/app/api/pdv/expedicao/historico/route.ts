export const dynamic = "force-dynamic";
// Expedição › Histórico de minutas (saíram, entregues/retiradas e canceladas).
import { NextRequest } from "next/server";
import { rotaPdv } from "@/lib/pdv/acesso";
import { historicoMinutas } from "@/lib/pdv/saida";

export async function GET(req: NextRequest) {
  const dias = Number(new URL(req.url).searchParams.get("dias")) || 30;
  return rotaPdv(["vende", "expedicao", "gerente", "estoquista"], (a) => historicoMinutas(a.empresaId, dias));
}
