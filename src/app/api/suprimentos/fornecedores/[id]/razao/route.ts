export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModuloAny } from "@/lib/permissions";
import { razaoDaConta } from "@/lib/razao-conta";

// GET /api/suprimentos/fornecedores/:id/razao?from&to — razão da conta contábil
// analítica do fornecedor na empresa ativa (aba "Conta razão" do fornecedor).
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloAny(["compras", "contabilidade", "financeiro"]);
  if (!auth.ok) return auth.response;
  const conta = await prisma.contaContabil.findFirst({ where: { fornecedorId: params.id }, select: { id: true } });
  if (!conta) return NextResponse.json({ data: null, aviso: "Fornecedor sem conta contábil nesta empresa." });
  const sp = req.nextUrl.searchParams;
  const hoje = new Date();
  const from = new Date(sp.get("from") || `${hoje.getFullYear()}-01-01`);
  const to = new Date(sp.get("to") || hoje.toISOString().slice(0, 10));
  from.setUTCHours(0, 0, 0, 0); to.setUTCHours(23, 59, 59, 999);
  const r = await razaoDaConta(conta.id, from, to);
  return NextResponse.json({ data: r });
}
