export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/empresa";
import { backlogPorExecutante } from "@/lib/manutencao/backlog-executante";

// GET /api/pcm/backlog-executante — OS abertas agora, por executante (responsável,
// equipe ou quem apontou), da empresa ativa, com o link pessoal "Minhas OS" de cada um.
export async function GET() {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const data = await backlogPorExecutante(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
  return NextResponse.json({ data });
}
