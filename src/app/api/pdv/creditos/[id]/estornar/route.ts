export const dynamic = "force-dynamic";
// Desfaz uma entrada de crédito lançada por engano (só se nada foi usado):
// cancela o vale, tira o dinheiro do caixa e apaga o lançamento contábil.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { apagarLancamentosContabeis, PeriodoFechadoError } from "@/lib/contabilidade";
import { empresaDaSessao, erro } from "@/lib/pdv/servidor";

export async function POST(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.creditos.excluir");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  try {
    const ok = await db.$transaction(async (tx) => {
      const r = await tx.creditoCliente.updateMany({
        where: { id: params.id, empresaId, status: "ATIVO", valorUsado: 0, origem: { in: ["ADIANTAMENTO", "CONTA_CORRENTE"] } },
        data: { status: "CANCELADO" },
      });
      if (r.count === 0) return null;
      const dinheiro = await tx.lancamentoFinanceiro.count({ where: { creditoClienteId: params.id, empresaId, contaBancaria: { tipo: "CAIXA" } } });
      await tx.lancamentoFinanceiro.deleteMany({ where: { creditoClienteId: params.id, empresaId } });
      await apagarLancamentosContabeis({ empresaId, origemTipo: "CREDITO_CLIENTE", origemId: params.id }, tx);
      return { dinheiro: dinheiro > 0 };
    });
    return ok ? NextResponse.json({ ok: true, ...ok }) : erro("Este crédito já foi usado ou cancelado.", 409);
  } catch (e) {
    if (e instanceof PeriodoFechadoError) return erro(e.message, 422);
    throw e;
  }
}
