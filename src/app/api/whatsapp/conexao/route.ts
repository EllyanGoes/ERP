export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { GRAPH, guardarToken, lerToken } from "@/lib/whatsapp-cloud/config";
import { deleteBlob } from "@/lib/blob";

const schema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, "ID do número inválido"),
  wabaId: z.string().trim().regex(/^\d{5,30}$/).nullable().optional().or(z.literal("")),
  token: z.string().trim().min(20).max(1000).optional().or(z.literal("")),
  ativo: z.boolean().optional(),
});

// GET — conexão da empresa ativa (sem o token) + o que configurar na Meta.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("pdv.whatsapp");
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
  const auth = await requireModulo("pdv.whatsapp");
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

// DELETE — desconecta o WhatsApp da empresa ativa: tira a assinatura do app na
// WABA (a Meta para de mandar eventos), apaga o token e desativa o número.
// ?apagar=1 (só ADMIN) apaga também conversas, mensagens, mídias e contatos —
// é o que a política em /legal/privacidade promete. Leads do CRM ficam.
export async function DELETE(req: NextRequest) {
  const auth = await requireModulo("pdv.whatsapp");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const apagar = req.nextUrl.searchParams.get("apagar") === "1";
  if (apagar && auth.session.perfil !== "ADMIN") return NextResponse.json({ error: "Só um administrador pode apagar o histórico." }, { status: 403 });
  const n = await db.waNumero.findUnique({ where: { empresaId } });
  if (!n) return NextResponse.json({ error: "WhatsApp não conectado nesta empresa." }, { status: 404 });

  const token = lerToken(n.tokenCifrado);
  let avisoMeta: string | null = null;
  if (token && n.wabaId) {
    const r = await fetch(`${GRAPH}/${n.wabaId}/subscribed_apps`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (!r?.ok) avisoMeta = "A Meta não confirmou a remoção da assinatura; remova o app em Meta Business Suite › Integrações, se continuar recebendo.";
  }

  if (!apagar) {
    await db.waNumero.update({ where: { id: n.id }, data: { ativo: false, tokenCifrado: null, atualizadoPor: auth.session.nome } });
    return NextResponse.json({ ok: true, apagado: false, avisoMeta });
  }

  const midias = await db.waMensagem.findMany({ where: { conversa: { numeroId: n.id }, midiaPath: { not: null } }, select: { midiaPath: true } });
  for (const m of midias) await deleteBlob(m.midiaPath);
  const [conversas] = await db.$transaction([
    db.waConversa.deleteMany({ where: { numeroId: n.id } }), // mensagens vão em cascata
    db.waContato.deleteMany({ where: { empresaId } }),
    db.waNumero.delete({ where: { id: n.id } }),
  ]);
  return NextResponse.json({ ok: true, apagado: true, conversas: conversas.count, midias: midias.length, avisoMeta });
}
