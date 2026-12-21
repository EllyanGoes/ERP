"use client";

import { useEffect } from "react";
import { ehVersaoAntiga, recarregarVersaoNova } from "@/lib/versao-nova";

/** Pega o arquivo da versão antiga que falhou fora da tela (ex.: num clique) e recarrega. */
export default function RecarregaVersaoNova() {
  useEffect(() => {
    const erro = (e: ErrorEvent) => { if (ehVersaoAntiga(e.error ?? e.message)) recarregarVersaoNova(); };
    const promessa = (e: PromiseRejectionEvent) => { if (ehVersaoAntiga(e.reason)) recarregarVersaoNova(); };
    window.addEventListener("error", erro); window.addEventListener("unhandledrejection", promessa);
    return () => { window.removeEventListener("error", erro); window.removeEventListener("unhandledrejection", promessa); };
  }, []);
  return null;
}
