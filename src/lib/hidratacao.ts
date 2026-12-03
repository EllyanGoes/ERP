"use client";

// Hidratação x estado salvo no navegador (localStorage/sessionStorage).
//
// No carregamento COMPLETO da página o HTML vem do servidor, que não enxerga o
// storage: se o 1º render do cliente já usar o valor salvo (ex.: visão kanban,
// filtro), o HTML diverge e o React acusa erro de hidratação (#418/#425) e
// descarta a árvore. Regra: enquanto a app hidrata, o 1º render usa o padrão e o
// valor salvo entra num layout effect — antes da pintura, sem "piscar". Depois
// de hidratada (navegação entre telas/abas), o valor salvo é lido já no 1º
// render, como antes.
import { useEffect, useLayoutEffect } from "react";

let hidratou = false;

/** true depois que a 1ª árvore da app foi hidratada (montagens seguintes podem ler o storage direto). */
export function jaHidratou(): boolean {
  return hidratou;
}

export function marcarHidratado(): void {
  hidratou = true;
}

/** useLayoutEffect no cliente, useEffect no servidor (evita o aviso do SSR). */
export const useLayoutEffectIso = typeof window !== "undefined" ? useLayoutEffect : useEffect;
