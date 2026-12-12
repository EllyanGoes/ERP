export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { enviarPush, pushConfigurado } from "@/lib/push";

// POST /api/push/teste — manda uma notificação de teste aos aparelhos do próprio usuário.
export async function POST() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  if (!pushConfigurado()) return NextResponse.json({ error: "Notificações push não configuradas no servidor." }, { status: 503 });
  const r = await enviarPush(auth.session.sub, {
    titulo: "Notificações ativas",
    mensagem: "É assim que os avisos do ERP vão chegar neste aparelho.",
    link: "/m",
    tipo: "PUSH_TESTE",
  });
  return NextResponse.json({ ok: true, ...r });
}
