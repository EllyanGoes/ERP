// Usado no servidor (unificar PDFs) e na UI (sugestão do título) — sem dependências.

/** Tira o sufixo de divisão: " — parte 1/3 (pág. 1–48)", " (parte 2 de 3)", " (pág. 49–96)". */
export function tituloSemParte(t: string): string {
  return t
    .replace(/\s*[—–-]\s*parte\s+\d+\s*(?:\/|de)\s*\d+.*$/i, "")
    .replace(/\s*\(\s*parte\s+\d+\s*(?:\/|de)\s*\d+\s*\)/gi, "")
    .replace(/\s*\(\s*p[áa]g(?:s|inas?)?\.?\s*\d+\s*[–—-]\s*\d+\s*\)/gi, "")
    .trim() || t;
}
