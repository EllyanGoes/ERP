export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { GRAPH, guardarToken, lerToken } from "@/lib/whatsapp-cloud/config";

const schema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, "ID do número inválido"),
  wabaId: z.string().trim().regex(/^\d{5,30}$/).nullable().optional().or(z.literal("")),
  token: z.string().trim().min(20).max(1000).optional().or(z.literal("")),
  ativo: z.boolean().optional(),
});

// GET — conexão da empresa ativa (sem o token) + o que configurar na Meta.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const n = await db.waNumero.findUnique({ where: { empresaId } });
  return NextResponse.json({
    data: n ? { phoneNumberId: n.phoneNumberId, wabaId: n.wabaId, numeroExibicao: n.numeroExibicao, temToken: !!n.tokenCifrado, ativo: n.ativo, ultimoEventoEm: n.ultimoEventoEm } : null,
    webhook: {
      url: `${req.nextUrl.origin}/api/webhooks/whatsapp-cloud`,
      verifyTokenConfigurado: !!process.env.WA_CLOUD_VERIFY_TOKEN,
      appSecretConfigurado: !!process.env.META_APP_SECRET,
      campos: ["messages", "smb_message_echoes", "history"],
    },
    // Cadastro incorporado (botão "Conectar pelo app"): ids públicos do app da Meta.
    meta: { appId: process.env.META_APP_ID ?? null, configId: process.env.META_WA_CONFIG_ID ?? null },
  });
}

// PUT — salva/atualiza a conexão; testa o token na Meta e guarda o número exibido.
export async function PUT(req: NextRequest) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos" }, { status: 400 });
  const d = parsed.data;
  const atual = await db.waNumero.findUnique({ where: { empresaId } });
  const outro = await db.waNumero.findUnique({ where: { phoneNumberId: d.phoneNumberId } });
  if (outro && outro.empresaId !== empresaId) return NextResponse.json({ error: "Este número já está conectado em outra empresa." }, { status: 409 });

  const token = d.token || lerToken(atual?.tokenCifrado);
  let numeroExibicao = atual?.numeroExibicao ?? null;
  if (token) {
    const r = await fetch(`${GRAPH}/${d.phoneNumberId}?fields=display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return NextResponse.json({ error: `A Meta recusou: ${j?.error?.message ?? r.status}` }, { status: 400 });
    numeroExibicao = j.display_phone_number ?? numeroExibicao;
  }
  const dados = {
    phoneNumberId: d.phoneNumberId, wabaId: d.wabaId || null, numeroExibicao, ativo: d.ativo ?? true,
    ...(d.token ? { tokenCifrado: guardarToken(d.token) } : {}), atualizadoPor: auth.session.nome,
  };
  const n = atual
    ? await db.waNumero.update({ where: { id: atual.id }, data: dados })
    : await db.waNumero.create({ data: { ...dados, empresaId, criadoPor: auth.session.nome } });
  return NextResponse.json({ ok: true, numeroExibicao: n.numeroExibicao });
}
