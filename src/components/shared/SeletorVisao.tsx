"use client";

// Padrão de troca de visão do sistema (Lista | Quadro | Grade | Calendário…):
// um botão compacto só com o ÍCONE da visão atual + seta, que abre o menu
// "Visualizações" com as opções por nome (a ativa destacada com ✓). Nasceu no
// módulo Projetos (estilo Trello). Não use para abas de conteúdo nem filtros.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, X, type LucideIcon } from "lucide-react";
import EscClose from "@/components/shared/EscClose";
import { cn } from "@/lib/utils";

export interface OpcaoVisao<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
}

export default function SeletorVisao<K extends string>({
  opcoes,
  valor,
  onChange,
  align = "start",
  className,
  titulo = "Visualizações",
}: {
  opcoes: readonly OpcaoVisao<K>[];
  valor: K;
  onChange: (k: K) => void;
  /** Alinhamento do menu em relação ao botão. */
  align?: "start" | "end";
  /** Classes extras do botão (ex.: "h-8" para barras mais baixas). Padrão h-9. */
  className?: string;
  titulo?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [foco, setFoco] = useState(0);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itensRef = useRef<Array<HTMLButtonElement | null>>([]);
  // Menu em portal com position:fixed (mesmo padrão do SelectMenu): escapa do
  // overflow de dialogs/tabelas e fica acima de pop-ups.
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  useEffect(() => { setMounted(true); }, []);

  const atual = opcoes.find((o) => o.key === valor) ?? opcoes[0];

  const calcular = useCallback(() => {
    const b = btnRef.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const M = 8;
    const largura = menuRef.current?.offsetWidth ?? 240;
    const altura = menuRef.current?.offsetHeight ?? 0;
    const abaixo = window.innerHeight - r.bottom - M, acima = r.top - M;
    const cima = altura > abaixo && acima > abaixo;
    const base = align === "end" ? r.right - largura : r.left;
    const left = Math.max(M, Math.min(base, window.innerWidth - largura - M));
    setPos(cima ? { bottom: window.innerHeight - r.top + 6, left } : { top: r.bottom + 6, left });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    calcular();
    const raf = requestAnimationFrame(calcular);
    window.addEventListener("scroll", calcular, true);
    window.addEventListener("resize", calcular);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", calcular, true); window.removeEventListener("resize", calcular); };
  }, [open, calcular]);

  useEffect(() => {
    if (!open) return;
    function handle(e: MouseEvent) {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  // Ao abrir, foca o item ativo (navegação por setas).
  useEffect(() => {
    if (!open || !pos) return;
    itensRef.current[foco]?.focus();
  }, [open, pos, foco]);

  function abrir() {
    const i = Math.max(0, opcoes.findIndex((o) => o.key === valor));
    setFoco(i);
    setOpen(true);
  }

  function fechar(devolverFoco = true) {
    setOpen(false);
    if (devolverFoco) btnRef.current?.focus();
  }

  function escolher(k: K) {
    if (k !== valor) onChange(k);
    fechar();
  }

  function onKeyMenu(e: React.KeyboardEvent) {
    const n = opcoes.length;
    // ESC com o foco no menu: fecha só o menu (não deixa o dialog/cartão por
    // baixo fechar junto). Fora do foco, o EscClose cobre.
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setFoco((f) => (f + 1) % n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setFoco((f) => (f - 1 + n) % n); }
    else if (e.key === "Home") { e.preventDefault(); setFoco(0); }
    else if (e.key === "End") { e.preventDefault(); setFoco(n - 1); }
    else if (e.key === "Tab") { fechar(false); }
  }

  if (!atual) return null;
  const Icone = atual.icon;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => (open ? fechar(false) : abrir())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); abrir(); }
        }}
        title={`Visualização: ${atual.label}`}
        aria-label={`Visualização: ${atual.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "h-9 shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-foreground transition-colors",
          open ? "bg-muted" : "bg-card hover:bg-muted",
          className,
        )}
      >
        <Icone className="w-4 h-4" />
        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
      </button>
      {mounted && open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={titulo}
          onKeyDown={onKeyMenu}
          style={{ position: "fixed", zIndex: 9999, top: pos?.top, bottom: pos?.bottom, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
          className="w-60 bg-card border border-border rounded-xl shadow-xl p-1.5"
        >
          <EscClose onClose={() => fechar()} />
          <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
            <span className="w-4" />
            <span className="text-xs font-semibold text-muted-foreground">{titulo}</span>
            <button type="button" tabIndex={-1} aria-label="Fechar" onClick={() => fechar()} className="text-muted-foreground hover:text-foreground">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {opcoes.map((o, i) => {
            const ativo = o.key === valor;
            const I = o.icon;
            return (
              <button
                key={o.key}
                ref={(el) => { itensRef.current[i] = el; }}
                type="button"
                role="menuitemradio"
                aria-checked={ativo}
                tabIndex={i === foco ? 0 : -1}
                onClick={() => escolher(o.key)}
                className={cn(
                  "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-info/40",
                  ativo ? "bg-info/10 text-info font-medium" : "text-foreground hover:bg-muted focus:bg-muted",
                )}
              >
                <I className="w-4 h-4" />
                <span className="flex-1">{o.label}</span>
                {ativo && <Check className="w-3.5 h-3.5" />}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}
