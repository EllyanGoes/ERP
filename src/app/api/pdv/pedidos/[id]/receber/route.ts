export const dynamic = "force-dynamic";
// Pagamento de um pedido que já estava na fila, recebido num aparelho (na hora
// ou horas depois, sem internet). Pode repetir: `chave` identifica o pagamento.
// O dinheiro já está na gaveta, então nada aqui é descartado: o que não dá para
// registrar volta em `conferir`.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { round2 } from "@/lib/pdv/calculo";
import { jaRecebido, recebimentoSchema, registrarRecebimento } from "@/lib/pdv/registrar";
import { empresaDaSessao, erro, terminalDaSessao } from "@/lib/pdv/servidor";

const schema = z.object({ chave: z.string().uuid(), terminalId: z.string().min(1), credito: z.number().min(0).default(0), recebimento: recebimentoSchema });

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.caixa.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("Recebimento com dados inválidos.", 400);
  const { chave, terminalId, recebimento } = parsed.data;
  const credito = round2(parsed.data.credito);
  const t = await terminalDaSessao(auth.session, terminalId);
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  if (empresaDaSessao(auth.session) !== empresaId) return erro("Entre no ERP na empresa deste aparelho para enviar os recebimentos.", 409);

  const ok = (conferir: string | null = null) => NextResponse.json({ data: { ok: true, conferir } });
  const ler = () => db.pedidoVenda.findFirst({ where: { id: params.id, empresaId }, select: { numero: true, status: true, observacoes: true, pdvRecebimento: true, necessidadePagamento: true } });
  const meu = (p: { pdvRecebimento: unknown }) => (p.pdvRecebimento as { chave?: string } | null)?.chave === chave;

  let pedido = await ler();
  if (!pedido) return ok("Este pedido não existe mais no ERP. Devolva o dinheiro ou fale com o gerente.");
  if (!meu(pedido)) {
    if (pedido.status === "CANCELADO") return ok(`${pedido.numero} foi cancelado no ERP. Devolva o dinheiro ou fale com o gerente.`);
    // Faturado a prazo: o título já existe e é baixado no Financeiro, não no caixa.
    if (pedido.necessidadePagamento === "A_PRAZO" && pedido.status !== "ORCAMENTO") {
      return ok(`${pedido.numero} já foi faturado a prazo: o recebimento é no Financeiro. Fale com o gerente sobre o valor recebido aqui.`);
    }
    // Só um pagamento fica com o pedido; quem chegar depois é aviso, não registro.
    const pego = (await jaRecebido(params.id)) ? { count: 0 } : await db.pedidoVenda.updateMany({
      where: { id: params.id, empresaId, pdvRecebimento: { equals: Prisma.DbNull } },
      data: { pdvRecebimento: { ...recebimento, chave, credito }, pdvTurnoId: recebimento.turnoId ?? null },
    });
    if (pego.count === 0) {
      pedido = (await ler()) ?? pedido;
      if (!meu(pedido)) {
        const marca = `Pago duas vezes: ${t.terminal.nome} também recebeu (${chave.slice(0, 8)}).`;
        if (!pedido.observacoes?.includes(marca)) {
          await db.pedidoVenda.update({ where: { id: params.id }, data: { observacoes: [pedido.observacoes, marca].filter(Boolean).join("\n") } });
        }
        return ok(`${pedido.numero} já tinha sido recebido em outro caixa. Devolva o dinheiro ao cliente ou fale com o gerente.`);
      }
    }
  }
  const r = await registrarRecebimento(req, params.id, recebimento, credito, { chave });
  if (r === "tentar") return erro("O ERP não conseguiu registrar o recebimento.", 500);
  return ok(r && `O dinheiro foi recebido aqui, mas falta registrar no ERP: ${r.motivo}`);
}
