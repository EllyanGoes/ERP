export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { asaas } from "@/lib/asaas/api";
import { PROVEDOR_ASAAS, guardarSegredo, integracaoAsaas, novoTokenWebhook } from "@/lib/asaas/config";

const EVENTOS = [
  "PAYMENT_CREATED", "PAYMENT_UPDATED", "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE",
  "PAYMENT_DELETED", "PAYMENT_RESTORED", "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_RECEIVED_IN_CASH_UNDONE",
  "PAYMENT_CHARGEBACK_REQUESTED",
  "INVOICE_CREATED", "INVOICE_UPDATED", "INVOICE_SYNCHRONIZED", "INVOICE_AUTHORIZED",
  "INVOICE_PROCESSING_CANCELLATION", "INVOICE_CANCELED", "INVOICE_CANCELLATION_DENIED", "INVOICE_ERROR",
];

// Registra (ou refaz) o webhook da empresa na Asaas apontando para este ERP,
// com um token novo que a Asaas devolve no header asaas-access-token.
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const { empresaId, email } = await req.json().catch(() => ({}));
  const integ = await integracaoAsaas(String(empresaId ?? ""), false);
  if (!integ) return NextResponse.json({ error: "Salve a chave de API primeiro." }, { status: 422 });
  const registro = await prismaSemEscopo.integracaoPagamento.findUnique({ where: { empresaId_provedor: { empresaId, provedor: PROVEDOR_ASAAS } } });
  const url = `${req.nextUrl.origin}/api/webhooks/asaas/${encodeURIComponent(empresaId)}`;
  const token = novoTokenWebhook();
  try {
    if (registro?.webhookId) await asaas(integ.cred, `/webhooks/${registro.webhookId}`, { method: "DELETE" }).catch(() => null);
    const wh = await asaas<{ id: string }>(integ.cred, "/webhooks", {
      body: {
        name: "ERP — cobranças e notas",
        url,
        email: typeof email === "string" && email.includes("@") ? email : auth.session.email,
        enabled: true,
        interrupted: false,
        apiVersion: 3,
        authToken: token,
        sendType: "SEQUENTIALLY",
        events: EVENTOS,
      },
    });
    await prismaSemEscopo.integracaoPagamento.update({
      where: { empresaId_provedor: { empresaId, provedor: PROVEDOR_ASAAS } },
      data: { webhookId: wh.id, webhookToken: guardarSegredo(token) },
    });
    return NextResponse.json({ data: { ok: true, url } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
