"use client";

import { cn } from "@/lib/utils";
import { STATUS_DESLIGAMENTO } from "@/lib/rh-desligamento-const";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const STATUS_COR: Record<string, string> = {
  SOLICITADO: "bg-warning/10 text-warning", EM_ANDAMENTO: "bg-info/10 text-info", CONCLUIDO: "bg-success/10 text-success",
  REPROVADO: "bg-muted text-muted-foreground", CANCELADO: "bg-muted text-muted-foreground",
};

export function StatusDesligamento({ s }: { s: string }) {
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", STATUS_COR[s] ?? "bg-muted")}>{STATUS_DESLIGAMENTO[s] ?? s}</span>;
}

/** Prazo da rescisão: verde pago, vermelho vencido, âmbar ≤ 3 dias. */
export function PrazoRescisao({ prazo, pagoEm }: { prazo: string | null; pagoEm: string | null }) {
  if (!prazo) return <span className="text-xs text-muted-foreground/60">—</span>;
  if (pagoEm) return <span className={cn("text-xs", pagoEm.slice(0, 10) <= prazo.slice(0, 10) ? "text-success" : "text-danger")}>pago {fmt(pagoEm)}</span>;
  const dias = Math.ceil((new Date(prazo).getTime() - Date.now()) / 86_400_000);
  return <span className={cn("text-xs whitespace-nowrap", dias < 0 ? "text-danger font-medium" : dias <= 3 ? "text-warning font-medium" : "text-muted-foreground")}>
    {fmt(prazo)}{dias < 0 ? ` · vencido há ${-dias}d` : dias <= 3 ? ` · ${dias}d` : ""}
  </span>;
}

