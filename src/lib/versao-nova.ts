// Programa instalado (PDV e app de campo) aberto durante uma publicação: a tela
// continua na versão antiga e, ao abrir uma parte que ainda não tinha usado,
// pede um arquivo que já não existe. Nesse caso recarrega na versão nova. O que
// está guardado no aparelho (pedidos, fila do app) fica no IndexedDB e não se perde.
const CHAVE = "recarregou-versao";

export function ehVersaoAntiga(e: unknown): boolean {
  const t = e instanceof Error ? `${e.name} ${e.message}` : String((e as { message?: string } | null)?.message ?? e ?? "");
  return /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|error loading dynamically/i.test(t);
}

/** Recarrega uma vez por minuto no máximo; false = não recarregou (sem internet ou acabou de tentar). */
export function recarregarVersaoNova(): boolean {
  if (typeof window === "undefined" || !navigator.onLine) return false;
  let ultima = 0;
  try { ultima = Number(sessionStorage.getItem(CHAVE) ?? 0); } catch { /* sem sessionStorage */ }
  if (Date.now() - ultima < 60_000) return false;
  try { sessionStorage.setItem(CHAVE, String(Date.now())); } catch { /* segue */ }
  window.location.reload();
  return true;
}
