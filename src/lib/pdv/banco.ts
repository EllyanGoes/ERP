// Banco local do balcão (IndexedDB). Sem dependência: "meta" (dados para vender,
// sequência, histórico), "pedidos" (fila de envio), "turnos" (caixa aberto e
// fechados), "clientes" (cadastrados sem internet) e "recebimentos" (pagamento
// de pedidos que já estavam no ERP) e "orcamentos" (rascunhos com validade,
// guardados neste aparelho até virarem pedido).
import { numeroBalcao } from "./calculo";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import type { PdvClienteNovo, PdvDados, PdvOrcamentoLocal, PdvHistorico, PdvPedidoLocal, PdvRecebimentoLocal, PdvTurnoLocal, TurnoEntrada } from "./tipos";

const NOME = "erp-balcao";
const VERSAO = 4;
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
      if (e.oldVersion < 3) {
        req.result.createObjectStore("clientes", { keyPath: "id" });
        req.result.createObjectStore("recebimentos", { keyPath: "pedidoId" });
      }
      if (e.oldVersion < 4) req.result.createObjectStore("orcamentos", { keyPath: "chave" });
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
  const fim = concluir(tx);
  const loja = tx.objectStore("meta");
  // Os apelidos (cliente novo → id do ERP) são só do aparelho: não vêm do ERP.
  const antes = (await pedir(loja.get("dados"))) as PdvDados | undefined;
  loja.put({ ...dados, apelidos: { ...antes?.apelidos, ...dados.apelidos } }, "dados");
  await fim;
}

export async function lerHistorico(): Promise<PdvHistorico | null> {
  const db = await abrir();
  return (await pedir(db.transaction("meta").objectStore("meta").get("historico"))) ?? null;
}

