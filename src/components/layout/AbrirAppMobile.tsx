"use client";

import { Smartphone } from "lucide-react";
import { useIsMobile } from "@/lib/use-is-mobile";
import { abrirApp } from "@/lib/mobile";

/**
 * Na versão completa aberta numa tela de celular: botão flutuante de volta ao
 * app mobile (/m). Some em telas maiores. docs/mobile-web-prd.md.
 */
export default function AbrirAppMobile() {
  const mobile = useIsMobile();
  if (!mobile) return null;
  return (
    <button
      type="button"
      onClick={() => abrirApp()}
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-[60] flex h-11 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-lg active:opacity-90"
    >
      <Smartphone className="h-4 w-4" /> Voltar ao app
    </button>
  );
}
