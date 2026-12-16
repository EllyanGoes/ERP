// Classes comuns das telas do balcão.
import { cn } from "@/lib/utils";

export const CAMPO = "w-full rounded-lg border border-slate-400 dark:border-border bg-card px-3 text-foreground focus:outline-none focus:ring-2 focus:ring-ring";
export const BOTAO = "inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50";
export const PRIMARIO = cn(BOTAO, "bg-blue-700 text-white hover:bg-blue-800");
export const SECUNDARIO = cn(BOTAO, "border border-border bg-card text-foreground hover:bg-muted");
