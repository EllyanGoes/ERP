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

export const TIPOS_BOTAO = [
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "URL", label: "Site / link" },
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "MAPA", label: "Como chegar (mapa)" },
  { value: "TELEFONE", label: "Ligar" },
] as const;

export const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Código de canal: minúsculas, números e hífen (vai na URL e na mensagem). */
export const normalizarCodigo = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

export const normalizarSlug = normalizarCodigo;

const ROBO = /bot|crawl|spider|facebookexternalhit|facebot|whatsapp|telegrambot|twitterbot|slackbot|linkedinbot|discordbot|preview|headless|python|curl|wget/i;

type Botao = { tipo: string; url: string | null; mensagem: string | null };
type Pagina = { whatsapp: string | null; mensagem: string | null };

/** Para onde o botão leva (null = botão mal configurado). */
export function destinoBotao(b: Botao, p: Pagina, codigoCanal: string | null): string | null {
  const url = (b.url ?? "").trim();
  if (b.tipo === "WHATSAPP") {
    const num = soDigitos(url) || soDigitos(p.whatsapp);
    if (num.length < 10) return null;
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
export async function registrarEvento(e: { paginaId: string; canalId: string | null; botaoId?: string | null; tipo: "VISITA" | "CLIQUE" }) {
  const ctx = contexto();
  if (!ctx) return;
  // O clique vem da própria página: a origem útil é a da visita, não /l/…
  const origem = e.tipo === "CLIQUE" ? null : ctx.origem;
  await prismaSemEscopo.linkEvento.create({
    data: { paginaId: e.paginaId, canalId: e.canalId, botaoId: e.botaoId ?? null, tipo: e.tipo, visitante: ctx.visitante, origem, aparelho: ctx.aparelho },
  }).catch(() => null);
}

/** Página ativa + botões ativos + canal (pelo código), para a rota pública. */
export async function paginaPublica(slug: string, codigo: string | null) {
  const p = await prismaSemEscopo.linkPagina.findUnique({
    where: { slug },
    include: {
      botoes: { where: { ativo: true }, orderBy: { ordem: "asc" } },
      canais: codigo ? { where: { codigo: normalizarCodigo(codigo), ativo: true }, take: 1 } : false,
      empresa: { select: { nomeFantasia: true, razaoSocial: true } },
    },
  });
  if (!p || !p.ativo) return null;
  const canal = (p as { canais?: { id: string; codigo: string }[] }).canais?.[0] ?? null;
  return { pagina: p, canal };
}
