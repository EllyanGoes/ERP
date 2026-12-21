// Página de links (estilo Linktree) com rastreio por canal — Marketing.
//
// Pública em /l/<slug>?c=<codigo> (ou /l/<slug>/<codigo>). A página registra a
// VISITA no servidor; cada botão passa por /l/<slug>/ir/<botaoId>?c=… que grava
// o CLIQUE e redireciona. O botão de WhatsApp leva o código do canal no fim da
// mensagem ("(ref: IG-BIO)") para o atendente saber de onde o cliente veio.
// Visitante = hash do dia (IP + navegador + segredo): conta pessoas únicas sem
// guardar IP. Robôs de pré-visualização (Instagram, WhatsApp, Facebook…) não contam.
import { createHash } from "crypto";
import { headers } from "next/headers";
import { prismaSemEscopo } from "@/lib/prisma";

export { TIPOS_CANAL, labelTipoCanal } from "@/lib/marketing/canais-tipos";

export const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Código de canal: minúsculas, números e hífen (vai na URL e na mensagem). */
export const normalizarCodigo = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

export const normalizarSlug = normalizarCodigo;

const ROBO = /bot|crawl|spider|facebookexternalhit|facebot|whatsapp|telegrambot|twitterbot|slackbot|linkedinbot|discordbot|preview|headless|python|curl|wget/i;

type Botao = { tipo: string; url: string | null; mensagem: string | null };
type CanalDestino = { tipo: string; valor: string | null };
type Pagina = { whatsapp: string | null; mensagem: string | null };

