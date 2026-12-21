// Conexão do número (por empresa) — token da Meta só cifrado no cofre.
import { cifrar, decifrar, cofreConfigurado } from "@/lib/processos-cofre";
import { prismaSemEscopo as db } from "@/lib/prisma";

export const GRAPH = "https://graph.facebook.com/v21.0";
export const guardarToken = (v: string) => (cofreConfigurado() ? cifrar(v) : v);
export const lerToken = (v: string | null | undefined) => (!v ? null : v.startsWith("v1.") && cofreConfigurado() ? decifrar(v) : v);

/** Baixa a mídia da mensagem na Meta (media_id → URL temporária → bytes). */
export async function baixarMidiaMeta(empresaId: string, midiaId: string): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  const n = await db.waNumero.findUnique({ where: { empresaId }, select: { tokenCifrado: true } });
  const token = lerToken(n?.tokenCifrado);
  if (!token) return null;
  const info = await fetch(`${GRAPH}/${encodeURIComponent(midiaId)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!info.ok) return null;
  const j = (await info.json()) as { url?: string; mime_type?: string; file_size?: number };
  if (!j.url || (j.file_size ?? 0) > 16 * 1024 * 1024) return null;
  // A URL da mídia é sempre do CDN da Meta (lookaside.fbsbx.com); não seguir outro host.
  if (!/^https:\/\/[a-z0-9.-]+\.(fbsbx|facebook|whatsapp)\.(com|net)\//i.test(j.url)) return null;
  const arq = await fetch(j.url, { headers: { Authorization: `Bearer ${token}` } });
  if (!arq.ok) return null;
  return { bytes: await arq.arrayBuffer(), mime: j.mime_type ?? arq.headers.get("content-type") ?? "application/octet-stream" };
}
