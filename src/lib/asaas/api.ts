// Cliente HTTP da Asaas (API v3). Uma conta Asaas por EMPRESA — a chave vem de
// IntegracaoPagamento(provedor "ASAAS"), nunca de env. Ver lib/asaas/config.ts.
//
// Referência: docs.asaas.com — header `access_token`, JSON, erros em
// { errors: [{ code, description }] }.

export type AmbienteAsaas = "PRODUCAO" | "SANDBOX";

export const BASE_ASAAS: Record<AmbienteAsaas, string> = {
  PRODUCAO: "https://api.asaas.com/v3",
  SANDBOX: "https://api-sandbox.asaas.com/v3",
};

export class ErroAsaas extends Error {
  constructor(message: string, public status: number, public corpo?: unknown) {
    super(message);
    this.name = "ErroAsaas";
  }
}

export type CredencialAsaas = { apiKey: string; ambiente: AmbienteAsaas };

export async function asaas<T = unknown>(
  cred: CredencialAsaas,
  caminho: string,
  init: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> } = {},
): Promise<T> {
  const url = new URL(BASE_ASAAS[cred.ambiente] + caminho);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const r = await fetch(url, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    // Content-Type só com corpo: a Asaas devolve "erro desconhecido" em
    // DELETE/POST sem corpo marcados como JSON (testado no sandbox 07/12).
    headers: {
      access_token: cred.apiKey,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      Accept: "application/json",
      "User-Agent": "ERP-Grupo/1.0",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const texto = await r.text();
  let corpo: unknown = null;
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = texto; }
  if (!r.ok) {
    const erros = (corpo as { errors?: { description?: string; code?: string }[] } | null)?.errors;
    const msg = erros?.length
      ? erros.map((e) => e.description || e.code).join("; ")
      : r.status === 401 ? "Chave de API da Asaas inválida ou sem permissão." : `Asaas respondeu HTTP ${r.status}.`;
    throw new ErroAsaas(msg, r.status, corpo);
  }
  return corpo as T;
}

// ── Tipos (só os campos usados) ──────────────────────────────────────────────
export type PagamentoAsaas = {
  id: string; customer: string; status: string; billingType: string;
  value: number; netValue?: number | null; originalValue?: number | null; interestValue?: number | null;
  dueDate: string; paymentDate?: string | null; clientPaymentDate?: string | null; confirmedDate?: string | null;
  invoiceUrl?: string | null; bankSlipUrl?: string | null; externalReference?: string | null; deleted?: boolean;
};

export type NotaAsaas = {
  id: string; status: string; payment?: string | null; number?: string | null;
  pdfUrl?: string | null; xmlUrl?: string | null; statusDescription?: string | null; externalReference?: string | null;
};

export type ListaAsaas<T> = { data: T[]; hasMore: boolean; totalCount: number };

/** Status da Asaas que significam "dinheiro recebido/confirmado". */
export const STATUS_PAGO = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);

export const ROTULO_STATUS: Record<string, string> = {
  ENVIANDO: "Enviando", ERRO: "Erro ao enviar",
  PENDING: "Aguardando pagamento", OVERDUE: "Vencida", RECEIVED: "Recebida", CONFIRMED: "Confirmada",
  RECEIVED_IN_CASH: "Recebida em dinheiro", REFUNDED: "Estornada", REFUND_REQUESTED: "Estorno solicitado",
  REFUND_IN_PROGRESS: "Estorno em andamento", DELETED: "Cancelada", CHARGEBACK_REQUESTED: "Chargeback",
  CHARGEBACK_DISPUTE: "Chargeback em disputa", AWAITING_RISK_ANALYSIS: "Em análise",
};

export const ROTULO_NFSE: Record<string, string> = {
  SCHEDULED: "Agendada", AUTHORIZED: "Emitida", PROCESSING_CANCELLATION: "Cancelando",
  CANCELED: "Cancelada", CANCELLATION_DENIED: "Cancelamento negado", ERROR: "Erro", SYNCHRONIZED: "Enviada à prefeitura",
};
