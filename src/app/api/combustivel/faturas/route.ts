export const dynamic = "force-dynamic";
// Fatura do posto: agrupa abastecimentos faturados num único título a pagar.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { criarFatura, ErroAbastecimento, type PagamentoAvista } from "@/lib/abastecimento";

export async function POST(req: NextRequest) {
  const auth = await requireModuloAny(["almoxarifado", "compras", "financeiro"]);
  if (!auth.ok) return auth.response;
  const b = (await req.json().catch(() => null)) as { ids?: string[]; vencimento?: string; documento?: string; pagar?: PagamentoAvista } | null;
  if (!b?.ids?.length || !b.vencimento) return NextResponse.json({ error: "Selecione os abastecimentos e o vencimento." }, { status: 400 });
  try {
    const f = await criarFatura(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, auth.session.nome ?? null, { ids: b.ids, vencimento: b.vencimento, documento: b.documento, pagar: b.pagar });
    return NextResponse.json({ data: f }, { status: 201 });
  } catch (e) {
    if (e instanceof ErroAbastecimento) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