export async function gravarHistorico(h: PdvHistorico): Promise<void> {
  const tx = (await abrir()).transaction("meta", "readwrite");
  tx.objectStore("meta").put(h, "historico");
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
  // O cliente novo pode ter ido para o ERP enquanto a venda era montada.
  const apelidos = ((await pedir(meta.get("dados"))) as PdvDados | undefined)?.apelidos;
  pedido.envio.clienteId = apelidos?.[pedido.envio.clienteId] ?? pedido.envio.clienteId;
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
  const recebidos = (await listarRecebimentos()).filter((r) => r.situacao === "ENVIADO" && r.enviadoEm && Date.parse(r.enviadoEm) < limite);
  if (recebidos.length > 0) {
    const tx = (await abrir()).transaction("recebimentos", "readwrite");
    for (const r of recebidos) tx.objectStore("recebimentos").delete(r.pedidoId);
    await concluir(tx);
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

/** Cliente cadastrado sem internet tem id provisório até chegar ao ERP. */
export const ehClienteNovo = (id: string) => id.startsWith("novo:");

export async function listarClientesNovos(): Promise<PdvClienteNovo[]> {
  const db = await abrir();
  return (await pedir(db.transaction("clientes").objectStore("clientes").getAll())) as PdvClienteNovo[];
}

export async function salvarClienteNovo(dados: PdvClienteNovo["dados"]): Promise<PdvClienteNovo> {
  const digitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
  // Sem CPF (pessoa física só com contato): mesmo telefone + mesmo nome.
  const chave = (d: PdvClienteNovo["dados"]) => digitos(d.cpfCnpj) || `${digitos(d.celular || d.telefone).slice(-8)}|${d.nome.trim().toLowerCase()}`;
  const tx = (await abrir()).transaction("clientes", "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const loja = tx.objectStore("clientes");
  const igual = ((await pedir(loja.getAll())) as PdvClienteNovo[]).find((c) => chave(c.dados) === chave(dados));
  const cliente = igual ?? { id: `novo:${crypto.randomUUID()}`, criadoEm: new Date().toISOString(), dados };
  if (!igual) loja.add(cliente);
  await fim;
  return cliente;
}

/**
 * O ERP respondeu sobre o cliente novo: as vendas dele passam a usar o cadastro
 * de verdade. Recusado, viram consumidor final com o nome nas observações: a
 * venda e o dinheiro não podem ficar presos por causa do cadastro.
 */
export async function resolverClienteNovo(c: PdvClienteNovo, r: { id: string; nome: string; doc: string | null } | { recusa: string }): Promise<void> {
  const tx = (await abrir()).transaction(["meta", "pedidos", "clientes"], "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const destino = "id" in r ? r.id : CONSUMIDOR_FINAL_ID;
  const nota = "id" in r ? "" : `Cliente: ${[c.dados.nome, c.dados.cpfCnpj || c.dados.celular || c.dados.telefone].filter(Boolean).join(", ")}. Cadastro não aceito: ${r.recusa}`;
  const pedidos = tx.objectStore("pedidos"), meta = tx.objectStore("meta");
  for (const p of (await pedir(pedidos.getAll())) as PdvPedidoLocal[]) {
    if (p.envio.clienteId !== c.id) continue;
    pedidos.put({ ...p, envio: { ...p.envio, clienteId: destino, observacoes: [p.envio.observacoes, nota].filter(Boolean).join("\n").slice(0, 500) || null } });
  }
  const dados = (await pedir(meta.get("dados"))) as PdvDados | undefined;
  if (dados) meta.put({
    ...dados, apelidos: { ...dados.apelidos, [c.id]: destino },
    clientes: "id" in r && !dados.clientes.some((x) => x.id === r.id) ? [...dados.clientes, { id: r.id, nome: r.nome, doc: r.doc, credito: 0 }] : dados.clientes,
  }, "dados");
  tx.objectStore("clientes").delete(c.id);
  await fim;
}

export async function listarRecebimentos(): Promise<PdvRecebimentoLocal[]> {
  const db = await abrir();
  return (await pedir(db.transaction("recebimentos").objectStore("recebimentos").getAll())) as PdvRecebimentoLocal[];
}

/** Grava o pagamento e a entrada no caixa juntos. Um pedido só é recebido uma vez no aparelho. */
export async function salvarRecebimento(novo: PdvRecebimentoLocal, turno: string, entradas: TurnoEntrada[]): Promise<void> {
  const tx = (await abrir()).transaction(["recebimentos", "turnos"], "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const loja = tx.objectStore("recebimentos"), turnos = tx.objectStore("turnos");
  const aberto = (await pedir(turnos.get(turno))) as PdvTurnoLocal | undefined;
  // O mesmo pedido pode ter vindo da fila do ERP e da rede da loja: vale o número do balcão.
  const ja = ((await pedir(loja.getAll())) as PdvRecebimentoLocal[]).some((r) => r.pedidoId === novo.pedidoId || (!!novo.pedido.pdvNumero && r.pedido.pdvNumero === novo.pedido.pdvNumero));
  if (!aberto || aberto.fechamento || ja) { tx.abort(); await fim.catch(() => {}); throw ja ? new JaRecebidoError() : new CaixaFechadoError(); }
  turnos.put({ ...aberto, entradas: [...aberto.entradas, ...entradas] });
  loja.add(novo);
  await fim;
}
export class JaRecebidoError extends Error {}

export async function atualizarRecebimento(pedidoId: string, mudanca: Partial<PdvRecebimentoLocal>): Promise<void> {
  const tx = (await abrir()).transaction("recebimentos", "readwrite");
  const fim = concluir(tx);
  const loja = tx.objectStore("recebimentos");
  const atual = (await pedir(loja.get(pedidoId))) as PdvRecebimentoLocal | undefined;
  if (atual) loja.put({ ...atual, ...mudanca });
  await fim;
}

// ── Orçamentos ──────────────────────────────────────────────────────────────
// Guardados no aparelho e compartilhados com os outros aparelhos da empresa
// (lib/pdv/orcamentos.ts). Não entram na fila do caixa, não reservam estoque
// nem geram título. Ao virar pedido, guardam o número do pedido.
const GUARDAR_ORCAMENTOS_MS = 60 * 86_400_000;

export async function listarOrcamentos(): Promise<PdvOrcamentoLocal[]> {
  const tx = (await abrir()).transaction("orcamentos", "readwrite");
  const loja = tx.objectStore("orcamentos");
  const todos = (await pedir(loja.getAll())) as PdvOrcamentoLocal[];
  const corte = new Date(Date.now() - GUARDAR_ORCAMENTOS_MS).toISOString();
  for (const o of todos) if (o.criadoEm < corte) loja.delete(o.chave);
  return todos.filter((o) => o.criadoEm >= corte && !o.excluido).sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
}

/** Orçamentos mudados aqui que ainda não foram ao ERP (inclui os excluídos aqui). */
export async function orcamentosParaEnviar(): Promise<PdvOrcamentoLocal[]> {
  const todos = (await pedir((await abrir()).transaction("orcamentos").objectStore("orcamentos").getAll())) as PdvOrcamentoLocal[];
  return todos.filter((o) => o.enviado !== true);
}

/**
 * Junta o que veio do ERP (orçamentos da loja): o ERP aceitou os `aceitos`
 * (ficam marcados como enviados; os excluídos somem). Dos que vieram, vale o mais
 * novo, a não ser que o daqui ainda não tenha sido enviado.
 */
export async function aplicarOrcamentosDaLoja(daLoja: PdvOrcamentoLocal[] | null, aceitos: string[]): Promise<void> {
  const tx = (await abrir()).transaction("orcamentos", "readwrite");
  const fim = concluir(tx);
  const loja = tx.objectStore("orcamentos");
  const locais = new Map(((await pedir(loja.getAll())) as PdvOrcamentoLocal[]).map((o) => [o.chave, o]));
  for (const chave of aceitos) {
    const o = locais.get(chave);
    if (!o) continue;
    if (o.excluido) { loja.delete(chave); locais.delete(chave); } else { o.enviado = true; loja.put(o); }
  }
  if (!daLoja) { await fim; return; } // só confirmou o envio; a lista da loja não veio
  const noErp = new Set(daLoja.map((o) => o.chave));
  for (const o of daLoja) {
    const aqui = locais.get(o.chave);
    if (aqui && aqui.enviado !== true) continue; // mudança daqui ainda não enviada
    if (o.excluido) { if (aqui) loja.delete(o.chave); continue; }
    if (!aqui || (o.atualizadoEm ?? "") > (aqui.atualizadoEm ?? "")) loja.put({ ...o, enviado: true });
  }
  // Enviado antes e sumiu do ERP (mais de 60 dias): sai daqui também.
  for (const o of Array.from(locais.values())) if (o.enviado === true && !noErp.has(o.chave)) loja.delete(o.chave);
  await fim;
}

/** Grava (novo ganha número O<aparelho>-0001) ou atualiza um orçamento. */
export async function salvarOrcamento(terminalNumero: number, o: Omit<PdvOrcamentoLocal, "numero"> & { numero?: string }): Promise<PdvOrcamentoLocal> {
  const tx = (await abrir()).transaction(["meta", "orcamentos"], "readwrite", { durability: "strict" });
  const fim = concluir(tx);
  const loja = tx.objectStore("orcamentos"), meta = tx.objectStore("meta");
  const antes = (await pedir(loja.get(o.chave))) as PdvOrcamentoLocal | undefined;
  let numero = o.numero ?? antes?.numero;
  if (!numero) {
    const seq = ((await pedir(meta.get(`orc:${terminalNumero}`))) ?? 0) + 1;
    meta.put(seq, `orc:${terminalNumero}`);
    numero = `O${terminalNumero}-${String(seq).padStart(4, "0")}`;
  }
  const salvo = { ...o, numero, atualizadoEm: new Date().toISOString(), enviado: false } as PdvOrcamentoLocal;
  loja.put(salvo);
  await fim;
  return salvo;
}

export async function mudarOrcamento(chave: string, mudanca: Partial<PdvOrcamentoLocal>): Promise<void> {
  const tx = (await abrir()).transaction("orcamentos", "readwrite");
  const fim = concluir(tx);
  const loja = tx.objectStore("orcamentos");
  const atual = (await pedir(loja.get(chave))) as PdvOrcamentoLocal | undefined;
  if (atual) loja.put({ ...atual, ...mudanca, atualizadoEm: new Date().toISOString(), enviado: false });
  await fim;
}

/** Excluir: fica marcado até o ERP saber (para sumir dos outros aparelhos também). */
export async function excluirOrcamento(chave: string): Promise<void> {
  await mudarOrcamento(chave, { excluido: true });
}

/**
 * Saiu do ERP neste navegador: apaga o que o PDV guardou para vender (clientes,
 * preços, estoque, contas, histórico). As filas ficam: pedido, recebimento e
 * orçamento ainda não enviados não podem se perder.
 */
export async function esquecerDados(): Promise<void> {
  const existe = (await indexedDB.databases?.().catch(() => []))?.some((d) => d.name === NOME);
  if (existe === false) return; // nunca abriu o PDV aqui: não cria o banco
  const tx = (await abrir()).transaction("meta", "readwrite");
  const fim = concluir(tx);
  tx.objectStore("meta").delete("dados");
  tx.objectStore("meta").delete("historico");
  await fim;
}

/**
 * Este aparelho › usar em outra empresa: apaga TUDO o que está guardado (dados,
 * filas já enviadas, caixas fechados, orçamentos). Recusa (devolve o motivo) se
 * ainda houver algo da empresa atual esperando envio (inclusive do caixa).
 */
export async function apagarAparelho(): Promise<string | null> {
  const [pedidos, recebimentos, turnos, clientes, orcamentos] = await Promise.all([
    listarPedidos(), listarRecebimentos(), listarTurnos(), listarClientesNovos(), orcamentosParaEnviar(),
  ]);
  // Caixa simples: o turno abre sozinho e fica aberto só para registrar os
  // recebimentos (não há "Fechar caixa" na tela). Basta tudo dele estar enviado.
  if (pedidos.some((p) => p.situacao !== "ENVIADO") || recebimentos.some((r) => r.situacao !== "ENVIADO")
    || turnos.some((t) => t.rev !== t.revEnviada) || clientes.length > 0 || orcamentos.length > 0) {
    return "Ainda há pedidos, recebimentos, clientes ou orçamentos deste aparelho esperando envio. Toque em Atualizar agora com internet e tente de novo.";
  }
  const lojas = ["meta", "pedidos", "turnos", "clientes", "recebimentos", "orcamentos"] as const;
  const tx = (await abrir()).transaction([...lojas], "readwrite");
  const fim = concluir(tx);
  for (const l of lojas) tx.objectStore(l).clear();
  await fim;
  return null;
}
