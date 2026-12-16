// Registra no ERP o pagamento que um aparelho já recebeu, pela mesma rota do
// Caixa (nenhuma regra financeira é repetida aqui).
import { NextRequest } from "next/server";
import { z } from "zod";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { POST as receberNoCaixa } from "@/app/api/pedidos-venda/[id]/balcao/route";
import { diaSP } from "./calculo";

export const recebimentoSchema = z.object({
  recebidoEm: z.string().datetime(),
  turnoId: z.string().uuid().optional(),
  localEstoqueId: z.string().min(1),
  pagamentos: z.array(z.object({
    forma: z.string().min(1), valor: z.number().min(0).max(99_999_999), troco: z.boolean(),
    contaBancariaId: z.string().nullable(), maquinetaId: z.string().nullable(),
  })).max(10),
  documentoFiscal: z.enum(["INTERNO", "NFCE", "NFE"]).optional(),
});
export type Recebimento = z.infer<typeof recebimentoSchema>;

export async function jaRecebido(pedidoId: string): Promise<boolean> {
  const [pagos, abatidos] = await Promise.all([
    db.contaReceber.count({ where: { pedidoVendaId: pedidoId, status: "PAGA" } }),
    db.creditoClienteUso.count({ where: { pedidoVendaId: pedidoId } }),
  ]);
  return pagos + abatidos > 0;
}

/**
 * null = registrado (agora ou antes). `motivo` = o Caixa recusou: fica gravado no
 * pedido, que segue na fila para conferência. "tentar" = falha passageira.
 */
export async function registrarRecebimento(
  req: NextRequest, pedidoId: string, rec: Recebimento, credito: number, extra: Record<string, unknown> = {},
): Promise<null | "tentar" | { motivo: string }> {
  if (await jaRecebido(pedidoId)) return null;
  const r = await receberNoCaixa(
    new NextRequest(new URL(`/api/pedidos-venda/${pedidoId}/balcao`, req.url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        localEstoqueId: rec.localEstoqueId, pagamentos: rec.pagamentos, creditoUsado: credito, documentoFiscal: rec.documentoFiscal,
        dataRecebimento: diaSP(new Date(Math.min(Date.parse(rec.recebidoEm), Date.now()))),
        permitirSaldoNegativo: true, // o material já saiu da loja
      }),
    }),
    { params: { id: pedidoId } },
  );
  // Outro envio da mesma venda pode ter registrado enquanto este esperava.
  if (r.ok || (await jaRecebido(pedidoId))) return null;
  if (r.status >= 500) return "tentar";
  const motivo: string = (await r.json().catch(() => null))?.error ?? "O ERP recusou o recebimento.";
  await db.pedidoVenda.update({ where: { id: pedidoId }, data: { pdvRecebimento: { ...rec, ...extra, credito, motivo } } });
  return { motivo };
}
