import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

// Peças das telas de consulta do app (produto, cliente, pedido, estoque).
// Sem "use client": servem a server components.

const TONS = {
  neutro: "bg-muted text-muted-foreground",
  info: "bg-info/10 text-info",
  ok: "bg-success/10 text-success",
  alerta: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  perigo: "bg-danger/10 text-danger",
} as const;

export function Pill({ tom = "neutro", children }: { tom?: keyof typeof TONS; children: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", TONS[tom])}>{children}</span>;
}

export function Secao({ titulo, acao, children, className }: { titulo: string; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h2>
        {acao}
      </div>
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">{children}</div>
    </section>
  );
}

/** Linha rótulo → valor dentro de uma Secao. */
export function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-3 last:border-b-0">
      <span className="text-sm text-muted-foreground">{rotulo}</span>
      <span className="text-right text-sm font-medium">{children}</span>
    </div>
  );
}

/** Linha tocável (abre outra tela). */
export function LinhaLink({ href, children, direita }: { href: string; children: ReactNode; direita?: ReactNode }) {
  return (
    <Link href={href} className="flex min-h-[56px] items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0 active:bg-muted">
      <div className="min-w-0 flex-1">{children}</div>
      {direita}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

export function Vazio({ children }: { children: ReactNode }) {
  return <p className="px-4 py-5 text-center text-sm text-muted-foreground">{children}</p>;
}

export function SemAcesso({ texto }: { texto: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted"><Lock className="h-5 w-5 text-muted-foreground" /></span>
      <p className="text-sm text-muted-foreground">{texto}</p>
    </div>
  );
}

/** Número grande com rótulo (topo das telas). */
export function Destaque({ rotulo, valor, sub, tom }: { rotulo: string; valor: ReactNode; sub?: ReactNode; tom?: "perigo" | "ok" }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-3 shadow-sm">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tom === "perigo" && "text-danger", tom === "ok" && "text-success")}>{valor}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
