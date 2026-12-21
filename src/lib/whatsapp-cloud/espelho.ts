// WhatsApp espelho (somente leitura) — processa o webhook da Cloud API.
// docs/whatsapp-inbox-prd.md fase 2a. O ERP NÃO envia nada pela API: grava as
// mensagens do cliente (field "messages"), os ecos do que o atendente mandou
// pelo app (coexistência: "smb_message_echoes") e o histórico sincronizado
// ("history"); cria o lead com o canal do "(ref: CÓDIGO)".
import { createHmac, timingSafeEqual } from "crypto";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { lerMensagemWhatsapp, formatarTelefone } from "@/lib/marketing/mensagem-whatsapp";

/** Confere X-Hub-Signature-256 = sha256 HMAC do corpo cru com o App Secret. Fail-closed. */
export function assinaturaValida(corpo: string, cabecalho: string | null, segredo = process.env.META_APP_SECRET): boolean {
  if (!segredo || !cabecalho?.startsWith("sha256=")) return false;
  const esperado = createHmac("sha256", segredo).update(corpo, "utf8").digest("hex");
  const recebido = cabecalho.slice(7);
  if (recebido.length !== esperado.length) return false;
  return timingSafeEqual(Buffer.from(recebido, "hex"), Buffer.from(esperado, "hex"));
}

type MsgMeta = {
  id: string;
  from?: string;
  to?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; mime_type?: string; caption?: string };
  video?: { id?: string; mime_type?: string; caption?: string };
  audio?: { id?: string; mime_type?: string };
  voice?: { id?: string; mime_type?: string };
  sticker?: { id?: string; mime_type?: string };
  document?: { id?: string; mime_type?: string; caption?: string; filename?: string };
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  referral?: { source_url?: string; headline?: string };
};

const soDigitos = (s?: string | null) => (s ?? "").replace(/\D/g, "");

/** Texto legível + mídia de uma mensagem da Meta. */
export function conteudo(m: MsgMeta): { tipo: string; texto: string | null; midiaId: string | null; midiaMime: string | null; midiaNome: string | null } {
  const tipo = m.type ?? "outro";
  const midia = m.image ?? m.video ?? m.audio ?? m.voice ?? m.sticker ?? m.document;
  let texto: string | null = m.text?.body ?? m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? null;
  if (!texto && m.location) texto = [m.location.name, m.location.address, `${m.location.latitude},${m.location.longitude}`].filter(Boolean).join(" · ");
  if (!texto && m.button?.text) texto = m.button.text;
  if (!texto && m.interactive) texto = m.interactive.button_reply?.title ?? m.interactive.list_reply?.title ?? null;
  return { tipo, texto, midiaId: midia?.id ?? null, midiaMime: midia?.mime_type ?? null, midiaNome: m.document?.filename ?? null };
}

/** Lead/cliente para o telefone: cliente existente liga; senão lead existente; senão cria. */
async function garantirContato(empresaId: string, telefone: string, nomePerfil: string | null, primeiraMsg: string | null, criarLead: boolean) {
  let contato = await db.waContato.findUnique({ where: { empresaId_telefone: { empresaId, telefone } } });
  if (contato) {
    if (nomePerfil && nomePerfil !== contato.nomePerfil) contato = await db.waContato.update({ where: { id: contato.id }, data: { nomePerfil } });
    return { contato, novo: false };
  }
  // Mesmo número com ou sem o 9 / DDI: compara pelos 8 últimos + DDD.
  const local = telefone.replace(/^55/, "");
  const chave = local.length >= 10 ? `${local.slice(0, 2)}%${local.slice(-8)}` : local;
  const [cliente] = await db.$queryRaw<{ id: string }[]>`
    select id from "Cliente"
    where regexp_replace(coalesce(celular,'') || ' ' || coalesce(telefone,''), '\\D', '', 'g') like ${"%" + chave + "%"}
    order by "createdAt" desc limit 1`;
  const [leadExistente] = cliente ? [] : await db.$queryRaw<{ id: string }[]>`
    select id from "Lead" where "empresaId" = ${empresaId} and ativo
      and regexp_replace(coalesce(telefone,''), '\\D', '', 'g') like ${"%" + chave + "%"}
    order by "createdAt" desc limit 1`;

  let leadId = leadExistente?.id ?? null;
  if (!cliente && !leadId && criarLead) {
    const lido = lerMensagemWhatsapp(primeiraMsg ?? "");
    const canal = lido.ref
      ? await db.linkCanal.findFirst({ where: { codigo: lido.ref, ativo: true, pagina: { empresaId } }, select: { id: true, campanhaId: true } })
      : await db.linkCanal.findFirst({ where: { tipo: "WHATSAPP", ativo: true, pagina: { empresaId } }, orderBy: { ordem: "asc" }, select: { id: true, campanhaId: true } });
    const etapa = await db.etapaLead.findFirst({ where: { ativo: true }, orderBy: { ordem: "asc" }, select: { id: true } });
    const lead = await db.lead.create({
      data: {
        empresaId,
        nome: nomePerfil || formatarTelefone(telefone),
        telefone: formatarTelefone(telefone),
        linkCanalId: canal?.id ?? null,
        campanhaId: canal?.campanhaId ?? null,
        etapaId: etapa?.id ?? null,
        observacoes: lido.texto ? `Primeira mensagem (WhatsApp): ${lido.texto}` : null,
        criadoPor: "WhatsApp (automático)",
        eventos: { create: { tipo: "CRIACAO", descricao: "Criado pela 1ª mensagem no WhatsApp", criadoPor: "WhatsApp (automático)" } },
      },
    });
    leadId = lead.id;
  }
  try {
    contato = await db.waContato.create({ data: { empresaId, telefone, nomePerfil, leadId, clienteId: cliente?.id ?? null } });
  } catch {
    // corrida entre dois webhooks do mesmo contato
    contato = await db.waContato.findUniqueOrThrow({ where: { empresaId_telefone: { empresaId, telefone } } });
  }
  return { contato, novo: true };
}

