// Ligação com a central da loja (central/): o programa de Windows que repassa os
// pedidos entre os aparelhos quando a internet cai. Ela só vê texto cifrado.
// Nada aqui é obrigatório: sem a central, cada aparelho trabalha sozinho.
import { useSyncExternalStore } from "react";
import { chamar } from "./envio";
import { itensDoAparelho, REDE_VAZIA, type ItemRede, type PagoRede, type PedidoRede, type RedeDaLoja } from "./rede-dados";
import type { PdvCentralDados, PdvClienteNovo, PdvDados, PdvPedidoLocal, PdvRecebimentoLocal } from "./tipos";

const LOCAL = "127.0.0.1:8787";
const GUARDADO_MS = 3 * 86_400_000;
const ULTIMO = "pdv-central-endereco";

/** "permissao": o navegador precisa perguntar; "negada": a pessoa bloqueou. */
export type SituacaoRede = "sem" | "permissao" | "negada" | "procurando" | "ligado" | "fora";
export type EstadoRede = RedeDaLoja & { situacao: SituacaoRede; endereco: string | null };

let estado: EstadoRede = { ...REDE_VAZIA, situacao: "sem", endereco: null };
const ouvintes = new Set<() => void>();
const mudar = (m: Partial<EstadoRede>) => { estado = { ...estado, ...m }; ouvintes.forEach((f) => f()); };
const assinarEstado = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
const INICIAL = estado;
export const useRede = () => useSyncExternalStore(assinarEstado, () => estado, () => INICIAL);
export const redeAgora = () => estado;

// ── Navegador ───────────────────────────────────────────────────────────────
const ehLocal = (endereco: string) => endereco.startsWith("127.");

/** Página https falando com a rede da loja: o navegador exige dizer qual rede é. */
async function buscar(endereco: string, caminho: string, init: RequestInit, limiteMs: number): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), limiteMs);
  try {
    return await fetch(`http://${endereco}${caminho}`, { ...init, cache: "no-store", credentials: "omit", signal: ctl.signal, targetAddressSpace: ehLocal(endereco) ? "loopback" : "local" } as RequestInit);
  } finally { clearTimeout(t); }
}

/** null = este navegador não pergunta (ou não sabe dizer). */
async function permissao(): Promise<PermissionState | null> {
  for (const name of ["local-network", "local-network-access"]) {
    try { return (await navigator.permissions.query({ name: name as PermissionName })).state; } catch { /* nome de outra versão */ }
  }
  return null;
}

// ── Cifra e assinatura ──────────────────────────────────────────────────────
type Chaves = { assinar: CryptoKey; cifrar: CryptoKey; assinaturaHex: string };
const texto = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const deHex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));
const hmac = { name: "HMAC", hash: "SHA-256" };

async function derivar(chave: string): Promise<Chaves> {
  const raiz = await crypto.subtle.importKey("raw", deHex(chave), hmac, false, ["sign"]);
  const [a, c] = await Promise.all(["assinar", "cifrar"].map((uso) => crypto.subtle.sign("HMAC", raiz, texto.encode(uso))));
  return {
    assinaturaHex: hex(a), assinar: await crypto.subtle.importKey("raw", a, hmac, false, ["sign"]),
    cifrar: await crypto.subtle.importKey("raw", c, "AES-GCM", false, ["encrypt", "decrypt"]),
  };
}

// O id entra na conta: ninguém troca o conteúdo de um item pelo de outro.
async function cifrar(k: Chaves, id: string, v: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: texto.encode(id) }, k.cifrar, texto.encode(v)));
  let s = "";
  for (const b of [iv, c]) for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...Array.from(b.subarray(i, i + 8192)));
  return btoa(s);
}
async function decifrar(k: Chaves, id: string, v: string): Promise<string> {
  const b = Uint8Array.from(atob(v), (x) => x.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12), additionalData: texto.encode(id) }, k.cifrar, b.subarray(12)));
}

// ── Conversa com a central ──────────────────────────────────────────────────
type Ligacao = { central: PdvCentralDados; terminal: PdvDados["terminal"]; chaves: Chaves };
let ligacao: Ligacao | null = null;
let acertoRelogio = 0; // diferença para o relógio da central
let itens = new Map<string, { texto: string; em: number; valor: ItemRede }>();

