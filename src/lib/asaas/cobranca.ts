// Cobrança Asaas de um título a receber: cliente → cobrança (o cliente escolhe
// PIX/boleto/cartão na fatura) → NFS-e emitida junto (decisão do dono 07/12) →
// a Asaas manda o e-mail ao cliente. O webhook (lib/asaas/webhook.ts) devolve
// o pagamento como BAIXA do título.
//
// Tudo com prismaSemEscopo e empresaId explícito: roda em cron/webhook (sem
// sessão) e em telas de qualquer empresa ativa.
import { prismaSemEscopo } from "@/lib/prisma";
import { asaas, ErroAsaas, type CredencialAsaas, type ListaAsaas, type NotaAsaas, type PagamentoAsaas } from "./api";
import { integracaoAsaas, servicoNfse, type IntegracaoAsaas } from "./config";

/** Escolhas de uma cobrança (avulsa); o que faltar vem do contrato e, depois, da configuração. */
export type OpcoesCobranca = {
  forma?: "UNDEFINED" | "BOLETO" | "PIX" | "CREDIT_CARD";
  emitirNfse?: boolean;
  servico?: string | null;
  descricaoNfse?: string | null;
  jurosMes?: number;
  multa?: number;
  desconto?: { valor: number; tipo: "PERCENTAGE" | "FIXED"; dias: number } | null;
};
const FORMAS = new Set(["UNDEFINED", "BOLETO", "PIX", "CREDIT_CARD"]);

const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const iso = (d: Date) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10); // dia em Belém
const hojeBelem = () => iso(new Date());