/** Para onde o botão leva (null = botão mal configurado). */
export function destinoBotao(b: Botao, p: Pagina, codigoCanal: string | null): string | null {
  const url = (b.url ?? "").trim();
  if (b.tipo === "WHATSAPP") {
    const bruto = soDigitos(url) || soDigitos(p.whatsapp);
    if (bruto.length < 10) return null;
    const num = bruto.length <= 11 ? `55${bruto}` : bruto; // DDD + número → com DDI do Brasil
    const base = (b.mensagem || p.mensagem || "Olá! Vim pela página de vocês.").trim();
    const texto = codigoCanal ? `${base}\n\n(ref: ${codigoCanal.toUpperCase()})` : base;
    return `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
  }
  if (b.tipo === "INSTAGRAM") {
    const user = url.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?]/)[0];
    return user ? `https://instagram.com/${encodeURIComponent(user)}` : null;
  }
  if (b.tipo === "TELEFONE") {
    const num = soDigitos(url);
    return num.length >= 8 ? `tel:+${num.length <= 11 ? `55${num}` : num}` : null;
  }
  if (b.tipo === "MAPA") {
    if (/^https:\/\//i.test(url)) return url;
    return url ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(url)}` : null;
  }
  return /^https?:\/\//i.test(url) ? url : url ? `https://${url}` : null;
}

/** Para onde o canal leva quando é botão da página (null = não linkável). */
export function destinoCanal(c: CanalDestino, p: Pagina, codigoOrigem: string | null): string | null {
  const v = (c.valor ?? "").trim();
  switch (c.tipo) {
    case "WHATSAPP": return destinoBotao({ tipo: "WHATSAPP", url: v, mensagem: null }, p, codigoOrigem);
    case "INSTAGRAM": return destinoBotao({ tipo: "INSTAGRAM", url: v, mensagem: null }, p, null);
    case "TELEFONE": return destinoBotao({ tipo: "TELEFONE", url: v, mensagem: null }, p, null);
    case "LOCALIZACAO": return destinoBotao({ tipo: "MAPA", url: v, mensagem: null }, p, null);
    case "EMAIL": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? `mailto:${v}` : null;
    case "ANUNCIO": case "IMPRESSO": case "INDICACAO": return null;
    default: return v ? destinoBotao({ tipo: "URL", url: v, mensagem: null }, p, null) : null;
  }
}

/** Garante a página (uma por empresa) — nasce com o nome e o slug da empresa. */
export async function garantirPagina(empresaId: string, usuario: string) {
  const existente = await prismaSemEscopo.linkPagina.findFirst({ where: { empresaId }, orderBy: { createdAt: "asc" } });
  if (existente) return existente;
  const e = await prismaSemEscopo.empresa.findUnique({ where: { id: empresaId }, select: { nomeFantasia: true, razaoSocial: true, slug: true } });
  const nome = e?.nomeFantasia || e?.razaoSocial || "Empresa";
  let slug = normalizarSlug(e?.slug || nome) || "empresa";
  if (await prismaSemEscopo.linkPagina.findUnique({ where: { slug } })) slug = `${slug}-${empresaId.slice(-4)}`;
  return prismaSemEscopo.linkPagina.create({
    data: { empresaId, slug, titulo: nome, mensagem: "Olá! Vim pela página de vocês e quero fazer um orçamento.", criadoPor: usuario },
  });
}

/** Dados da requisição para o evento (null = robô, não registra). */
function contexto(): { visitante: string; origem: string | null; aparelho: string } | null {
  const h = headers();
  const ua = h.get("user-agent") ?? "";
  if (!ua || ROBO.test(ua)) return null;
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "0";
  const dia = new Date().toISOString().slice(0, 10);
  const visitante = createHash("sha256").update(`${process.env.JWT_SECRET ?? ""}|${ip}|${ua}|${dia}`).digest("hex").slice(0, 20);
  let origem: string | null = null;
  try { const r = h.get("referer"); if (r) origem = new URL(r).hostname.replace(/^www\./, "").slice(0, 80); } catch { /* sem referer válido */ }
  const aparelho = /Mobi|Android|iPhone|iPad/i.test(ua) ? "MOBILE" : "DESKTOP";
  return { visitante, origem, aparelho };
}

/** Registra VISITA/CLIQUE (best-effort; nunca derruba a página). */
export async function registrarEvento(e: { paginaId: string; canalId: string | null; botaoId?: string | null; destinoId?: string | null; tipo: "VISITA" | "CLIQUE" }) {
  const ctx = contexto();
  if (!ctx) return;
  // O clique vem da própria página: a origem útil é a da visita, não /l/…
  const origem = e.tipo === "CLIQUE" ? null : ctx.origem;
  await prismaSemEscopo.linkEvento.create({
    data: { paginaId: e.paginaId, canalId: e.canalId, botaoId: e.botaoId ?? null, destinoId: e.destinoId ?? null, tipo: e.tipo, visitante: ctx.visitante, origem, aparelho: ctx.aparelho },
  }).catch(() => null);
}

/** Página ativa + botões ativos + canal (pelo código), para a rota pública. */
export async function paginaPublica(slug: string, codigo: string | null) {
  // "d.<host>" = acesso pelo domínio próprio (rewrite do middleware).
  const p = await prismaSemEscopo.linkPagina.findUnique({
    where: slug.startsWith("d.") ? { dominio: slug.slice(2) } : { slug },
    include: {
      canais: { where: { ativo: true }, orderBy: [{ ordem: "asc" }, { createdAt: "asc" }] },
      empresa: { select: { nomeFantasia: true, razaoSocial: true } },
    },
  });
  if (!p || !p.ativo) return null;
  const cod = codigo ? normalizarCodigo(codigo) : null;
  const canal = cod ? p.canais.find((c) => c.codigo === cod) ?? null : null;
  // Botões = canais marcados "na página" que têm destino; WhatsApp primeiro.
  const botoes = p.canais
    .filter((c) => c.naPagina && destinoCanal(c, p, null))
    .sort((a, b) => Number(b.tipo === "WHATSAPP") - Number(a.tipo === "WHATSAPP") || a.ordem - b.ordem);
  return { pagina: p, canal, botoes };
}