async function pedir(l: Ligacao, endereco: string, metodo: string, caminho: string, corpo = "", limiteMs = 5_000): Promise<Response> {
  for (let tentativa = 0; ; tentativa++) {
    const hora = String(Date.now() + acertoRelogio);
    const soma = hex(await crypto.subtle.digest("SHA-256", texto.encode(corpo)));
    const assinatura = hex(await crypto.subtle.sign("HMAC", l.chaves.assinar, texto.encode([hora, metodo, caminho, soma].join("\n"))));
    const r = await buscar(endereco, caminho, {
      method: metodo, body: corpo || undefined,
      headers: { "X-Hora": hora, "X-Assinatura": assinatura, "X-Aparelho": `${l.terminal.id}|${encodeURIComponent(l.terminal.nome)}` },
    }, limiteMs);
    const certa = Number(r.headers.get("X-Hora"));
    if (r.status === 425 && certa && tentativa === 0) { acertoRelogio = certa - Date.now(); continue; }
    if (!r.ok) throw new Error(`central ${r.status}`);
    return r;
  }
}

type Mudancas = { serie: string; seq: number; itens: { id: string; seq: number; corpo: string; em: string }[] };
async function receber(l: Ligacao, m: Mudancas) {
  for (const i of m.itens) {
    try {
      const t = await decifrar(l.chaves, i.id, i.corpo);
      itens.set(i.id, { texto: t, em: Date.parse(i.em), valor: JSON.parse(t) });
    } catch { /* de outra chave ou estragado: não serve para ninguém */ }
  }
  if (m.itens.length > 0) mostrar();
}
function mostrar() {
  const limite = Date.now() + acertoRelogio - GUARDADO_MS;
  const pedidos: PedidoRede[] = [], pagos = new Map<string, PagoRede>();
  itens.forEach(({ valor, em }, id) => {
    if (em < limite) return;
    if (valor.tipo === "pedido") pedidos.push(valor); else if (valor.tipo === "pago") pagos.set(id.slice(2), valor);
  });
  mudar({ pedidos, pagos });
}

/** O primeiro endereço que responder com a chave da loja. */
async function achar(l: Ligacao, limiteMs: number): Promise<{ endereco: string; m: Mudancas }> {
  const ultimo = localStorage.getItem(ULTIMO);
  const todos = Array.from(new Set([...(ultimo ? [ultimo] : []), ...l.central.enderecos]));
  return Promise.any(todos.map(async (endereco) => ({ endereco, m: (await (await pedir(l, endereco, "GET", "/mudancas", "", limiteMs)).json()) as Mudancas })));
}

const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function manter(l: Ligacao, perguntar: boolean) {
  const vale = () => ligacao === l;
  for (let falhas = 0; vale(); falhas++) {
    const p = ultimoEhLocal() ? null : await permissao();
    if (!vale()) return;
    if (p === "denied") { mudar({ situacao: "negada", endereco: null }); await dormir(5_000); continue; }
    if (p === "prompt" && !perguntar) { mudar({ situacao: "permissao", endereco: null }); return; } // espera o clique (ligar)
    const limiteMs = perguntar ? 60_000 : 6_000; // com a pergunta na tela, espera a pessoa responder
    perguntar = false;
    if (estado.situacao !== "fora") mudar({ situacao: "procurando" });
    try {
      const { endereco, m } = await achar(l, limiteMs);
      if (!vale()) return;
      localStorage.setItem(ULTIMO, endereco);
      itens = new Map();
      await receber(l, m);
      if (m.itens.length === 0) mostrar();
      mudar({ situacao: "ligado", endereco });
      falhas = 0;
      void publicar();
      const { serie } = m;
      let { seq } = m;
      while (vale()) {
        if (ehLocal(endereco)) void conferirEndereco(l);
        const n = (await (await pedir(l, endereco, "GET", `/mudancas?serie=${serie}&desde=${seq}&espera=1`, "", 30_000)).json()) as Mudancas;
        if (!vale()) return;
        if (n.serie !== serie) break; // a central recomeçou do zero: lê tudo de novo
        await receber(l, n);
        seq = n.seq;
      }
    } catch {
      if (!vale()) return;
      mudar({ situacao: "fora", endereco: null });
    }
    await dormir(Math.min(3_000 * (falhas + 1), 20_000));
  }
}

/** No computador da central: o roteador mudou o endereço, os outros precisam saber. */
let avisado = "";
async function conferirEndereco(l: Ligacao) {
  const s = await centralDesteComputador();
  const novo = s?.enderecos.join() ?? "";
  if (!s || !novo || novo === avisado || novo === l.central.enderecos.join()) return;
  const res = await chamar("/api/pdv/central", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ terminalId: l.terminal.id, computador: s.computador, enderecos: s.enderecos, escolher: false }),
  });
  if (res?.ok) avisado = novo;
}
const ultimoEhLocal = () => ehLocal(localStorage.getItem(ULTIMO) ?? "");

