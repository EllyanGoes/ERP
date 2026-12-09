// Leitura do envio final (multipart) da assinatura — comum à rota interna
// (presencial) e à pública (link no celular do colaborador).
import type { NextRequest } from "next/server";
import type { EvidenciasCliente } from "./epi";

const MAX_BYTES = 2.5 * 1024 * 1024;

export async function lerEnvioAssinatura(req: NextRequest): Promise<{ erro: string } | { selfie: Buffer; tracoPng: Buffer; traco: unknown; evidencias: EvidenciasCliente }> {
  const fd = await req.formData().catch(() => null);
  const selfie = fd?.get("selfie"), traco = fd?.get("traco");
  if (fd?.get("aceite") !== "1") return { erro: "É preciso aceitar os termos." };
  if (!(selfie instanceof File) || selfie.size === 0 || selfie.size > MAX_BYTES || !/jpe?g/.test(selfie.type)) return { erro: "Selfie ausente ou inválida." };
  if (!(traco instanceof File) || traco.size === 0 || traco.size > MAX_BYTES || traco.type !== "image/png") return { erro: "Assinatura ausente ou inválida." };
  let pontos: unknown = null, evid: EvidenciasCliente = {};
  try { pontos = JSON.parse(String(fd?.get("tracoPontos") ?? "null")); evid = JSON.parse(String(fd?.get("evidencias") ?? "{}")); } catch { /* segue sem */ }
  if (!Array.isArray(pontos) || pontos.flat().length < 10) return { erro: "Assinatura muito curta: assine de novo." };
  return {
    selfie: Buffer.from(await selfie.arrayBuffer()), tracoPng: Buffer.from(await traco.arrayBuffer()), traco: pontos,
    evidencias: { aparelho: evid.aparelho === "EMPRESA" ? "EMPRESA" : evid.aparelho === "PROPRIO" ? "PROPRIO" : undefined, userAgent: req.headers.get("user-agent") ?? evid.userAgent, tela: evid.tela, fuso: evid.fuso, idioma: evid.idioma, geo: evid.geo ?? null, geoNegada: !!evid.geoNegada },
  };
}

export const baseUrlDe = (req: NextRequest) => process.env.NEXT_PUBLIC_BASE_URL || req.nextUrl.origin;
