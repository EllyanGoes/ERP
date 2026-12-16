// Banco local do balcão (IndexedDB). Sem dependência: "meta" (dados para vender,
// sequência), "pedidos" (fila de envio) e "turnos" (caixa aberto e fechados).
import { numeroBalcao } from "./calculo";
import type { PdvDados, PdvPedidoLocal, PdvTurnoLocal, TurnoEntrada } from "./tipos";

const NOME = "erp-balcao";
const VERSAO = 2;
const GUARDAR_ENVIADOS_MS = 7 * 86_400_000;
const GUARDAR_TURNOS_MS = 30 * 86_400_000;

let conexao: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  return (conexao ??= new Promise<IDBDatabase>((ok, falha) => {
    const req = indexedDB.open(NOME, VERSAO);
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        req.result.createObjectStore("meta");
        req.result.createObjectStore("pedidos", { keyPath: "chave" });
      }
      if (e.oldVersion < 2) req.result.createObjectStore("turnos", { keyPath: "chave" });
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
 * número, ou nada mudou. Duas abas abertas não repetem número. Se a venda foi
 * recebida, o dinheiro entra no caixa aberto na mesma transação.
 */
/** Número que o próximo pedido deste aparelho vai receber (o salvarVenda é quem reserva). */
export async function proximoNumero(terminalNumero: number): Promise<string> {
  const tx = (await abrir()).transaction("meta", "readonly");
  const seq = ((await pedir(tx.objectStore("meta").get(`seq:${terminalNumero}`))) ?? 0) + 1;
  return numeroBalcao(terminalNumero, seq);
}

export async function salvarVenda(
  terminalNumero: number,
  montar: (numero: string) => PdvPedidoLocal,
  caixa?: { turno: string; entradas: TurnoEntrada[] },
): Promise<PdvPedidoLocal> {
  const tx = (await abrir()).transaction(["meta", "pedidos", "turnos"], "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  if (caixa) {
    const turno = (await pedir(tx.objectStore("turnos").get(caixa.turno))) as PdvTurnoLocal | undefined;
    if (!turno || turno.fechamento) { tx.abort(); await fim.catch(() => {}); throw new CaixaFechadoError(); }
    tx.objectStore("turnos").put({ ...turno, entradas: [...turno.entradas, ...caixa.entradas] });
  }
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
  const antigos = (await listarTurnos()).filter((t) => t.fechamento && t.rev === t.revEnviada && Date.parse(t.fechamento.fechadoEm) < Date.now() - GUARDAR_TURNOS_MS);
  if (antigos.length === 0) return;
  const tx = (await abrir()).transaction("turnos", "readwrite");
  for (const t of antigos) tx.objectStore("turnos").delete(t.chave);
  await concluir(tx);
}

export class CaixaFechadoError extends Error {}

/** Do mais novo ao mais antigo. */
export async function listarTurnos(): Promise<PdvTurnoLocal[]> {
  const db = await abrir();
  const lista = (await pedir(db.transaction("turnos").objectStore("turnos").getAll())) as PdvTurnoLocal[];
  return lista.sort((a, b) => b.abertoEm.localeCompare(a.abertoEm));
}

/** Abre o caixa. Se outra aba já abriu, fica com o que existe. */
export async function abrirTurno(novo: PdvTurnoLocal): Promise<void> {
  const tx = (await abrir()).transaction("turnos", "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const loja = tx.objectStore("turnos");
  const todos = (await pedir(loja.getAll())) as PdvTurnoLocal[];
  if (!todos.some((t) => t.empresaId === novo.empresaId && !t.fechamento)) loja.add(novo);
  await fim;
}

/** Muda o caixa numa transação só. `mudar` devolve null para não mexer. */
export async function mudarTurno(chave: string, mudar: (t: PdvTurnoLocal) => PdvTurnoLocal | null): Promise<void> {
  const tx = (await abrir()).transaction("turnos", "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const loja = tx.objectStore("turnos");
  const atual = (await pedir(loja.get(chave))) as PdvTurnoLocal | undefined;
  const novo = atual ? mudar(atual) : null;
  if (novo) loja.put(novo);
  await fim;
}
