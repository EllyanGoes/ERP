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

async function registro() {
  // O shell do app registra o service worker (escopo /m); aqui só esperamos.
  return navigator.serviceWorker.getRegistration("/m").then((r) => r ?? navigator.serviceWorker.register("/sw.js", { scope: "/m" }));
}

async function salvar(sub: PushSubscription) {
  await fetch("/api/push/inscricao", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
}

/** Remove a inscrição deste aparelho (ex.: ao sair da conta). Best-effort. */
export async function desinscreverEsteAparelho() {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration("/m");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await fetch("/api/push/inscricao", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  } catch { /* ignora */ }
}

export function usePush() {
  const [estado, setEstado] = useState<EstadoPush>("carregando");
  const [chave, setChave] = useState<string | null>(null);
  const [erro, setErro] = useState("");

  const verificar = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("Notification" in window)) {
      setEstado(ehIOS() && !instalado() ? "ios-instalar" : "sem-suporte");
      return;
    }
    if (!("PushManager" in window)) { setEstado(ehIOS() && !instalado() ? "ios-instalar" : "sem-suporte"); return; }
    const j = await fetch("/api/push/inscricao").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!j?.publicKey) { setEstado("indisponivel"); return; }
    setChave(j.publicKey);
    if (Notification.permission === "denied") { setEstado("bloqueado"); return; }
    const reg = await registro().catch(() => null);
    const sub = await reg?.pushManager.getSubscription();
    if (sub && Notification.permission === "granted") {
      // Reafirma a inscrição para o usuário logado agora (o aparelho pode ter
      // trocado de conta) — upsert no servidor.
      await salvar(sub).catch(() => {});
      setEstado("ativo");
    } else {
      setEstado("inativo");
    }
  }, []);

  useEffect(() => { void verificar(); }, [verificar]);

  const ativar = useCallback(async () => {
    setErro("");
    if (!chave) return;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setEstado(perm === "denied" ? "bloqueado" : "inativo"); return; }
      const reg = await registro();
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveParaBytes(chave) as BufferSource }));
      await salvar(sub);
      setEstado("ativo");
    } catch (e) {
      // Ex.: "Registration failed - push service error" (sem acesso ao serviço
      // de push do aparelho/navegador). Mensagem crua não ajuda o usuário.
      console.warn("[push] inscrição falhou:", e);
      setErro("Não foi possível ativar agora: o serviço de notificações do aparelho não respondeu. Confira a internet e tente de novo.");
    }
  }, [chave]);

  const desativar = useCallback(async () => {
    await desinscreverEsteAparelho();
    setEstado("inativo");
  }, []);

  const testar = useCallback(async (): Promise<string> => {
    const r = await fetch("/api/push/teste", { method: "POST" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) return j?.error || "Falha ao enviar o teste.";
    return j.enviados > 0 ? "Teste enviado — deve chegar em instantes." : "Nenhum aparelho inscrito recebeu o teste.";
  }, []);

  return { estado, erro, ativar, desativar, testar };
}
