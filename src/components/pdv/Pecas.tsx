"use client";

// Peças pequenas das telas do PDV.
import { cn } from "@/lib/utils";

const COR = {
  verde: "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200",
  amarelo: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
  azul: "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100",
  vermelho: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200",
  cinza: "bg-slate-200 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200",
};
export type CorPilula = keyof typeof COR;

export const Pilula = ({ cor, children, className }: { cor: CorPilula; children: React.ReactNode; className?: string }) => (
  <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", COR[cor], className)}>{children}</span>
);

/** POST/GET em JSON com a mensagem do ERP pronta para mostrar. */
export async function pedir<T = unknown>(url: string, body?: unknown, metodo?: string): Promise<{ ok: true; data: T } | { ok: false; erro: string; codigo?: string; semRede?: boolean }> {
  try {
    const res = await fetch(url, body === undefined ? { cache: "no-store", method: metodo } : { method: metodo ?? "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, data: j.data as T } : { ok: false, erro: j.error ?? "O ERP não respondeu como esperado. Tente de novo.", codigo: j.codigo };
  } catch { return { ok: false, erro: "Sem internet. Tente de novo quando a conexão voltar.", semRede: true }; }
}
