"use client";
// Abas da OS no link — barra fixa no topo ao rolar e troca deslizando o dedo para
// o lado (como no app de manutenção do celular). Só a aba ativa é montada; o
// deslize vale só para gesto claramente horizontal e não dispara dentro de campos.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type AbaOS = { id: string; label: string; badge?: string | number | null; alerta?: boolean; conteudo: React.ReactNode };

export default function AbasOS({ abas, chave }: { abas: AbaOS[]; chave: string }) {
  const storage = `os-link-aba:${chave}`;
  const [atual, setAtual] = useState(abas[0]?.id ?? "");
  const [dir, setDir] = useState<1 | -1>(1);
  const toque = useRef<{ x: number; y: number; t: number } | null>(null);
  const barra = useRef<HTMLDivElement>(null);

  // Volta na mesma aba depois do refresh (salvar recarrega a página no servidor).
  useEffect(() => {
    const aba = new URLSearchParams(window.location.search).get("aba") ?? sessionStorage.getItem(storage);
    if (aba && abas.some((a) => a.id === aba)) setAtual(aba);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = Math.max(0, abas.findIndex((a) => a.id === atual));
  function ir(novo: number) {
    if (novo < 0 || novo >= abas.length || novo === idx) return;
    setDir(novo > idx ? 1 : -1);
    setAtual(abas[novo].id);
    try { sessionStorage.setItem(storage, abas[novo].id); } catch { /* sem storage */ }
    // Aba nova começa do topo da barra (se a pessoa já tinha rolado para baixo).
    const el = barra.current;
    if (el && el.getBoundingClientRect().top < 0) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 4 });
    document.getElementById(`aba-${abas[novo].id}`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }

  return (
    <div className="!mt-4">
      <div ref={barra} className="sticky top-0 z-30 -mx-4 bg-background/95 backdrop-blur border-b border-border">
        <div className="flex overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
          {abas.map((a, i) => (
            <button key={a.id} id={`aba-${a.id}`} type="button" role="tab" aria-selected={i === idx} onClick={() => ir(i)}
              className={cn("relative shrink-0 px-3 h-12 text-[15px] inline-flex items-center gap-1.5 border-b-2 -mb-px transition-colors",
                i === idx ? "border-info text-info font-semibold" : "border-transparent text-muted-foreground")}>
              {a.label}
              {a.badge != null && a.badge !== "" && a.badge !== 0 && (
                <span className={cn("rounded-full px-1.5 min-w-5 h-5 text-[11px] leading-5 text-center tabular-nums",
                  a.alerta ? "bg-warning/20 text-warning" : i === idx ? "bg-info/15 text-info" : "bg-muted text-foreground")}>{a.badge}</span>
              )}
            </button>
          ))}
        </div>
      </div>
      <div
        className="pt-4 min-h-[50vh]"
        onTouchStart={(e) => {
          const alvo = e.target as HTMLElement;
          if (alvo.closest("input, textarea, select, [data-sem-deslize], [role=listbox], [role=dialog]")) { toque.current = null; return; }
          toque.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
        }}
        onTouchEnd={(e) => {
          const t = toque.current; toque.current = null;
          if (!t) return;
          const dx = e.changedTouches[0].clientX - t.x;
          const dy = e.changedTouches[0].clientY - t.y;
          if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - t.t > 800) return;
          ir(idx + (dx < 0 ? 1 : -1));
        }}
      >
        <div key={atual} role="tabpanel" className={cn("space-y-6 animate-in fade-in duration-200", dir > 0 ? "slide-in-from-right-6" : "slide-in-from-left-6")}>
          {abas[idx]?.conteudo}
        </div>
        {abas.length > 1 && (
          <div className="flex justify-center gap-1.5 pt-6" aria-hidden>
            {abas.map((a, i) => <span key={a.id} className={cn("h-1.5 rounded-full transition-all", i === idx ? "w-5 bg-info" : "w-1.5 bg-muted-foreground/30")} />)}
          </div>
        )}
      </div>
    </div>
  );
}
