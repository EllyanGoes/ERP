"use client";

// Código/nome de produto clicável usado nas telas de estoque e relatórios. O
// antigo resumo em diálogo saiu (03/12/2026): a ficha completa abre no popup
// de registro global (lib/registro-popup), com "Abrir em aba".
import type { ReactNode, MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

/** Código/nome do produto clicável: abre a ficha no popup de registro (global); ⌘/Ctrl+clique abre em aba. */
export function ProdutoLink({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const router = useRouter();
  function clique(e: MouseEvent) {
    e.stopPropagation();
    router.push(`/suprimentos/produtos/${id}`);
  }
  return <button type="button" onClick={clique} className={cn("text-left hover:underline", className)}>{children}</button>;
}
