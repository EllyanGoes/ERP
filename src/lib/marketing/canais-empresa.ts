// Gestão de canais da empresa (Marketing › Canais) — servidor.
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { normalizarCodigo, soDigitos } from "@/lib/marketing/links";
import type { SessionPayload } from "@/lib/auth";

export const empresaAtiva = (s: SessionPayload) => s.activeEmpresaId ?? EMPRESA_PADRAO_ID;

/** O número do WhatsApp da página = o do 1º canal WhatsApp ativo (destino dos links). */
export async function sincronizarWhatsapp(paginaId: string) {
  const w = await prismaSemEscopo.linkCanal.findFirst({ where: { paginaId, tipo: "WHATSAPP", ativo: true }, orderBy: [{ ordem: "asc" }, { createdAt: "asc" }], select: { valor: true } });
  const num = soDigitos(w?.valor);
  await prismaSemEscopo.linkPagina.update({ where: { id: paginaId }, data: { whatsapp: num.length >= 10 ? (num.length <= 11 ? `55${num}` : num) : null } });
}

/** Código livre e único na página (a partir do pedido, do nome ou do tipo). */
export async function codigoLivre(paginaId: string, base: string, ignorarId?: string): Promise<string> {
  let raiz = normalizarCodigo(base) || "canal";
  if (raiz === "ir") raiz = "ir-1";
  const usados = new Set((await prismaSemEscopo.linkCanal.findMany({ where: { paginaId, NOT: ignorarId ? { id: ignorarId } : undefined }, select: { codigo: true } })).map((c) => c.codigo));
  if (!usados.has(raiz)) return raiz;
  for (let i = 2; i < 100; i++) if (!usados.has(`${raiz}-${i}`)) return `${raiz}-${i}`;
  return `${raiz}-${Date.now().toString(36)}`;
}
