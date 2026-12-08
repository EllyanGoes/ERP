export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET — listas do formulário de requisição: cargos, setores e colaboradores (p/ substituição:
// ativos + desligados nos últimos 180 dias).
export async function GET() {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const [cargos, setores, colaboradores] = await Promise.all([
    prisma.rhCargo.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, setorId: true, salarioMin: true, salarioMax: true } }),
    prisma.setor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    prismaSemEscopo.colaborador.findMany({
      where: { empresas: { some: { id: empresaId } }, tipoColaborador: "FUNCIONARIO", OR: [{ ativo: true }, { dataDemissao: { gte: new Date(Date.now() - 180 * 86_400_000) } }] },
      orderBy: { nome: "asc" }, select: { id: true, nome: true, ativo: true, cargoId: true, setorId: true },
    }),
  ]);
  return NextResponse.json({ data: { cargos, setores, colaboradores } });
}
