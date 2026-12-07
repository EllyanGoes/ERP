// Aviso no Telegram de pagamento recebido (Asaas → baixa do título).
// Destino: chave "tg_chat_pagamentos" (Configurações → Integrações → Telegram);
// sem ela, o chat padrão (tg_chat_id). Nunca lança erro — aviso é acessório.
import { prismaSemEscopo } from "@/lib/prisma";
import { sendTelegramDM, sendTelegramMessage, escMD, type TGMessage } from "@/lib/telegram";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const FORMA: Record<string, string> = { PIX: "Pix", BOLETO: "Boleto", CREDIT_CARD: "Cartão de crédito", DEBIT_CARD: "Cartão de débito", TRANSFER: "Transferência", DEPOSIT: "Depósito", UNDEFINED: "—" };

export async function notificarPagamentoRecebido(args: {
  contaReceberId: string; bruto: number; liquido: number; taxa: number; juros: number; forma: string; pagoEm: Date;
}) {
  try {
    const cr = await prismaSemEscopo.contaReceber.findUnique({
      where: { id: args.contaReceberId },
      select: {
        numero: true, descricao: true,
        cliente: { select: { razaoSocial: true, nomeFantasia: true } },
        empresa: { select: { razaoSocial: true, nomeFantasia: true } },
      },
    });
    if (!cr) return;
    const cliente = cr.cliente?.nomeFantasia || cr.cliente?.razaoSocial || "—";
    const empresa = cr.empresa?.nomeFantasia || cr.empresa?.razaoSocial || "";
    const data = args.pagoEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const linhas = [
      `💰 *Pagamento recebido*${empresa ? ` — ${escMD(empresa)}` : ""}`,
      ``,
      `*${escMD(cliente)}*`,
      `${escMD(cr.numero)}${cr.descricao ? ` · ${escMD(cr.descricao.slice(0, 80))}` : ""}`,
      `Valor: *${escMD(brl(args.bruto))}* via ${escMD(FORMA[args.forma] ?? args.forma)}`,
      `Líquido: ${escMD(brl(args.liquido))}${args.taxa ? ` \\(taxa ${escMD(brl(args.taxa))}\\)` : ""}${args.juros ? ` · juros ${escMD(brl(args.juros))}` : ""}`,
      `Pago em ${escMD(data)}`,
    ];
    const msg: TGMessage = { text: linhas.join("\n") };
    const canal = await prismaSemEscopo.configuracao.findUnique({ where: { chave: "tg_chat_pagamentos" } });
    const r = canal?.valor ? await sendTelegramDM(canal.valor, msg) : await sendTelegramMessage(msg);
    if (!r.ok) console.error("[telegram] pagamento:", r.error);
  } catch (e) {
    console.error("[telegram] pagamento:", e);
  }
}
