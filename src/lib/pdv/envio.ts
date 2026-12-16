// Envio da fila do balcão. Pode repetir à vontade: o servidor reconhece a chave
// do pedido e devolve o mesmo PV em vez de criar outro.
import { atualizarPedido, atualizarRecebimento, ehClienteNovo, listarClientesNovos, listarPedidos, listarRecebimentos, listarTurnos, lerDados, mudarTurno, resolverClienteNovo } from "./banco";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import type { PdvOrigemRede } from "./tipos";

export type ResultadoEnvio = "ok" | "offline" | "login";

const TEMPO_LIMITE_MS = 20_000;

export async function chamar(url: string, init: RequestInit = {}, limiteMs = TEMPO_LIMITE_MS): Promise<Response | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), limiteMs);
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: ctl.signal });
  } catch {
    return null; // sem rede ou sem resposta a tempo
  } finally {
    clearTimeout(t);
  }
}

let emCurso: Promise<ResultadoEnvio> | null = null;

/** Envia os pendentes, do mais antigo ao mais novo. `incluirErros` = "tentar de novo". */
export function enviarPendentes(incluirErros = false): Promise<ResultadoEnvio> {
  return (emCurso ??= enviar(incluirErros).finally(() => { emCurso = null; }));
}

/**
 * Copia ao ERP os caixas com mudança (o documento inteiro; o servidor grava só o
 * que falta). Uma recusa não some com nada: fica pendente e tenta de novo.
 */
export async function enviarTurnos(): Promise<ResultadoEnvio> {
  for (const t of (await listarTurnos()).reverse()) {
    if (t.rev === t.revEnviada) continue;
    const { rev, chave, empresaId, aparelho, contaId, operador, abertoEm, inicial, movimentos, fechamento } = t;
    const envio = { chave, empresaId, aparelho, contaId, operador, abertoEm, inicial, movimentos, fechamento };
    const res = await chamar("/api/pdv/turnos", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(envio),
    });
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.ok) await mudarTurno(t.chave, (x) => ({ ...x, revEnviada: rev, erro: undefined }));
    else if (res.status >= 400 && res.status < 500) await mudarTurno(t.chave, (x) => ({ ...x, erro: j?.error ?? "O ERP recusou este caixa." }));
    else return "offline";
  }
  return "ok";
}

async function enviar(incluirErros: boolean): Promise<ResultadoEnvio> {
  const turnos = await enviarTurnos();
  if (turnos !== "ok") return turnos;
  const clientes = await enviarClientes(); // antes das vendas, que precisam do id deles
  if (clientes !== "ok") return clientes;
  const fila = (await listarPedidos())
    .filter((p) => (p.situacao === "PENDENTE" || (incluirErros && p.situacao === "ERRO")) && !ehClienteNovo(p.envio.clienteId))
    .reverse();
  for (const p of fila) {
    const res = await chamar("/api/pdv/pedidos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p.envio),
    });
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.numero) {
      await atualizarPedido(p.chave, {
        situacao: "ENVIADO", numeroErp: j.data.numero, idErp: j.data.id, aviso: j.data.aviso ?? undefined, conferir: j.data.conferir ?? undefined, minutas: j.data.minutas?.length ? j.data.minutas : undefined,
        erro: undefined, enviadoEm: new Date().toISOString(),
      });
    } else if (res.status === 403) {
      // Quem entrou agora não pode vender. A venda espera quem possa enviar.
      await atualizarPedido(p.chave, { erro: j?.error ?? "Sem permissão para enviar." });
    } else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
      // Recusa de verdade (cadastro, permissão): tentar sozinho não resolve.
      await atualizarPedido(p.chave, { situacao: "ERRO", erro: j?.error ?? "O ERP recusou este pedido." });
    } else {
      return "offline"; // servidor fora do ar ou resposta estranha (portal de Wi-Fi): tenta depois
    }
  }
  return enviarRecebimentos();
}

async function enviarClientes(): Promise<ResultadoEnvio> {
  const terminalId = (await lerDados())?.terminal.id;
  for (const c of await listarClientesNovos()) {
    const res = await chamar("/api/pdv/clientes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...c.dados, terminalId }) });
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.id) await resolverClienteNovo(c, j.data);
    else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) await resolverClienteNovo(c, { recusa: j?.error ?? "sem motivo informado" });
    else return "offline";
  }
  return "ok";
}

const postar = (url: string, corpo: unknown) => chamar(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
const recusou = (s: number) => s >= 400 && s < 500 && s !== 401 && s !== 408 && s !== 429;

/**
 * Pedido feito em outro aparelho e recebido aqui: vai para o ERP por este, sem
 * esperar o outro ligar. Quem chegar depois recebe o mesmo PV (mesma chave).
 */
async function enviarDaRede(o: PdvOrigemRede, terminalId: string): Promise<{ id: string } | { erro: string } | "offline" | "login"> {
  let envio = o.envio;
  for (let tentativa = 0; ; tentativa++) {
    const res = await postar("/api/pdv/pedidos", { ...envio, emitidoPor: o.emitidoPor?.id });
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.id) return { id: j.data.id };
    if (!recusou(res.status)) return "offline";
    const novo = tentativa === 0 && ehClienteNovo(envio.clienteId) ? o.clienteNovo : null;
    if (!novo) return { erro: j?.error ?? "O ERP ainda não aceitou este pedido." };
    // O aparelho do vendedor ainda não mandou o cliente novo: manda por ele.
    const rc = await postar("/api/pdv/clientes", { ...novo, terminalId });
    if (!rc) return "offline";
    const c = await rc.json().catch(() => null);
    if (rc.ok && c?.data?.id) envio = { ...envio, clienteId: c.data.id };
    else if (rc.status === 403) return { erro: "O cliente é novo e você não pode cadastrar. Vai quando o aparelho que fez o pedido enviar, ou com outra pessoa no caixa." };
    else if (recusou(rc.status)) envio = { ...envio, clienteId: CONSUMIDOR_FINAL_ID, observacoes: [envio.observacoes, `Cliente: ${novo.nome}, ${novo.cpfCnpj}. Cadastro não aceito: ${c?.error ?? ""}`].filter(Boolean).join("\n").slice(0, 500) };
    else return "offline";
  }
}

/** Dinheiro já recebido: recusa fica pendente e tenta de novo, nunca é descartada. */
async function enviarRecebimentos(): Promise<ResultadoEnvio> {
  for (const r of await listarRecebimentos()) {
    if (r.situacao !== "PENDENTE") continue;
    let id = r.pedidoId;
    if (r.origem) {
      const p = await enviarDaRede(r.origem, r.terminalId);
      if (typeof p === "string") return p;
      if ("erro" in p) { await atualizarRecebimento(r.pedidoId, { erro: p.erro }); continue; }
      id = p.id;
    }
    const res = await chamar(`/api/pdv/pedidos/${id}/receber`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chave: r.chave, terminalId: r.terminalId, credito: r.credito, recebimento: r.recebimento }),
    });
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.ok) await atualizarRecebimento(r.pedidoId, { situacao: "ENVIADO", idErp: id, conferir: j.data.conferir ?? undefined, erro: undefined, enviadoEm: new Date().toISOString() });
    else if (res.status >= 400 && res.status < 500) await atualizarRecebimento(r.pedidoId, { erro: j?.error ?? "O ERP ainda não aceitou este recebimento." });
    else return "offline";
  }
  return "ok";
}
