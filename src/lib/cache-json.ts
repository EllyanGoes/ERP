"use client";

// Cache de LEITURA para telas de lista/detalhe (stale-while-revalidate):
// ao voltar para a tela, mostra na hora o último JSON visto daquela URL e
// revalida em segundo plano — a tela não "vive carregando".
// Memória (sobrevive à troca de aba do ERP) + sessionStorage (sobrevive ao F5).
// Gravações devem chamar invalidarJson(prefixo) — ou basta o próximo load,
// que sempre revalida e sobrescreve.

const mem = new Map<string, unknown>();
const PREFIXO = "cj:";

export function lerJson<T>(url: string): T | undefined {
  if (mem.has(url)) return mem.get(url) as T;
  try {
    const s = sessionStorage.getItem(PREFIXO + url);
    if (s) { const v = JSON.parse(s) as T; mem.set(url, v); return v; }
  } catch { /* sem storage */ }
  return undefined;
}

export function gravarJson(url: string, valor: unknown) {
  mem.set(url, valor);
  try { sessionStorage.setItem(PREFIXO + url, JSON.stringify(valor)); } catch { /* cota cheia: fica só em memória */ }
}

export function invalidarJson(prefixo: string) {
  for (const k of Array.from(mem.keys())) if (k.startsWith(prefixo)) mem.delete(k);
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(PREFIXO + prefixo)) sessionStorage.removeItem(k);
    }
  } catch { /* ignora */ }
}

/** fetch + json com cache: chama `aplicar` já com o cache (se houver) e de novo com a resposta nova. */
export async function buscarJsonComCache<T>(url: string, aplicar: (v: T, doCache: boolean) => void): Promise<T | null> {
  const c = lerJson<T>(url);
  if (c !== undefined) aplicar(c, true);
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const v = (await r.json()) as T;
    gravarJson(url, v);
    aplicar(v, false);
    return v;
  } catch { return null; }
}
