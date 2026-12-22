// Cache das listas do app de campo. A tela abre com a última leitura (memória ou
// IndexedDB) e o ERP é consultado por trás; a resposta nova troca a lista sozinha.
import { useSyncExternalStore } from "react";
import { apagar, guardar, ler, LOGIN, MUDOU } from "./fila";

/** `em` = quando o pedido SAIU: o que foi registrado depois disso ainda não está na lista. */
export type Lido = { data: unknown; em: number };
export type Busca = { t: "ok"; lido: Lido } | { t: "recusou"; erro: string } | { t: "login" } | { t: "rede" };

const LIMITE_MS = 20_000;
/** Leitura mais nova que isto aparece sem aviso de "atualizando". */
export const RECENTE_MS = 60_000;

const memoria = new Map<string, Lido>();
const indo = new Map<string, { em: number; p: Promise<Busca> }>();
let geracao = 0; // muda ao sair: resposta atrasada não volta para a memória
let mudouEm = 0;
if (typeof window !== "undefined") window.addEventListener(MUDOU, () => { mudouEm = Date.now(); });

// A empresa entra na chave: lista de uma loja nunca aparece na outra.
export const chaveDe = (eu: { id: string; empresaId: string }, url: string) => `dado:${eu.id}:${eu.empresaId}:${url}`;
export const daMemoria = (chave: string) => memoria.get(chave) ?? null;
export const esquecerMemoria = () => { geracao++; memoria.clear(); indo.clear(); };

/** Lista vazia antiga não é mostrada antes de conferir: "nada para carregar" enganaria. */
export const mostravel = (l: Lido | null, agora = Date.now()) => !!l && !(Array.isArray(l.data) && l.data.length === 0 && agora - l.em > RECENTE_MS);

export async function doAparelho(chave: string): Promise<Lido | null> {
  const antes = geracao, g = await ler<Lido>(chave), m = memoria.get(chave);
  if (m && (!g || m.em >= g.em)) return m;
  if (g && antes === geracao) memoria.set(chave, g);
  return g ?? null;
}

/** Busca no ERP. Pedidos iguais ao mesmo tempo viram um só, salvo se algo foi registrado depois que o primeiro saiu. */
export function buscar(chave: string, url: string): Promise<Busca> {
  const ja = indo.get(chave);
  if (ja && ja.em >= mudouEm) return ja.p;
  const em = Date.now(), antes = geracao;
  const p = (async (): Promise<Busca> => {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), LIMITE_MS);
    try {
      const r = await fetch(url, { cache: "no-store", signal: ctl.signal });
      if (r.status === 401) { window.dispatchEvent(new Event(LOGIN)); return { t: "login" }; }
      const j = await r.json();
      if (r.ok) {
        const m = memoria.get(chave);
        if (m && m.em > em) return { t: "ok", lido: m }; // resposta atrasada não desfaz a mais nova
        const lido = { data: j.data as unknown, em };
        if (antes === geracao) { memoria.set(chave, lido); void guardar(chave, lido).catch(() => {}); }
        return { t: "ok", lido };
      }
      if (r.status < 500) { memoria.delete(chave); void apagar(chave); return { t: "recusou", erro: j.error ?? "O ERP não respondeu." }; }
    } catch { /* sem sinal ou demorou demais */ } finally { clearTimeout(t); }
    return { t: "rede" };
  })().finally(() => { if (indo.get(chave)?.p === p) indo.delete(chave); });
  indo.set(chave, { em, p });
  return p;
}

/** Deixa prontas as listas das outras abas, uma de cada vez para não disputar o sinal. */
export async function adiantar(eu: { id: string; empresaId: string }, urls: string[], parar: () => boolean) {
  for (const url of urls) {
    if (parar() || !navigator.onLine) return;
    const chave = chaveDe(eu, url), m = memoria.get(chave);
    if (m && m.em >= mudouEm && Date.now() - m.em < RECENTE_MS) continue;
    if ((await buscar(chave, url)).t === "login") return;
  }
}

// ── Aviso discreto do que a tela está mostrando ─────────────────────────────
type Situacao = { em: number | null; falhou: boolean };
const telas = new Map<object, Situacao>();
const ouvintes = new Set<() => void>();
const quando = (em: number) => { const d = new Date(em), h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); return d.toDateString() === new Date().toDateString() ? `das ${h}` : `de ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${h}`; };
export function situar(tela: object, s: Situacao | null) { if (s) telas.set(tela, s); else telas.delete(tela); ouvintes.forEach((f) => f()); }
function texto() {
  const t = Array.from(telas.values());
  if (t.some((s) => s.em === null)) return "Carregando…";
  const velha = t.reduce<Situacao | null>((a, s) => (!a || s.em! < a.em! ? s : a), null);
  return velha ? `${velha.falhou ? "Sem resposta do ERP. Dados" : "Atualizando… dados"} ${quando(velha.em!)}` : "";
}
export const useSituacao = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, texto, () => "");