/** E-mails extras válidos (sem o principal, sem repetidos), no formato da Asaas: "a@x, b@y". */
export function emailsExtras(lista: string | null | undefined, principal?: string | null): string {
  const p = (principal ?? "").trim().toLowerCase();
  const vistos = new Set<string>();
  return (lista ?? "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e !== p && !vistos.has(e) && vistos.add(e))
    .join(",");
}

/** Customer da conta Asaas da empresa para o cliente do ERP (cria ou reaproveita pelo CPF/CNPJ). */
export async function garantirClienteAsaas(integ: IntegracaoAsaas, clienteId: string): Promise<string> {
  const ja = await prismaSemEscopo.clienteAsaas.findUnique({ where: { empresaId_clienteId: { empresaId: integ.empresaId, clienteId } } });
  const c = await prismaSemEscopo.cliente.findUnique({ where: { id: clienteId } });
  if (!c) throw new Error("Cliente do título não encontrado.");
  const extras = emailsExtras(c.emailsCobranca, c.email);
  // Celular → mobilePhone (é o que recebe SMS/WhatsApp da Asaas); telefone → phone.
  const cel = soDigitos(c.celular), tel = soDigitos(c.telefone);
  const fones = { ...(cel.length >= 10 ? { mobilePhone: cel } : {}), ...(tel.length >= 10 ? { phone: tel } : {}) };
  if (ja) {
    // Mantém e-mail, cópias e telefones em dia na Asaas (mudam no cadastro do ERP).
    if (c.email) {
      await asaas(integ.cred, `/customers/${ja.asaasCustomerId}`, { method: "PUT", body: { email: c.email, additionalEmails: extras, ...fones } })
        .catch((e) => console.error("[asaas] atualizar e-mails do cliente:", e));
    }
    return ja.asaasCustomerId;
  }
  const doc = soDigitos(c.cpfCnpj);
  if (doc.length !== 11 && doc.length !== 14) throw new Error(`O cliente ${c.razaoSocial} não tem CPF/CNPJ válido — a Asaas exige para cobrar e emitir a nota.`);
  if (!c.email) throw new Error(`O cliente ${c.razaoSocial} não tem e-mail — sem ele a cobrança e a nota não chegam ao cliente.`);

  // A Asaas aceita cliente duplicado: procura antes pelo documento.
  const busca = await asaas<ListaAsaas<{ id: string; deleted?: boolean }>>(integ.cred, "/customers", { query: { cpfCnpj: doc } });
  let id = busca.data.find((x) => !x.deleted)?.id;
  if (!id) {
    const criado = await asaas<{ id: string }>(integ.cred, "/customers", {
      body: {
        name: c.razaoSocial,
        cpfCnpj: doc,
        email: c.email,
        ...(cel.length >= 10 ? fones : tel.length >= 10 ? { mobilePhone: tel } : {}),
        ...(soDigitos(c.cep).length === 8 ? { postalCode: soDigitos(c.cep) } : {}),
        ...(c.logradouro ? { address: c.logradouro } : {}),
        ...(c.numero ? { addressNumber: c.numero } : {}),
        ...(c.complemento ? { complement: c.complemento } : {}),
        ...(c.bairro ? { province: c.bairro } : {}),
        ...(c.nomeFantasia ? { company: c.nomeFantasia } : {}),
        externalReference: c.id,
        notificationDisabled: false,
        ...(extras ? { additionalEmails: extras } : {}),
      },
    });
    id = criado.id;
  } else {
    await asaas(integ.cred, `/customers/${id}`, { method: "PUT", body: { email: c.email, additionalEmails: extras, ...fones } }).catch(() => {});
  }
  await prismaSemEscopo.clienteAsaas.upsert({
    where: { empresaId_clienteId: { empresaId: integ.empresaId, clienteId } },
    create: { empresaId: integ.empresaId, clienteId, asaasCustomerId: id },
    update: { asaasCustomerId: id },
  });
  return id;
}

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

type CrServico = {
  descricao: string; dataCompetencia: Date | null; dataVencimento: Date | null;
  cliente: { razaoSocial: string } | null;
  contrato: { numero: string; titulo: string; cobrancaDescricaoNfse: string | null } | null;
};

/**
 * Descrição do serviço na NFS-e: modelo do CONTRATO (assinatura) ou o padrão da
 * integração. Variáveis: {competencia} = "Novembro de 2026", {competencia_mm} =
 * "11/2026", {contrato}, {titulo}, {cliente}, {descricao}.
 */
export function servicoDaCobranca(modeloPadrao: string, cr: CrServico, modeloAvulsa?: string | null): string {
  const comp = cr.dataCompetencia ?? cr.dataVencimento ?? new Date();
  const modelo = modeloAvulsa?.trim() || cr.contrato?.cobrancaDescricaoNfse?.trim() || modeloPadrao;
  return modelo
    .replace(/\{competencia_mm\}/g, `${String(comp.getUTCMonth() + 1).padStart(2, "0")}/${comp.getUTCFullYear()}`)
    .replace(/\{competencia\}/g, `${MESES[comp.getUTCMonth()]} de ${comp.getUTCFullYear()}`)
    .replace(/\{contrato\}/g, cr.contrato ? `${cr.contrato.numero} ${cr.contrato.titulo}` : cr.descricao)
    .replace(/\{titulo\}/g, cr.contrato?.titulo ?? cr.descricao)
    .replace(/\{cliente\}/g, cr.cliente?.razaoSocial ?? "")
    .replace(/\{descricao\}/g, cr.descricao)
    .trim() || cr.descricao;
}

/** Agenda a NFS-e da cobrança e pede a emissão imediata. */
async function emitirNfse(integ: IntegracaoAsaas, paymentId: string, valor: number, servico: string, chaveServico?: string | null): Promise<NotaAsaas> {
  const cfg = integ.config;
  const sv = servicoNfse(cfg, chaveServico);
  if (!sv) throw new Error("Nenhum serviço de NFS-e configurado (Financeiro → Asaas → Configuração).");
  const nota = await asaas<NotaAsaas>(integ.cred, "/invoices", {
    body: {
      payment: paymentId,
      serviceDescription: servico,
      observations: cfg.observacoesNfse || servico,
      value: valor,
      deductions: 0,
      effectiveDate: hojeBelem(),
      ...(sv.id ? { municipalServiceId: sv.id } : {}),
      ...(sv.codigo ? { municipalServiceCode: sv.codigo } : {}),
      municipalServiceName: sv.nome || sv.codigo || servico,
      updatePayment: false,
      taxes: { ...cfg.impostos, iss: sv.iss },
    },
  });
  // Emissão imediata (decisão: a nota sai junto com a cobrança). O resultado
  // chega pelo webhook INVOICE_AUTHORIZED / INVOICE_ERROR.
  try {
    return await asaas<NotaAsaas>(integ.cred, `/invoices/${nota.id}/authorize`, { method: "POST" });
  } catch {
    return nota; // fica agendada para hoje — a Asaas emite sozinha
  }
}

export type ResultadoEnvio = { ok: true; cobrancaId: string } | { ok: false; erro: string };

/**
 * Cria a cobrança (e a NFS-e) do título na Asaas. Idempotente: título com
 * cobrança ativa não é reenviado; cobrança com ERRO é refeita.
 */
export async function enviarCobranca(contaReceberId: string, opcoes: { semNfse?: boolean; cobranca?: OpcoesCobranca } = {}): Promise<ResultadoEnvio> {
  const cr = await prismaSemEscopo.contaReceber.findUnique({
    where: { id: contaReceberId },
    select: {
      id: true, empresaId: true, numero: true, descricao: true, clienteId: true, status: true,
      valorOriginal: true, valorPago: true, dataVencimento: true, dataCompetencia: true,
      cliente: { select: { razaoSocial: true } },
      contrato: { select: { numero: true, titulo: true, cobrancaDescricaoNfse: true, cobrancaForma: true, cobrancaEmitirNfse: true, cobrancaServicoNfse: true } },
      cobrancaAsaas: true,
    },
  });
  if (!cr) return { ok: false, erro: "Título não encontrado." };
  if (cr.status === "PAGA" || cr.status === "CANCELADA") return { ok: false, erro: `Título ${cr.status === "PAGA" ? "já pago" : "cancelado"}.` };
  if (!cr.clienteId) return { ok: false, erro: "Título sem cliente." };
  const ativa = cr.cobrancaAsaas;
  if (ativa?.asaasPaymentId && ativa.status !== "ERRO" && ativa.status !== "DELETED") {
    return { ok: true, cobrancaId: ativa.id };
  }
  const integ = await integracaoAsaas(cr.empresaId);
  if (!integ) return { ok: false, erro: "Integração Asaas não configurada/ativa para esta empresa." };

  const valor = Math.round((Number(cr.valorOriginal) - Number(cr.valorPago)) * 100) / 100;
  if (valor <= 0) return { ok: false, erro: "Título sem saldo a cobrar." };
  const hoje = hojeBelem();
  const venc = cr.dataVencimento ? iso(cr.dataVencimento) : hoje;
  const dueDate = venc < hoje ? hoje : venc; // a Asaas não aceita vencimento no passado

  // Escolhas: as novas (cobrança avulsa) ou as gravadas no envio anterior.
  const op: OpcoesCobranca = opcoes.cobranca ?? ((ativa?.opcoes ?? {}) as OpcoesCobranca);
  const opJson = JSON.parse(JSON.stringify(op));
  const reg = await prismaSemEscopo.cobrancaAsaas.upsert({
    where: { contaReceberId: cr.id },
    create: { empresaId: cr.empresaId, contaReceberId: cr.id, valor, status: "ENVIANDO", opcoes: opJson },
    update: { opcoes: opJson, valor, status: "ENVIANDO", erro: null, nfseErro: null, asaasPaymentId: null, nfseId: null, nfseStatus: null, nfseNumero: null, nfsePdfUrl: null, nfseXmlUrl: null, linkFatura: null, linkBoleto: null },
  });

  let pagamento: PagamentoAsaas;
  try {
    const customer = await garantirClienteAsaas(integ, cr.clienteId);
    const descricao = `${cr.descricao}`.slice(0, 480);
    // Forma: da cobrança avulsa > da assinatura (BOLETO traz o QR do Pix junto) > cliente escolhe.
    const forma = [op.forma, cr.contrato?.cobrancaForma].find((f) => f && FORMAS.has(f)) ?? "UNDEFINED";
    const juros = op.jurosMes ?? integ.config.jurosMes;
    const multa = op.multa ?? integ.config.multa;
    pagamento = await asaas<PagamentoAsaas>(integ.cred, "/payments", {
      body: {
        customer, billingType: forma, value: valor, dueDate, description: descricao, externalReference: cr.id,
        ...(juros > 0 ? { interest: { value: juros } } : {}),
        ...(multa > 0 ? { fine: { value: multa, type: "PERCENTAGE" } } : {}),
        ...(op.desconto && op.desconto.valor > 0 ? { discount: { value: op.desconto.valor, type: op.desconto.tipo, dueDateLimitDays: op.desconto.dias } } : {}),
      },
    });
    await prismaSemEscopo.cobrancaAsaas.update({
      where: { id: reg.id },
      data: {
        asaasPaymentId: pagamento.id, asaasCustomerId: customer, status: pagamento.status, billingType: pagamento.billingType,
        linkFatura: pagamento.invoiceUrl ?? null, linkBoleto: pagamento.bankSlipUrl ?? null,
      },
    });
    await prismaSemEscopo.contaReceber.update({ where: { id: cr.id }, data: { nossoNumero: pagamento.id } });

    const querNota = op.emitirNfse ?? (cr.contrato ? cr.contrato.cobrancaEmitirNfse : integ.config.emitirNfse);
    if (integ.config.emitirNfse && querNota && !opcoes.semNfse) {
      try {
        const servico = servicoDaCobranca(integ.config.descricaoServico, cr, op.descricaoNfse);
        const nota = await emitirNfse(integ, pagamento.id, valor, servico, op.servico ?? cr.contrato?.cobrancaServicoNfse);
        await prismaSemEscopo.cobrancaAsaas.update({
          where: { id: reg.id },
          data: { nfseId: nota.id, nfseStatus: nota.status, nfseNumero: nota.number ?? null, nfsePdfUrl: nota.pdfUrl ?? null, nfseXmlUrl: nota.xmlUrl ?? null },
        });
      } catch (e) {
        // A cobrança já foi; a nota fica com o erro para reemitir.
        await prismaSemEscopo.cobrancaAsaas.update({ where: { id: reg.id }, data: { nfseStatus: "ERROR", nfseErro: (e as Error).message } });
      }
    }
    return { ok: true, cobrancaId: reg.id };
  } catch (e) {
    const msg = e instanceof ErroAsaas || e instanceof Error ? e.message : String(e);
    await prismaSemEscopo.cobrancaAsaas.update({ where: { id: reg.id }, data: { status: "ERRO", erro: msg } });
    return { ok: false, erro: msg };
  }
}

/** Reemite a NFS-e de uma cobrança cuja nota falhou. */
/** Reautoriza a nota rejeitada; se a Asaas não deixar, cancela-a e devolve null (caller cria outra). */
async function reenviarNotaExistente(integ: IntegracaoAsaas, nfseId: string): Promise<NotaAsaas | null> {
  try {
    return await asaas<NotaAsaas>(integ.cred, `/invoices/${nfseId}/authorize`, { method: "POST" });
  } catch {
    try { await asaas(integ.cred, `/invoices/${nfseId}/cancel`, { method: "POST" }); } catch { /* já cancelada/inexistente */ }
    return null;
  }
}

export async function reemitirNfse(contaReceberId: string): Promise<ResultadoEnvio> {
  const cob = await prismaSemEscopo.cobrancaAsaas.findUnique({
    where: { contaReceberId },
    include: { contaReceber: { select: { clienteId: true, descricao: true, contrato: { select: { numero: true, titulo: true, cobrancaDescricaoNfse: true, cobrancaServicoNfse: true } }, cliente: { select: { razaoSocial: true } }, dataCompetencia: true, dataVencimento: true } } },
  });
  if (!cob?.asaasPaymentId) return { ok: false, erro: "Título sem cobrança na Asaas." };
  if (cob.nfseStatus && !["ERROR", "CANCELED"].includes(cob.nfseStatus)) return { ok: false, erro: "A nota desta cobrança já foi emitida/agendada." };
  const integ = await integracaoAsaas(cob.empresaId);
  if (!integ) return { ok: false, erro: "Integração Asaas não configurada/ativa para esta empresa." };
  try {
    const op = (cob.opcoes ?? {}) as OpcoesCobranca;
    const servico = servicoDaCobranca(integ.config.descricaoServico, cob.contaReceber, op.descricaoNfse);
    const chave = op.servico ?? cob.contaReceber.contrato?.cobrancaServicoNfse;
    // E-mails extras do cliente (additionalEmails) atualizados antes: a nota vai por e-mail ao autorizar.
    if (cob.contaReceber.clienteId) await garantirClienteAsaas(integ, cob.contaReceber.clienteId).catch(() => {});
    // A Asaas não aceita outra nota na cobrança enquanto a rejeitada existe
    // ("Já existe uma nota fiscal agendada"). Primeiro reenvia a própria nota
    // (as mudanças no cadastro de serviço valem p/ as agendadas); se não der,
    // cancela a antiga e cria uma nova.
    const nota = (cob.nfseId ? await reenviarNotaExistente(integ, cob.nfseId) : null)
      ?? await emitirNfse(integ, cob.asaasPaymentId, Number(cob.valor), servico, chave);
    await prismaSemEscopo.cobrancaAsaas.update({
      where: { id: cob.id },
      data: { nfseId: nota.id, nfseStatus: nota.status, nfseErro: null, nfseNumero: nota.number ?? null, nfsePdfUrl: nota.pdfUrl ?? null, nfseXmlUrl: nota.xmlUrl ?? null },
    });
    return { ok: true, cobrancaId: cob.id };
  } catch (e) {
    await prismaSemEscopo.cobrancaAsaas.update({ where: { id: cob.id }, data: { nfseStatus: "ERROR", nfseErro: (e as Error).message } });
    return { ok: false, erro: (e as Error).message };
  }
}

/** Cancela a cobrança na Asaas (e a NFS-e, se emitida). O título não muda. */
export async function cancelarCobranca(contaReceberId: string): Promise<ResultadoEnvio> {
  const cob = await prismaSemEscopo.cobrancaAsaas.findUnique({ where: { contaReceberId } });
  if (!cob?.asaasPaymentId) return { ok: false, erro: "Título sem cobrança na Asaas." };
  const integ = await integracaoAsaas(cob.empresaId, false);
  if (!integ) return { ok: false, erro: "Integração Asaas não configurada para esta empresa." };
  try {
    if (cob.nfseId && cob.nfseStatus && !["CANCELED", "ERROR"].includes(cob.nfseStatus)) {
      await asaas(integ.cred, `/invoices/${cob.nfseId}/cancel`, { method: "POST" }).catch(() => null);
    }
    await asaas(integ.cred, `/payments/${cob.asaasPaymentId}`, { method: "DELETE" });
    await prismaSemEscopo.cobrancaAsaas.update({ where: { id: cob.id }, data: { status: "DELETED" } });
    return { ok: true, cobrancaId: cob.id };
  } catch (e) {
    return { ok: false, erro: (e as Error).message };
  }
}

/** Relê a cobrança e a nota na Asaas (botão "Atualizar" e rede de segurança do webhook). */
export async function sincronizarCobranca(contaReceberId: string): Promise<PagamentoAsaas | null> {
  const cob = await prismaSemEscopo.cobrancaAsaas.findUnique({ where: { contaReceberId } });
  if (!cob?.asaasPaymentId) return null;
  const integ = await integracaoAsaas(cob.empresaId, false);
  if (!integ) return null;
  const p = await asaas<PagamentoAsaas>(integ.cred, `/payments/${cob.asaasPaymentId}`);
  const nota = cob.nfseId ? await asaas<NotaAsaas>(integ.cred, `/invoices/${cob.nfseId}`).catch(() => null) : null;
  await prismaSemEscopo.cobrancaAsaas.update({
    where: { id: cob.id },
    data: {
      status: p.deleted ? "DELETED" : p.status, billingType: p.billingType,
      valorLiquido: p.netValue ?? null, linkFatura: p.invoiceUrl ?? null, linkBoleto: p.bankSlipUrl ?? null,
      ...(nota ? { nfseStatus: nota.status, nfseNumero: nota.number ?? null, nfsePdfUrl: nota.pdfUrl ?? null, nfseXmlUrl: nota.xmlUrl ?? null, nfseErro: nota.status === "ERROR" ? nota.statusDescription ?? cob.nfseErro : null } : {}),
    },
  });
  return p;
}

export type { CredencialAsaas };
