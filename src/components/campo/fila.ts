// O que o app de campo guarda no celular: a última leitura de cada tela, o rascunho
// do que está sendo preenchido e a fila do que falta enviar (registros e fotos).
// Cada registro tem uma chave: reenviar não repete.
import { enviarFoto, type FotoPronta } from "@/lib/pdv/foto";

export type Efeito =
  | { t: "carregada" | "saiu"; cargaId: string }
  | { t: "entrega"; id: string; status: "ENTREGUE" | "NAO_ENTREGUE"; pessoa?: string; motivo?: string; recebido?: Record<string, number> | null }
  | { t: "retirada"; pedidoId: string; itens: { id: string; quantidade: number }[] }
  | { t: "retorno"; id: string };
export type Registro = {
  chave: string; usuario: string; em: string; rotulo: string; url: string; metodo: "POST" | "PATCH"; body: Record<string, unknown>;
  fotos: FotoPronta[]; /** registro onde as fotos entram, se não for este */ fotoEm?: string; efeito?: Efeito;
  /** o registro já chegou; faltam só fotos */ feito?: boolean; erro?: string; codigo?: string;
};
export type Resultado = { ok: true; guardado: boolean; data?: unknown } | { ok: false; erro: string; codigo?: string };

let banco: Promise<IDBDatabase> | null = null;
function abrir(): Promise<IDBDatabase> {
  return (banco ??= new Promise((ok, falha) => {
    const r = indexedDB.open("campo", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("fila", { keyPath: "chave" }); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); banco = null; }; ok(r.result); };
    r.onerror = () => { banco = null; falha(r.error); };
  }));
}
async function tx<T>(store: "kv" | "fila", modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrir();
  return new Promise((ok, falha) => { const t = db.transaction(store, modo), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => falha(t.error ?? new Error("O celular não conseguiu guardar.")); });
}
export const ler = <T,>(k: string) => tx<T | undefined>("kv", "readonly", (s) => s.get(k)).catch(() => undefined);
export const guardar = (k: string, v: unknown) => tx("kv", "readwrite", (s) => s.put(v, k));
export const apagar = (k: string) => tx("kv", "readwrite", (s) => s.delete(k)).catch(() => undefined);
export const listarFila = async () => (await tx<Registro[]>("fila", "readonly", (s) => s.getAll())).sort((a, b) => a.em.localeCompare(b.em));
const pôr = (r: Registro) => tx("fila", "readwrite", (s) => s.put(r));
export const tirarDaFila = async (chave: string) => { await tx("fila", "readwrite", (s) => s.delete(chave)); avisar(); };

export const MUDOU = "campo-mudou", FILA = "campo-fila", LOGIN = "campo-login";
const avisar = () => window.dispatchEvent(new Event(FILA));
/** Efeitos já aceitos que a lista guardada ainda não mostra. */
export const aceitos: { efeito: Efeito; em: number }[] = [];

/** Envia um registro. true = saiu da fila; "rede" = tentar depois; senão, recusado. */
async function mandar(r: Registro, soRegistro = false): Promise<{ fim: true; data?: unknown } | { fim: false; rede: true } | { fim: false; rede: false; erro: string; codigo?: string }> {
  let data: unknown;
  if (!r.feito) {
    let res: Response;
    try { res = await fetch(r.url, { method: r.metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(r.body) }); } catch { return { fim: false, rede: true }; }
    if (res.status === 401) { window.dispatchEvent(new Event(LOGIN)); return { fim: false, rede: true }; }
    const j = await res.json().catch(() => null);
    if (res.status >= 500 || !j) return { fim: false, rede: true };
    if (!res.ok) return { fim: false, rede: false, erro: j.error ?? "O ERP não aceitou este registro.", codigo: j.codigo };
    data = j.data;
    if (r.efeito) aceitos.push({ efeito: r.efeito, em: Date.now() });
    r = { ...r, feito: true, erro: undefined, codigo: undefined };
    if (r.fotos.length) { await pôr(r); if (soRegistro) return { fim: true, data }; }
  }
  while (r.fotos.length) {
    const e = await enviarFoto(r.fotos[0], r.fotoEm ?? r.chave);
    if (e?.login) window.dispatchEvent(new Event(LOGIN));
    if (e && (e.rede || e.login)) return { fim: false, rede: true };
    if (e) return { fim: false, rede: false, erro: `Foto: ${e.erro}` };
    r = { ...r, fotos: r.fotos.slice(1) };
    await pôr(r);
  }
  await tirarDaFila(r.chave);
  return { fim: true, data };
}

let vez: Promise<unknown> = Promise.resolve();
const naVez = <T,>(fn: () => Promise<T>): Promise<T> => { const p = vez.then(fn, fn); vez = p.catch(() => {}); return p; };

/** Guarda no celular e tenta enviar na hora. Recusa do ERP volta para a tela corrigir. */
export async function registrar(r: Omit<Registro, "em">): Promise<Resultado> {
  const reg: Registro = { ...r, em: new Date().toISOString() };
  try { await pôr(reg); } catch { return { ok: false, erro: "O celular está sem espaço para guardar. Apague algo e tente de novo." }; }
  avisar();
  // Com registro antigo esperando, este vai para o fim: a ordem importa.
  const antes = (await listarFila()).some((x) => x.usuario === r.usuario && x.chave !== r.chave && !x.erro && !x.feito);
  if (antes) { void enviarFila(r.usuario); return { ok: true, guardado: true }; }
  if (!navigator.onLine) return { ok: true, guardado: true };
  // A foto pode demorar: a tela só espera o registro; as fotos seguem pela fila.
  const feito = await naVez(() => mandar(reg, true).catch(() => ({ fim: false as const, rede: true as const })));
  if (feito.fim) { window.dispatchEvent(new Event(MUDOU)); avisar(); if (reg.fotos.length) void enviarFila(r.usuario); return { ok: true, guardado: false, data: feito.data }; }
  if (feito.rede) return { ok: true, guardado: true };
  await tirarDaFila(reg.chave);
  return { ok: false, erro: feito.erro, codigo: feito.codigo };
}

/** Envia o que ficou guardado, na ordem. Recusado fica marcado para a pessoa resolver. */
export const enviarFila = (usuario: string) => naVez(async () => {
  let foi = false;
  for (const r of await listarFila()) {
    if (r.usuario !== usuario || r.erro) continue;
    const x = await mandar(r).catch(() => ({ fim: false as const, rede: true as const }));
    if (x.fim) { foi = true; continue; }
    if (x.rede) break;
    const atual = (await listarFila()).find((y) => y.chave === r.chave);
    if (atual) await pôr({ ...atual, erro: x.erro, codigo: x.codigo });
  }
  avisar();
  if (foi) window.dispatchEvent(new Event(MUDOU));
});
export async function tentarDeNovo(r: Registro, mais?: Record<string, unknown>) { await pôr({ ...r, erro: undefined, codigo: undefined, body: { ...r.body, ...mais } }); avisar(); await enviarFila(r.usuario); }
