export const dynamic = "force-dynamic";
// Recebido hoje no caixa, por forma de pagamento (topo da tela do Caixa).
import { NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber } from "@/lib/utils";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { empresaDaSessao } from "@/lib/pdv/servidor";

export async function GET() {
  const auth = await requireModuloOuPermissao("comercial", "pdv.caixa.ver");
  if (!auth.ok) return auth.response;
  const hoje = new Date(`${diaSP(new Date())}T00:00:00.000Z`);
  // contaBancariaId preenchido = o caixa confirmou o recebimento desta forma.
  const grupos = await db.pedidoVendaPagamento.groupBy({
    by: ["forma"],
    where: {
      contaBancariaId: { not: null },
      pedidoVenda: {
        empresaId: empresaDaSessao(auth.session),
        status: { not: "CANCELADO" },
        contasReceber: { some: { status: "PAGA", dataPagamento: hoje } },
      },
    },
    _sum: { valor: true },
    orderBy: { forma: "asc" },
  });
  const depositos = await db.lancamentoFinanceiro.aggregate({
    where: { empresaId: empresaDaSessao(auth.session), creditoClienteId: { not: null }, tipo: "RECEITA", dataLancamento: hoje },
    _sum: { valor: true },
  });
  const formas = grupos.map((g) => ({ forma: g.forma, valor: decimalToNumber(g._sum.valor) }));
  const credito = decimalToNumber(depositos._sum.valor ?? 0);
  if (credito > 0) formas.push({ forma: "Crédito de clientes", valor: credito });
  return NextResponse.json({ data: { formas, total: round2(formas.reduce((s, f) => s + f.valor, 0)) } });
}
