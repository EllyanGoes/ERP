// Envio da fila do balcão. Pode repetir à vontade: o servidor reconhece a chave
// do pedido e devolve o mesmo PV em vez de criar outro.
import { atualizarPedido, listarPedidos, listarTurnos, mudarTurno } from "./banco";

export type ResultadoEnvio = "ok" | "offline" | "login";

const TEMPO_LIMITE_MS = 20_000;

export async function chamar(url: string, init: RequestInit = {}): Promise<Response | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TEMPO_LIMITE_MS);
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
  const fila = (await listarPedidos())
    .filter((p) => p.situacao === "PENDENTE" || (incluirErros && p.situacao === "ERRO"))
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
    } else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
      // Recusa de verdade (cadastro, permissão): tentar sozinho não resolve.
      await atualizarPedido(p.chave, { situacao: "ERRO", erro: j?.error ?? "O ERP recusou este pedido." });
    } else {
      return "offline"; // servidor fora do ar ou resposta estranha (portal de Wi-Fi): tenta depois
    }
  }
  return "ok";
}
