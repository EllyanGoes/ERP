export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET /api/rh/desligamentos/lookups — colaboradores da empresa ativa (ativos e
// desligados nos últimos 180 dias, p/ registro retroativo) c/ dados do pedido.
export async function GET() {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const corte = new Date(Date.now() - 180 * 86_400_000);
  const colaboradores = await prismaSemEscopo.colaborador.findMany({
    where: { empresas: { some: { id: empresaId } }, OR: [{ ativo: true }, { dataDemissao: { gte: corte } }] },
    orderBy: { nome: "asc" },
    select: {
      id: true, nome: true, ativo: true, cargo: true, tipoColaborador: true, dataAdmissao: true, dataDemissao: true, usuarioId: true,
      setor: { select: { nome: true } }, cargoCadastro: { select: { nome: true } },
      rhDesligamentos: { where: { status: { in: ["SOLICITADO", "EM_ANDAMENTO"] } }, select: { id: true, numero: true } },
    },
  });
  return NextResponse.json({ data: { colaboradores } });
}
