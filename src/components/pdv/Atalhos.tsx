"use client";

import { useEffect, useRef, useState } from "react";
import { Keyboard } from "lucide-react";
import EscClose from "@/components/shared/EscClose";
import { cn } from "@/lib/utils";

/** Botão "Atalhos": abre a lista das teclas da tela, sem ocupar espaço fixo. */
export default function Atalhos({ grupos, className }: { grupos: [string, string][][]; className?: string }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!raiz.current?.contains(e.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);
  return (
    <div ref={raiz} className={cn("relative inline-block", className)}>
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}
        className={cn("inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground", aberto && "bg-muted text-foreground")}>
        <Keyboard aria-hidden className="h-3.5 w-3.5" />Atalhos
      </button>
      {aberto && (
        <>
          <EscClose onClose={() => setAberto(false)} />
          <div role="dialog" aria-label="Atalhos do teclado" className="absolute bottom-full left-0 z-50 mb-2 w-max max-w-[90vw] rounded-xl border border-border bg-card p-3 shadow-xl">
            <div className="grid gap-x-6 gap-y-1 sm:grid-cols-3">
              {grupos.map((g, i) => (
                <ul key={i} className="space-y-1 text-xs">
                  {g.map(([k, r]) => <li key={k} className="flex gap-2"><kbd className="min-w-14 font-mono font-semibold text-foreground">{k}</kbd><span className="text-muted-foreground">{r}</span></li>)}
                </ul>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
