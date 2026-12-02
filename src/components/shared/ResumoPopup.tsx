"use client";

import type { ReactNode } from "react";
import { ExternalLink, Loader2, X } from "lucide-react";
import ModalPortal from "@/components/shared/ModalPortal";
import EscClose from "@/components/shared/EscClose";
import { cn } from "@/lib/utils";

/**
 * Casca de popup de RESUMO de um registro (contrato, produto…) aberto a partir
 * de uma lista: cabeçalho com título + "Abrir em aba" + X, corpo rolável.
 * Artesanal (ModalPortal + EscClose, sem transform) — overlays internos
 * (ex.: o visualizador do GED) continuam cobrindo a tela inteira.
 */
export default function ResumoPopup({
  titulo, subtitulo, badge, onClose, onAbrirEmAba, carregando, erro, children, largura = "max-w-3xl",
}: {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  badge?: ReactNode;
  onClose: () => void;
  onAbrirEmAba?: () => void;
  carregando?: boolean;
  erro?: string | null;
  children?: ReactNode;
  largura?: string;
}) {
  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/40 p-3 sm:p-6"
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <EscClose onClose={onClose} />
        <div role="dialog" className={cn("w-full max-h-[90vh] flex flex-col rounded-xl bg-background shadow-2xl ring-1 ring-foreground/10", largura)}>
          <div className="flex items-start gap-3 px-5 py-4 border-b border-border">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-base text-foreground truncate">{titulo}</h2>
                {badge}
              </div>
              {subtitulo && <div className="text-sm text-muted-foreground mt-0.5">{subtitulo}</div>}
            </div>
            {onAbrirEmAba && (
              <button
                type="button"
                onClick={onAbrirEmAba}
                className="shrink-0 flex items-center gap-1.5 h-8 px-3 border border-border rounded-lg text-sm text-foreground hover:bg-muted"
              >
                <ExternalLink className="w-4 h-4" /> <span className="hidden sm:inline">Abrir em aba</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Fechar (Esc)"
              className="shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {carregando ? (
              <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
            ) : erro ? (
              <p className="text-sm text-danger py-6 text-center">{erro}</p>
            ) : children}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

/** Par rótulo/valor do resumo. */
export function CampoResumo({ rotulo, children, className }: { rotulo: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{rotulo}</div>
      <div className="text-sm text-foreground break-words">{children}</div>
    </div>
  );
}
