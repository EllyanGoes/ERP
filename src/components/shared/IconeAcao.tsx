"use client";

// Botão só com ícone + etiqueta no hover (padrão das telas compactas).
// `href` vira link; `variante` pinta a borda/ícone (perigo, primário).
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export default function IconeAcao({
  label, onClick, href, disabled, variante, className, children, externo,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  externo?: boolean;
  disabled?: boolean;
  variante?: "perigo" | "primario";
  className?: string;
  children: ReactNode;
}) {
  const cls = cn(
    "h-8 w-8 inline-flex items-center justify-center rounded-lg border transition-colors disabled:opacity-40 disabled:pointer-events-none [&_svg]:w-4 [&_svg]:h-4",
    variante === "perigo" ? "border-danger/30 text-danger bg-card hover:bg-danger/10"
      : variante === "primario" ? "border-info bg-info text-white hover:bg-info/90"
      : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted",
    className,
  );
  return (
    <span className="relative group/acao inline-flex">
      {href
        ? externo
          ? <a href={href} target="_blank" rel="noreferrer" aria-label={label} className={cls}>{children}</a>
          : <Link href={href} aria-label={label} className={cls}>{children}</Link>
        : <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className={cls}>{children}</button>}
      <span className="pointer-events-none absolute top-full right-1/2 translate-x-1/2 mt-1.5 z-30 whitespace-nowrap rounded-md bg-foreground px-2 py-0.5 text-[11px] font-medium text-background opacity-0 group-hover/acao:opacity-100 transition-opacity">
        {label}
      </span>
    </span>
  );
}
