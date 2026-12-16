// Banco local do balcão (IndexedDB). Sem dependência: dois armazéns — "meta"
// (dados para vender, sequência) e "pedidos" (fila de envio).
import { numeroBalcao } from "./calculo";
import type { PdvDados, PdvPedidoLocal } from "./tipos";

const NOME = "erp-balcao";
const VERSAO = 1;
const GUARDAR_ENVIADOS_MS = 7 * 86_400_000;

let conexao: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  return (conexao ??= new Promise<IDBDatabase>((ok, falha) => {
    const req = indexedDB.open(NOME, VERSAO);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("meta");
      req.result.createObjectStore("pedidos", { keyPath: "chave" });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); conexao = null; };
      ok(req.result);
    };
    req.onerror = () => { conexao = null; falha(req.error); };
  }));
}

const pedir = <T>(r: IDBRequest<T>) => new Promise<T>((ok, falha) => {
  r.onsuccess = () => ok(r.result);
  r.onerror = () => falha(r.error);
});
const concluir = (tx: IDBTransaction) => new Promise<void>((ok, falha) => {
  tx.oncomplete = () => ok();
  tx.onerror = () => falha(tx.error);
  tx.onabort = () => falha(tx.error ?? new Error("Gravação interrompida"));
});

export async function lerDados(): Promise<PdvDados | null> {
  const db = await abrir();
  return (await pedir(db.transaction("meta").objectStore("meta").get("dados"))) ?? null;
}

export async function gravarDados(dados: PdvDados): Promise<void> {
  const tx = (await abrir()).transaction("meta", "readwrite");
  tx.objectStore("meta").put(dados, "dados");
  await concluir(tx);
}

export async function listarPedidos(): Promise<PdvPedidoLocal[]> {
  const db = await abrir();
  const lista = (await pedir(db.transaction("pedidos").objectStore("pedidos").getAll())) as PdvPedidoLocal[];
  return lista.sort((a, b) => b.envio.vendidoEm.localeCompare(a.envio.vendidoEm));
}

/**
 * Numera e grava a venda numa transação só: ou o pedido existe com o seu
 * número, ou nada mudou. Duas abas abertas não repetem número.
 */
export async function salvarVenda(
  terminalNumero: number,
  montar: (numero: string) => PdvPedidoLocal,
): Promise<PdvPedidoLocal> {
  const tx = (await abrir()).transaction(["meta", "pedidos"], "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const meta = tx.objectStore("meta");
  const chaveSeq = `seq:${terminalNumero}`;
  const seq = ((await pedir(meta.get(chaveSeq))) ?? 0) + 1;
  const pedido = montar(numeroBalcao(terminalNumero, seq));
  meta.put(seq, chaveSeq);
  tx.objectStore("pedidos").add(pedido);
  await fim;
  return pedido;
}

export async function atualizarPedido(chave: string, mudanca: Partial<PdvPedidoLocal>): Promise<void> {
  const tx = (await abrir()).transaction("pedidos", "readwrite");
  const fim = concluir(tx);
  const loja = tx.objectStore("pedidos");
  const atual = (await pedir(loja.get(chave))) as PdvPedidoLocal | undefined;
  if (atual) loja.put({ ...atual, ...mudanca });
  await fim;
}

export async function excluirPedido(chave: string): Promise<void> {
  const tx = (await abrir()).transaction("pedidos", "readwrite");
  tx.objectStore("pedidos").delete(chave);
  await concluir(tx);
}

/** Apaga só o que JÁ foi enviado há mais de 7 dias. Pendente nunca é apagado. */
export async function limparEnviados(): Promise<void> {
  const limite = Date.now() - GUARDAR_ENVIADOS_MS;
  for (const p of await listarPedidos()) {
    if (p.situacao === "ENVIADO" && p.enviadoEm && Date.parse(p.enviadoEm) < limite) await excluirPedido(p.chave);
  }
}