type Numero = { id: string; empresaId: string };

/** Grava uma mensagem (IN = do cliente, OUT = eco do app). Idempotente por metaId. */
async function gravar(numero: Numero, m: MsgMeta, direcao: "IN" | "OUT", nomePerfil: string | null, historico: boolean) {
  if (!m.id) return;
  if (await db.waMensagem.findUnique({ where: { metaId: m.id }, select: { id: true } })) return;
  const telefone = soDigitos(direcao === "IN" ? m.from : m.to);
  if (telefone.length < 10) return;
  const c = conteudo(m);
  const quando = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();

  const { contato } = await garantirContato(numero.empresaId, telefone, direcao === "IN" ? nomePerfil : null, c.texto, direcao === "IN" && !historico);
  let conversa = await db.waConversa.findUnique({ where: { contatoId: contato.id } });
  if (!conversa) {
    conversa = await db.waConversa.upsert({
      where: { contatoId: contato.id },
      create: { empresaId: numero.empresaId, numeroId: numero.id, contatoId: contato.id },
      update: {},
    });
  }
  try {
    await db.waMensagem.create({
      data: { conversaId: conversa.id, metaId: m.id, direcao, tipo: c.tipo, texto: c.texto, midiaId: c.midiaId, midiaMime: c.midiaMime, midiaNome: c.midiaNome, enviadaEm: quando, historico },
    });
  } catch {
    return; // metaId duplicado (reenvio da Meta)
  }

  // Canal da conversa: 1º ref que aparecer numa mensagem do cliente.
  let canalOrigemId = conversa.canalOrigemId;
  if (direcao === "IN" && !canalOrigemId && c.texto) {
    const ref = lerMensagemWhatsapp(c.texto).ref;
    if (ref) canalOrigemId = (await db.linkCanal.findFirst({ where: { codigo: ref, pagina: { empresaId: numero.empresaId } }, select: { id: true } }))?.id ?? null;
  }
  // Sem ref: herda o canal do lead criado agora (WhatsApp = chamou direto no número).
  if (direcao === "IN" && !historico && !canalOrigemId && contato.leadId) {
    canalOrigemId = (await db.lead.findUnique({ where: { id: contato.leadId }, select: { linkCanalId: true } }))?.linkCanalId ?? null;
  }
  const maisNova = !conversa.ultimaMensagemEm || quando > conversa.ultimaMensagemEm;
  await db.waConversa.update({
    where: { id: conversa.id },
    data: {
      canalOrigemId,
      ...(maisNova ? { ultimaMensagemEm: quando } : {}),
      ...(direcao === "IN" && (!conversa.ultimaDoClienteEm || quando > conversa.ultimaDoClienteEm) ? { ultimaDoClienteEm: quando } : {}),
      ...(direcao === "IN" && !historico ? { naoLidas: { increment: 1 } } : {}),
      ...(direcao === "OUT" && !historico ? { naoLidas: 0 } : {}),
      ...(direcao === "OUT" && !conversa.primeiraRespostaEm && conversa.ultimaDoClienteEm && quando >= conversa.ultimaDoClienteEm ? { primeiraRespostaEm: quando } : {}),
    },
  });
}

type Valor = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: MsgMeta[];
  message_echoes?: MsgMeta[];
  history?: { threads?: { id?: string; messages?: (MsgMeta & { history_context?: unknown })[] }[] }[];
};

/** Processa o corpo do webhook. Devolve quantas mensagens foram vistas. */
export async function processarWebhook(body: { object?: string; entry?: { changes?: { field?: string; value?: Valor }[] }[] }): Promise<number> {
  if (body?.object !== "whatsapp_business_account") return 0;
  let n = 0;
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      const v = ch.value ?? {};
      const pnid = v.metadata?.phone_number_id;
      if (!pnid) continue;
      const numero = await db.waNumero.findUnique({ where: { phoneNumberId: pnid }, select: { id: true, empresaId: true, ativo: true } });
      if (!numero?.ativo) continue;
      const negocio = soDigitos(v.metadata?.display_phone_number);
      const nome = (wa?: string) => v.contacts?.find((c) => soDigitos(c.wa_id) === soDigitos(wa))?.profile?.name ?? v.contacts?.[0]?.profile?.name ?? null;

      if (ch.field === "messages") {
        for (const m of v.messages ?? []) { await gravar(numero, m, "IN", nome(m.from), false); n++; }
      } else if (ch.field === "smb_message_echoes") {
        for (const m of v.message_echoes ?? []) { await gravar(numero, m, "OUT", null, false); n++; }
      } else if (ch.field === "history") {
        for (const h of v.history ?? []) for (const t of h.threads ?? []) for (const m of t.messages ?? []) {
          const deNos = negocio && soDigitos(m.from) === negocio;
          await gravar(numero, { ...m, to: m.to ?? t.id }, deNos ? "OUT" : "IN", deNos ? null : nome(m.from), true);
          n++;
        }
      }
      await db.waNumero.update({ where: { id: numero.id }, data: { ultimoEventoEm: new Date() } });
    }
  }
  return n;
}
