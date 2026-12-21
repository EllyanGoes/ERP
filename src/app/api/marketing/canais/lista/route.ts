export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { empresaAtiva } from "@/lib/marketing/canais-empresa";

// GET — canais ativos da empresa ativa (leve, p/ combobox do lead e leitura do ref).
export async function GET() {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const data = await prismaSemEscopo.linkCanal.findMany({
    where: { ativo: true, pagina: { empresaId: empresaAtiva(auth.session) } },
    select: { id: true, codigo: true, nome: true, tipo: true, campanhaId: true },
    orderBy: [{ ordem: "asc" }, { nome: "asc" }],
  });
  return NextResponse.json({ data });
}
