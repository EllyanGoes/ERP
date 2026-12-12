"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import EmpresaSelector from "@/components/layout/EmpresaSelector";

/**
 * Topo das telas do app: voltar (telas de detalhe), título e o seletor de
 * empresa (multiempresa / modo grupo, o mesmo do desktop). Fica grudado no
 * topo, abaixo da área segura do iPhone.
 */
export default function MobileHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: string;
  subtitle?: string;
  /** Rota de volta (ou true = histórico do navegador). */
  back?: string | true;
  actions?: ReactNode;
}) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <div className="flex h-14 items-center gap-1 px-2">
        {back ? (
          <button
            type="button"
            onClick={() => (back === true ? router.back() : router.push(back))}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted"
            aria-label="Voltar"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : (
          <span className="w-2" />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold leading-tight">{title}</h1>
          {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {actions}
        <EmpresaSelector />
      </div>
    </header>
  );
}
