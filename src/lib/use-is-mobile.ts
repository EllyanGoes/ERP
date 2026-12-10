"use client";

import { useEffect, useState } from "react";

const QUERY = "(max-width: 767px)";

/**
 * true em telas de celular (< md do Tailwind). Para componentes de conteúdo
 * compartilhados alternarem tabela ↔ cards. No 1º render (SSR) devolve false.
 */
export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const atualizar = () => setMobile(mq.matches);
    atualizar();
    mq.addEventListener("change", atualizar);
    return () => mq.removeEventListener("change", atualizar);
  }, []);
  return mobile;
}
