export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { EMPRESA_PADRAO_ID } from "@/lib/empresa";
import { backlogPCM, tokenMinhasOS } from "@/lib/manutencao/backlog-executante";

// GET /api/pcm/backlog — processo de Backlog do PCM: OS por executar da empresa
// ativa (com horas estimadas/apontadas) + executantes sugeridos com link pessoal.
// ?colaboradorId= → só o link pessoal de um colaborador (coluna adicionada à mão).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const cid = req.nextUrl.searchParams.get("colaboradorId");
  if (cid) {
    const c = await prismaSemEscopo.colaborador.findFirst({ where: { id: cid, ativo: true }, select: { id: true, nome: true, telefone: true, minhasOsLinkVersao: true } });
    if (!c) return NextResponse.json({ error: "Colaborador não encontrado." }, { status: 404 });
    const { minhasOsLinkVersao, ...dados } = c;
    return NextResponse.json({ data: { ...dados, link: `/minhas-os/${tokenMinhasOS(c.id, minhasOsLinkVersao)}` } });
  }
  const data = await backlogPCM(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
  return NextResponse.json({ data });
}