/** Liga (ou religa) este aparelho. `perguntar` só com clique: o navegador pede permissão. */
export async function ligarRede(dados: PdvDados | null, perguntar = false): Promise<void> {
  const central = dados?.central;
  if (!dados || !central || !globalThis.crypto?.subtle) { ligacao = null; itens = new Map(); mudar({ ...REDE_VAZIA, situacao: "sem", endereco: null }); return; }
  const igual = ligacao && ligacao.terminal.id === dados.terminal.id && JSON.stringify(ligacao.central) === JSON.stringify(central);
  if (igual && !perguntar) return;
  const nova: Ligacao = { central, terminal: dados.terminal, chaves: await derivar(central.chave) };
  ligacao = nova;
  void manter(nova, perguntar);
}

// ── Compartilhar ────────────────────────────────────────────────────────────
let doAparelho = new Map<string, ItemRede>();
let publicando: Promise<void> | null = null, denovo = false;

export function compartilhar(dados: PdvDados, pedidos: PdvPedidoLocal[], recebimentos: PdvRecebimentoLocal[], clientesNovos: PdvClienteNovo[]) {
  doAparelho = itensDoAparelho(dados, pedidos, recebimentos, clientesNovos);
  return publicar();
}

/** Leva à central o que falta ou mudou. Falhou: tenta de novo ao religar. */
function publicar(): Promise<void> {
  if (publicando) { denovo = true; return publicando; }
  return (publicando = (async () => {
    do {
      denovo = false;
      const l = ligacao, { endereco } = estado;
      if (!l || !endereco) return;
      for (const [id, valor] of Array.from(doAparelho)) {
        const t = JSON.stringify(valor), tem = itens.get(id);
        if (tem?.texto === t) continue;
        // Outro caixa recebeu o mesmo pedido antes: fica o primeiro.
        if (valor.tipo === "pago" && tem?.valor.tipo === "pago" && tem.valor.chave !== valor.chave) continue;
        await pedir(l, endereco, "PUT", `/itens/${encodeURIComponent(id)}`, await cifrar(l.chaves, id, t));
        itens.set(id, { texto: t, em: Date.now() + acertoRelogio, valor });
      }
      mostrar();
    } while (denovo);
  })().catch(() => {}).finally(() => { publicando = null; }));
}

/** Reserva um pedido para este caixa. Sem a central, segue: cada um por si. */
export async function pegarPedido(chave: string): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const l = ligacao, { endereco } = estado;
  if (!l || !endereco) return { ok: true };
  try {
    const r = await (await pedir(l, endereco, "POST", "/pegar", JSON.stringify({ id: chave, por: l.terminal.id, semItem: `r:${chave}`, segundos: 300 }))).json();
    if (r.ok) return { ok: true };
    return { ok: false, motivo: r.por ? `${r.nome || "Outro caixa"} está recebendo este pedido agora.` : "Este pedido já foi recebido em outro caixa." };
  } catch { return { ok: true }; }
}
export function soltarPedido(chave: string) {
  const l = ligacao, { endereco } = estado;
  if (l && endereco) void pedir(l, endereco, "POST", "/soltar", JSON.stringify({ id: chave, por: l.terminal.id })).catch(() => {});
}

// ── Este computador como central ────────────────────────────────────────────
export type SaudeCentral = { versao: string; vinculada: boolean; lojaId: string; loja: string; computador: string; enderecos: string[] };

/** A central instalada neste computador, ou null. O navegador pode pedir permissão. */
export async function centralDesteComputador(): Promise<SaudeCentral | null> {
  try {
    const r = await buscar(LOCAL, "/saude", {}, 60_000);
    const j = await r.json();
    return j?.app === "central-pdv" && Array.isArray(j.enderecos) ? j : null;
  } catch { return null; }
}

/** Entrega à central a chave que só confere assinatura. Devolve o erro, se houver. */
export async function vincularCentral(c: PdvCentralDados): Promise<string | null> {
  try {
    const { assinaturaHex } = await derivar(c.chave);
    const r = await buscar(LOCAL, "/parear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lojaId: c.lojaId, loja: c.loja, chave: assinaturaHex }) }, 10_000);
    if (!r.ok) return (await r.json().catch(() => null))?.erro ?? "A central recusou.";
    localStorage.setItem(ULTIMO, LOCAL);
    return null;
  } catch { return "A central parou de responder. Tente de novo."; }
}
export const deixarDeSerCentral = () => localStorage.removeItem(ULTIMO);
