"use client";

import { useCallback, useEffect, useState } from "react";

// Estado das notificações push NESTE aparelho (docs/mobile-web-prd.md).
export type EstadoPush =
  | "carregando"
  | "sem-suporte"     // navegador sem Web Push
  | "ios-instalar"    // iPhone/iPad: só funciona com o app na Tela de Início (iOS 16.4+)
  | "indisponivel"    // servidor sem chaves VAPID
  | "bloqueado"       // o usuário negou a permissão (só volta pelos ajustes do navegador)
  | "inativo"
  | "ativo";

function chaveParaBytes(base64: string): Uint8Array {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function ehIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function instalado() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Onde a inscrição vive. App do ERP: escopo /m e API com sessão. "Minhas OS" do
 * mecânico: escopo /minhas-os/ e API pública do link (token na URL).
 */
export type ConfigPush = { escopo: string; api: string; teste: string };
export const PUSH_ERP: ConfigPush = { escopo: "/m", api: "/api/push/inscricao", teste: "/api/push/teste" };

async function registro(escopo: string) {
  return navigator.serviceWorker.getRegistration(escopo).then((r) => r ?? navigator.serviceWorker.register("/sw.js", { scope: escopo }));
}

/** navigator.serviceWorker.ready só resolve para o SW que controla a página; aqui o escopo pode ser outro. */
async function waitActive(reg: ServiceWorkerRegistration) {
  if (reg.active) return;
  const sw = reg.installing ?? reg.waiting;
  if (!sw) return;
  await new Promise<void>((res) => {
    sw.addEventListener("statechange", () => { if (sw.state === "activated") res(); });
    setTimeout(res, 5000);
  });
}

async function salvar(api: string, sub: PushSubscription) {
  await fetch(api, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
}

/** Remove a inscrição deste aparelho (ex.: ao sair da conta). Best-effort. */
export async function desinscreverEsteAparelho(cfg: ConfigPush = PUSH_ERP) {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration(cfg.escopo);
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await fetch(cfg.api, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  } catch { /* ignora */ }
}

export function usePush(cfg: ConfigPush = PUSH_ERP) {
  const { escopo, api, teste } = cfg;
  const [estado, setEstado] = useState<EstadoPush>("carregando");
  const [chave, setChave] = useState<string | null>(null);
  const [erro, setErro] = useState("");

  const verificar = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("Notification" in window)) {
      setEstado(ehIOS() && !instalado() ? "ios-instalar" : "sem-suporte");
      return;
    }
    if (!("PushManager" in window)) { setEstado(ehIOS() && !instalado() ? "ios-instalar" : "sem-suporte"); return; }
    const j = await fetch(api).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!j?.publicKey) { setEstado("indisponivel"); return; }
    setChave(j.publicKey);
    if (Notification.permission === "denied") { setEstado("bloqueado"); return; }
    const reg = await registro(escopo).catch(() => null);
    const sub = await reg?.pushManager.getSubscription();
    if (sub && Notification.permission === "granted") {
      // Reafirma a inscrição para o usuário logado agora (o aparelho pode ter
      // trocado de conta) — upsert no servidor.
      await salvar(api, sub).catch(() => {});
      setEstado("ativo");
    } else {
      setEstado("inativo");
    }
  }, [api, escopo]);

  useEffect(() => { void verificar(); }, [verificar]);

  const ativar = useCallback(async () => {
    setErro("");
    if (!chave) return;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setEstado(perm === "denied" ? "bloqueado" : "inativo"); return; }
      const reg = await registro(escopo);
      await waitActive(reg);
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(chave) as BufferSource }));
      await salvar(api, sub);
      setEstado("ativo");
    } catch (e) {
      // Ex.: "Registration failed - push service error" (sem acesso ao serviço
      // de push do aparelho/navegador). Mensagem crua não ajuda o usuário.
      console.warn("[push] inscrição falhou:", e);
      setErro("Não foi possível ativar agora: o serviço de notificações do aparelho não respondeu. Confira a internet e tente de novo.");
    }
  }, [chave, api, escopo]);

  const desativar = useCallback(async () => {
    await desinscreverEsteAparelho({ escopo, api, teste });
    setEstado("inativo");
  }, [escopo, api, teste]);

  const testar = useCallback(async (): Promise<string> => {
    const r = await fetch(teste, { method: "POST" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) return j?.error || "Falha ao enviar o teste.";
    return j.enviados > 0 ? "Teste enviado — deve chegar em instantes." : "Nenhum aparelho inscrito recebeu o teste.";
  }, [teste]);

  return { estado, erro, ativar, desativar, testar };
}
