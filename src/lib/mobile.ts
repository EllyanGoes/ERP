// App mobile (web/PWA) do ERP — docs/mobile-web-prd.md.
// Constantes compartilhadas entre o middleware (edge) e os componentes: sem
// imports de Node aqui.

/** Prefixo das rotas do app mobile (shell próprio em src/app/m). */
export const PREFIXO_MOBILE = "/m";

/**
 * Preferência de interface no celular. "desktop" = o usuário pediu a versão
 * completa: o middleware para de mandar a entrada para /m. Abrir /m de novo
 * apaga a preferência (o usuário escolheu o app).
 */
export const COOKIE_UI = "erp_ui";
export const UI_DESKTOP = "desktop";

/** Celular (não tablet): iPhone/Android "Mobile"/Windows Phone etc. */
export function isUserAgentMobile(ua: string | null | undefined): boolean {
  if (!ua) return false;
  if (/iPad|Tablet/i.test(ua)) return false;
  return /iPhone|iPod|Android.+Mobile|Windows Phone|IEMobile|Opera Mini|Mobi/i.test(ua);
}

/**
 * Entradas do desktop que têm equivalente no app: no celular (sem a
 * preferência "desktop") o middleware leva direto para a versão mobile.
 * Telas sem equivalente continuam abrindo a versão completa.
 */
export const ENTRADAS_MOBILE: Record<string, string> = {
  "/": "/m",
  "/inicio": "/m",
  "/aprovacoes": "/m/aprovacoes",
};

/** Volta para a versão completa a partir do app (grava a preferência). */
export function abrirVersaoCompleta(destino = "/inicio") {
  document.cookie = `${COOKIE_UI}=${UI_DESKTOP}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`;
  window.location.href = destino;
}

/** Volta para o app a partir da versão completa (apaga a preferência). */
export function abrirApp(destino = PREFIXO_MOBILE) {
  document.cookie = `${COOKIE_UI}=; path=/; max-age=0; samesite=lax`;
  window.location.href = destino;
}
