export const dynamic = "force-dynamic";
// PDV › Caixa › trocar a condição para a prazo: o pedido à vista que estava na
// fila do caixa vira "faturado a prazo" (o cliente decidiu no caixa). Grava a
// condição, confirma o pedido (título no Contas a Receber pela condição) e os
// itens vão para Expedição › Itens pendentes. Precisa de internet.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { faturarPedidoPdv, type Faturado } from "@/lib/pdv/faturar";
import { empresaDaSessao, erro, terminalDaSessao } from "@/lib/pdv/servidor";

const schema = z.object({ terminalId: z.string().min(1), condicaoId: z.string().min(1) });

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.caixa.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("Escolha a condição a prazo.", 400);
  const t = await terminalDaSessao(auth.session, parsed.data.terminalId);
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  if (empresaDaSessao(auth.session) !== empresaId) return erro("Entre no ERP na empresa deste aparelho.", 409);

  const config = await db.pdvConfig.findUnique({ where: { empresaId }, select: { permitePrazo: true, condicaoVistaId: true } });
  if (!config?.permitePrazo) return erro("Esta loja não vende a prazo (PDV › Configurar).", 422);
  if (parsed.data.condicaoId === config.condicaoVistaId) return erro("Escolha uma condição a prazo.", 400);
  const condicao = await db.condicaoPagamento.findFirst({
    where: { id: parsed.data.condicaoId, ativo: true, pagamentoAntecipado: false }, select: { id: true, nome: true },
  });
  if (!condicao) return erro("Condição de pagamento não encontrada.", 422);

  const pedido = await db.pedidoVenda.findFirst({
    where: { id: params.id, empresaId, pdvChave: { not: null } },
    select: { id: true, numero: true, status: true, clienteId: true, necessidadePagamento: true, pdvRecebimento: true, intragrupo: true, condicaoPagamentoId: true, condicaoPagamento: true },
  });
  if (!pedido) return erro("Pedido não encontrado nesta loja.", 404);
  if (pedido.clienteId === CONSUMIDOR_FINAL_ID) return erro("Venda a prazo exige cliente cadastrado. Troque o cliente no ERP ou receba à vista.", 422);
  if (pedido.status !== "ORCAMENTO" || pedido.pdvRecebimento) return erro(`${pedido.numero} já foi recebido ou faturado. Atualize a fila.`, 409);
  if (pedido.intragrupo) return erro("Pedido intragrupo não é faturado pelo PDV.", 422);

  // Só passa se ainda estiver na fila, sem pagamento (dois caixas ao mesmo tempo).
  const mudou = await db.pedidoVenda.updateMany({
    where: { id: pedido.id, status: "ORCAMENTO", pdvRecebimento: { equals: Prisma.DbNull } },
    data: { necessidadePagamento: "A_PRAZO", condicaoPagamentoId: condicao.id, condicaoPagamento: condicao.nome },
  });
  if (mudou.count === 0) return erro(`${pedido.numero} acabou de ser recebido em outro caixa. Atualize a fila.`, 409);

  const f = await faturarPedidoPdv(pedido.id, auth.session.perfil).catch((): Faturado => ({ erro: "não foi possível faturar agora" }));
  if (f.erro) {
    // Volta para a fila à vista: nada foi confirmado.
    await db.pedidoVenda.updateMany({ where: { id: pedido.id, status: "ORCAMENTO" }, data: { necessidadePagamento: pedido.necessidadePagamento, condicaoPagamentoId: pedido.condicaoPagamentoId, condicaoPagamento: pedido.condicaoPagamento } });
    return erro(`Não deu para faturar ${pedido.numero}: ${f.erro}.`, 422);
  }
  return NextResponse.json({ data: { numero: pedido.numero, condicao: condicao.nome, aviso: f.aviso ?? null } });
}
