export const dynamic = "force-dynamic";
// PDV › Fiscal › Corrigir: a pessoa diz o que está errado e o sistema faz o
// caminho certo — cancelar a nota (e o pedido) ou carta de correção. Só o gerente.
import { NextRequest } from "next/server";
import { randomUUID } from "crypto";
import { z } from "zod";
import { corpo, ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { cancelarPedidoPdv } from "@/lib/pdv/corrigir";
import { registrarEvento } from "@/lib/pdv/expedir";
import { cancelarNota, cartaCorrecao, EmissaoError, materialSaiu } from "@/lib/fiscal/emissao";
import { prismaSemEscopo as db } from "@/lib/prisma";

const schema = z.object({
  notaId: z.string().min(1), acao: z.enum(["REFAZER", "CARTA", "DESISTIU"]), texto: z.string().trim().min(15, "Escreva ao menos 15 letras: a SEFAZ exige.").max(250),
  devolver: z.enum(["CREDITO", "DINHEIRO"]).nullable().optional(),
});

export async function POST(req: NextRequest) {
  return rotaPdv(["gerente"], async (a) => {
    const d = await corpo(req, schema);
    const nota = await db.notaFiscal.findFirst({ where: { id: d.notaId, empresaId: a.empresaId }, select: { id: true, numero: true, pedidoVendaId: true } });
    if (!nota) throw new ErroPdv("Nota não encontrada nesta empresa.", 404);
    try {
      if (d.acao === "CARTA") await cartaCorrecao(nota.id, d.texto, a.nome);
      else {
        if (nota.pedidoVendaId && (await materialSaiu(nota.pedidoVendaId))) throw new ErroPdv("O material já saiu: a nota não pode ser cancelada. Registre a devolução.", 409);
        // Pedido pago: pergunta antes de cancelar a nota, para não parar no meio.
        if (d.acao === "DESISTIU" && nota.pedidoVendaId && !d.devolver && (await db.contaReceber.count({ where: { pedidoVendaId: nota.pedidoVendaId, status: { not: "CANCELADA" }, valorPago: { gt: 0 } } }))) {
          throw new ErroPdv("Este pedido já foi pago. Escolha: crédito para o cliente ou dinheiro de volta.", 422, "SOBRA");
        }
        await cancelarNota(nota.id, d.texto, a.nome);
      }
    } catch (e) {
      if (e instanceof EmissaoError) throw new ErroPdv(e.message, 422);
      throw e;
    }
    if (nota.pedidoVendaId) await registrarEvento(a, { chave: randomUUID() }, { tipo: d.acao === "CARTA" ? "CARTA_CORRECAO" : "NOTA_CANCELADA", pedidoVendaId: nota.pedidoVendaId, motivo: d.texto, detalhe: { nota: nota.numero } });
    if (d.acao === "DESISTIU" && nota.pedidoVendaId) {
      const r = await cancelarPedidoPdv(a, nota.pedidoVendaId, { chave: randomUUID(), motivo: d.texto, devolver: d.devolver ? { forma: d.devolver } : null });
      return { resumo: `NF-e ${nota.numero} cancelada. ${r.resumo}`, pedidoId: null };
    }
    return { resumo: d.acao === "CARTA" ? `Carta de correção da NF-e ${nota.numero} registrada.` : `NF-e ${nota.numero} cancelada. Corrija o pedido e emita a nova nota.`, pedidoId: d.acao === "REFAZER" ? nota.pedidoVendaId : null };
  });
}
