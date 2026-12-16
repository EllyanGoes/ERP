// Leitura das telas do PDV. No ERP é um fetch comum. No programa do PDV
// (/balcao), sem internet, a resposta sai do que está guardado no aparelho.
import { chamar } from "./envio";

export type Leitura<T> = { ok: true; data: T; /** quando foi guardado; null = veio agora do ERP */ guardado: string | null } | { ok: false; erro: string };
type Local = {
  /** false = nem tenta a rede (ex.: usuário está em outra empresa no ERP). */
  usarRede: () => boolean;
  responder: (url: string) => Promise<{ data: unknown; guardado: string } | { erro: string } | null>;
};

let local: Local | null = null;
export const ligarLeituraLocal = (l: Local | null) => { local = l; };
export const noPrograma = () => local !== null;

const LIMITE_MS = 8_000;

export async function lerPdv<T>(url: string): Promise<Leitura<T>> {
  const semRede = local && (!local.usarRede() || !navigator.onLine || url.includes("id=novo"));
  const res = semRede ? null : await chamar(url, {}, local ? LIMITE_MS : undefined);
  const j = await res?.json().catch(() => null);
  if (res?.ok && j?.data !== undefined) return { ok: true, data: j.data, guardado: null };
  // Recusa de verdade (permissão, dado inválido) vale também no aparelho.
  if (res && j?.error && res.status >= 400 && res.status < 500 && res.status !== 401) return { ok: false, erro: j.error };
  const r = await local?.responder(url).catch(() => null);
  if (r && "data" in r) return { ok: true, data: r.data as T, guardado: r.guardado };
  return { ok: false, erro: (r && "erro" in r && r.erro) || (local ? "Esta parte precisa de internet." : "Não foi possível carregar. Confira a conexão e atualize a página.") };
}
