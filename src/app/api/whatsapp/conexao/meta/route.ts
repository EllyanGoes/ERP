export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { GRAPH, guardarToken } from "@/lib/whatsapp-cloud/config";

// POST — fim do cadastro incorporado da Meta (coexistência: o número continua
// no app WhatsApp Business do celular). Troca o code pelo token do negócio,
// assina o app na WABA (senão o webhook não chega), grava a conexão da empresa
// ativa e pede a sincronização de contatos + histórico (só vale nas 1ªs 24h).
const schema = z.object({
  code: z.string().min(10).max(2000),
  wabaId: z.string().regex(/^\d{5,30}$/),
  phoneNumberId: z.string().regex(/^\d{5,30}$/),
});

export async function POST(req: NextRequest) {
  const auth = await requireModulo("pdv.whatsapp");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const appId = process.env.META_APP_ID, segredo = process.env.META_APP_SECRET;
  if (!appId || !segredo) return NextResponse.json({ error: "META_APP_ID / META_APP_SECRET não configurados no servidor." }, { status: 500 });
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: "A Meta não devolveu os dados da conexão." }, { status: 400 });
  const { code, wabaId, phoneNumberId } = p.data;

  const outro = await db.waNumero.findUnique({ where: { phoneNumberId } });
  if (outro && outro.empresaId !== empresaId) return NextResponse.json({ error: "Este número já está conectado em outra empresa." }, { status: 409 });

  const q = new URLSearchParams({ client_id: appId, client_secret: segredo, code });
  const t = await fetch(`${GRAPH}/oauth/access_token?${q}`);
  const tj = await t.json().catch(() => ({}));
  if (!t.ok || !tj.access_token) return NextResponse.json({ error: `A Meta recusou o código: ${tj?.error?.message ?? t.status}` }, { status: 400 });
  const token: string = tj.access_token;
  const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const info = await fetch(`${GRAPH}/${phoneNumberId}?fields=display_phone_number,verified_name`, { headers: H }).then((r) => r.json()).catch(() => ({}));
  const sub = await fetch(`${GRAPH}/${wabaId}/subscribed_apps`, { method: "POST", headers: H }).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }));

  const dados = { phoneNumberId, wabaId, numeroExibicao: info?.display_phone_number ?? null, ativo: true, tokenCifrado: guardarToken(token), atualizadoPor: auth.session.nome };
  const atual = await db.waNumero.findUnique({ where: { empresaId } });
  if (atual) await db.waNumero.update({ where: { id: atual.id }, data: dados });
  else await db.waNumero.create({ data: { ...dados, empresaId, criadoPor: auth.session.nome } });

  const sync = async (tipo: string) => {
    const r = await fetch(`${GRAPH}/${phoneNumberId}/smb_app_data`, { method: "POST", headers: H, body: JSON.stringify({ messaging_product: "whatsapp", sync_type: tipo }) });
    return r.ok ? "ok" : ((await r.json().catch(() => ({})))?.error?.message ?? String(r.status));
  };
  const contatos = await sync("smb_app_state_sync");
  const historico = await sync("history");

  return NextResponse.json({
    ok: true, numeroExibicao: dados.numeroExibicao, nome: info?.verified_name ?? null,
    webhookAssinado: !!sub?.success, avisoWebhook: sub?.success ? null : sub?.error?.message ?? null,
    sincronizacao: { contatos, historico },
  });
}
