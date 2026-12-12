"use client";
import { useEffect, useState } from "react";

// No iPhone, barras com position:fixed no rodapé sobem junto com o teclado e
// ficam por cima do conteúdo. Este hook diz quando o teclado está aberto, para
// a barra se esconder enquanto se digita. O teclado é visto pela área visível
// que encolhe (visualViewport no iPhone, innerHeight no Android) com um campo
// de texto em foco; só o foco não basta: campo com foco automático não abre o
// teclado no iPhone.
const SEM_TECLADO = new Set(["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image", "hidden"]);

function campoDeTexto(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return !el.readOnly && !SEM_TECLADO.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

export function useTecladoAberto(): boolean {
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    let alturaCheia = window.innerHeight;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ver = () => {
      clearTimeout(t);
      // espera o foco assentar ao trocar de campo, para a barra não piscar
      t = setTimeout(() => {
        const visivel = Math.min(window.innerHeight, vv?.height ?? window.innerHeight);
        if (!campoDeTexto(document.activeElement)) alturaCheia = Math.max(window.innerHeight, visivel);
        setAberto(campoDeTexto(document.activeElement) && alturaCheia - visivel > 150);
      }, 80);
    };
    const girou = () => { alturaCheia = window.innerHeight; ver(); };
    document.addEventListener("focusin", ver);
    document.addEventListener("focusout", ver);
    window.addEventListener("resize", ver);
    window.addEventListener("orientationchange", girou);
    vv?.addEventListener("resize", ver);
    return () => {
      clearTimeout(t);
      document.removeEventListener("focusin", ver);
      document.removeEventListener("focusout", ver);
      window.removeEventListener("resize", ver);
      window.removeEventListener("orientationchange", girou);
      vv?.removeEventListener("resize", ver);
    };
  }, []);
  return aberto;
}
