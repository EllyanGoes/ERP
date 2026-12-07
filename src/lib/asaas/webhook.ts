// Eventos da Asaas → ERP. Pagamento recebido/confirmado vira BAIXA do título na
// conta bancária "Asaas" da empresa, pelo LÍQUIDO, com a tarifa da Asaas retida
// como taxa (natureza travada) — mesmo modelo da maquineta. Juros/multa pagos
// em atraso entram como juros. Estorno NÃO desfaz a baixa sozinho: só marca a
// cobrança (estorno de baixa é decisão humana).
import { prismaSemEscopo } from "@/lib/prisma";
import { baixarTitulo } from "@/lib/baixa-titulo";
import { recontabilizarTituloReceber } from "@/lib/contabilidade";
import { STATUS_PAGO, type NotaAsaas, type PagamentoAsaas } from "./api";
import { integracaoAsaas } from "./config";
import { arquivarNotaAsaas, type NotaAsaasCompleta } from "./fiscal";
import { notificarPagamentoRecebido } from "@/lib/notify-pagamento";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** billingType da Asaas → nome da FormaPagamento do ERP. */
const FORMA: Record<string, string> = {
  PIX: "Pix", BOLETO: "Boleto", CREDIT_CARD: "Cartão de Crédito", DEBIT_CARD: "CARTÃO DE DEBITO",
  TRANSFER: "Transferência bancária", DEPOSIT: "Transferência bancária",
};

export type EventoAsaas = { id?: string; event: string; dateCreated?: string; payment?: PagamentoAsaas; invoice?: NotaAsaas };

/** Baixa o título da cobrança paga (idempotente: título já pago é ignorado). */
export async function baixarCobrancaPaga(empresaId: string, p: PagamentoAsaas): Promise<string> {
  const cob = await prismaSemEscopo.cobrancaAsaas.findUnique({
    where: { asaasPaymentId: p.id },
    include: { contaReceber: { select: { id: true, status: true, valorOriginal: true, valorPago: true } } },
  });
  if (!cob) return "cobrança desconhecida";
  const pagoEm = p.paymentDate ?? p.clientPaymentDate ?? p.confirmedDate ?? null;
  await prismaSemEscopo.cobrancaAsaas.update({
    where: { id: cob.id },
    data: { status: p.status, billingType: p.billingType, valorLiquido: p.netValue ?? null, pagoEm: pagoEm ? new Date(`${pagoEm}T12:00:00-03:00`) : new Date() },
  });
  const cr = cob.contaReceber;
  if (cr.status === "PAGA" || cr.status === "CANCELADA") return `título já ${cr.status.toLowerCase()}`;

  const integ = await integracaoAsaas(empresaId, false);
  const contaBancariaId = integ?.config.contaBancariaId ?? null;
  if (!contaBancariaId) throw new Error("Conta bancária da Asaas não configurada — baixa não feita.");

  const saldo = r2(Number(cr.valorOriginal) - Number(cr.valorPago));
  const bruto = r2(Number(p.value));
  const liquido = r2(Number(p.netValue ?? p.value));
  const taxa = r2(Math.max(0, bruto - liquido));
  const juros = r2(Math.max(0, bruto - saldo));
  const res = await prismaSemEscopo.$transaction((tx) =>
    baixarTitulo(tx, {
      tipo: "RECEBER",
      tituloId: cr.id,
      linhas: [{ forma: FORMA[p.billingType] ?? null, contaBancariaId, valor: liquido }],
      dataPagamento: pagoEm ? new Date(`${pagoEm}T12:00:00-03:00`) : new Date(),
      valorJuros: juros,
      valorTaxa: taxa,
    }),
  );
  if (res.erro) throw new Error(`Baixa recusada: ${res.erro.msg}`);
  await recontabilizarTituloReceber(cr.id).catch((e) => console.error("[asaas] contabilizar:", e));
  // Só avisa quando a baixa acontece de fato (evento repetido cai no "já paga" acima).
  await notificarPagamentoRecebido({
    contaReceberId: cr.id, bruto, liquido, taxa, juros, forma: p.billingType,
    pagoEm: pagoEm ? new Date(`${pagoEm}T12:00:00-03:00`) : new Date(),
  });
  return `baixado ${liquido} (+ taxa ${taxa}${juros ? `, juros ${juros}` : ""})`;
}

export async function processarEvento(empresaId: string, ev: EventoAsaas): Promise<string> {
  if (ev.payment) {
    const p = ev.payment;
    if (STATUS_PAGO.has(p.status) || ev.event === "PAYMENT_RECEIVED" || ev.event === "PAYMENT_CONFIRMED") {
      return baixarCobrancaPaga(empresaId, p);
    }
    const status = ev.event === "PAYMENT_DELETED" ? "DELETED" : p.status;
    const n = await prismaSemEscopo.cobrancaAsaas.updateMany({
      where: { asaasPaymentId: p.id, empresaId },
      data: { status, billingType: p.billingType, linkFatura: p.invoiceUrl ?? undefined, linkBoleto: p.bankSlipUrl ?? undefined },
    });
    return n.count ? `status ${status}` : "cobrança desconhecida";
  }
  if (ev.invoice) {
    const nf = ev.invoice;
    const n = await prismaSemEscopo.cobrancaAsaas.updateMany({
      where: { empresaId, OR: [{ nfseId: nf.id }, ...(nf.payment ? [{ asaasPaymentId: nf.payment }] : [])] },
      data: {
        nfseId: nf.id, nfseStatus: nf.status, nfseNumero: nf.number ?? null, nfsePdfUrl: nf.pdfUrl ?? null, nfseXmlUrl: nf.xmlUrl ?? null,
        nfseErro: nf.status === "ERROR" ? nf.statusDescription ?? "Erro na emissão" : null,
      },
    });
    // Nota com número vai p/ o arquivo fiscal (Fiscal → Notas emitidas). Falha aqui não derruba o evento.
    let arq = "";
    if (nf.number) {
      const integ = await integracaoAsaas(empresaId, false);
      if (integ) arq = await arquivarNotaAsaas(empresaId, integ.cred, nf as NotaAsaasCompleta).then((r) => ` · fiscal ${r}`).catch((e) => ` · fiscal erro: ${(e as Error).message}`);
    }
    return (n.count ? `nota ${nf.status}` : "nota desconhecida") + arq;
  }
  return "ignorado";
}
