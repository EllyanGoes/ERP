export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { colaboradorPorCpf } from "@/lib/rh-admissao";

// GET /api/rh/admissoes/lookups[?cpf=|?colaboradorId=] — listas do formulário; com cpf devolve o
// cadastro existente (recontratação: elegibilidade do último desligamento).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const sp = new URL(req.url).searchParams;
  const colaboradorId = sp.get("colaboradorId");
  if (colaboradorId) {
    const c = await prismaSemEscopo.colaborador.findUnique({ where: { id: colaboradorId }, select: { cpf: true } });
    return NextResponse.json({ data: { cpf: c?.cpf ?? null } });
  }
  const cpf = sp.get("cpf");
  if (cpf) return NextResponse.json({ data: { existente: await colaboradorPorCpf(cpf) } });
  const [cargos, setores, horarios, usuarios] = await Promise.all([
    prisma.rhCargo.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, setorId: true, sstFuncaoId: true, experienciaDias1: true, experienciaDias2: true, salarioMin: true, salarioMax: true, sstFuncao: { select: { nome: true } } } }),
    prisma.setor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    prisma.horarioTrabalho.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    prismaSemEscopo.usuario.findMany({ where: { ativo: true, convidado: false }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
  ]);
  return NextResponse.json({ data: { cargos, setores, horarios, usuarios } });
}
