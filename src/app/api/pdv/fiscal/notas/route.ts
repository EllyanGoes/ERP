export const dynamic = "force-dynamic";
// PDV › Fiscal › Notas emitidas: todas as notas de saída da empresa (emitidas
// pelo ERP ou importadas de outro sistema), as mesmas do módulo Fiscal.
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { decimalToNumber as n } from "@/lib/utils";
import { empresaDaSessao } from "@/lib/pdv/servidor";

export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const dias = Number(req.nextUrl.searchParams.get("dias")) || 0; // 0 = todas
  const notas = await db.notaFiscal.findMany({
    where: { empresaId, tipoOperacao: 1, status: { not: "EM_DIGITACAO" }, ...(dias > 0 ? { dataEmissao: { gte: new Date(Date.now() - dias * 24 * 3600 * 1000) } } : {}) },
    orderBy: [{ dataEmissao: "desc" }, { numero: "desc" }],
    take: 3000,
    select: {
      id: true, modelo: true, serie: true, numero: true, status: true, dataEmissao: true, vTotal: true, chave: true, naturezaOperacao: true,
      destSnapshot: true, origem: true, pedidoVendaId: true,
    },
  });
  const pedidos = await db.pedidoVenda.findMany({
    where: { id: { in: Array.from(new Set(notas.map((x) => x.pedidoVendaId).filter((x): x is string => !!x))) } },
    select: { id: true, numero: true },
  });
  const numPedido = new Map(pedidos.map((p) => [p.id, p.numero]));
  return NextResponse.json({
    data: notas.map((x) => {
      const d = (x.destSnapshot ?? {}) as { nome?: string; razaoSocial?: string; cpfCnpj?: string };
      return {
        id: x.id, modelo: x.modelo, serie: x.serie, numero: x.numero, status: x.status, dia: x.dataEmissao.toISOString(),
        total: n(x.vTotal), chave: x.chave, natureza: x.naturezaOperacao, origem: x.origem,
        destinatario: d.nome || d.razaoSocial || "", doc: d.cpfCnpj || null,
        pedido: x.pedidoVendaId ? numPedido.get(x.pedidoVendaId) ?? null : null,
      };
    }),
  });
}
