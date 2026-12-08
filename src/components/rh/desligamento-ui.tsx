"use client";

import { cn } from "@/lib/utils";
import { AREAS_TAREFA, STATUS_DESLIGAMENTO } from "@/lib/rh-desligamento-const";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Circle, MinusCircle, RotateCcw, Sparkles } from "lucide-react";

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


export type Tarefa = { id: string; ordem: number; titulo: string; area: string; prazo: string; obrigatorio: boolean; acao: string | null; concluidaEm: string | null; concluidaPor: string | null; automatica: boolean; dispensadaMotivo: string | null; observacao: string | null };

/** Tabela do checklist (admissão e desligamento): auto = conclui pela evidência; manual = concluir; qualquer uma = dispensar c/ motivo. */
export function ChecklistTarefas({ tarefas, editavel, onAcao, onDispensar }: {
  tarefas: Tarefa[]; editavel: boolean; onAcao: (tarefaId: string, acao: "concluir" | "reabrir") => void; onDispensar: (tarefaId: string) => void;
}) {
  const agora = Date.now();
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      {tarefas.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Sem tarefas.</p> : (
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr>
            <th className="w-8" /><th className="text-left px-3 py-2 font-semibold">Tarefa</th><th className="text-left px-3 py-2 font-semibold">Área</th>
            <th className="text-left px-3 py-2 font-semibold">Prazo</th><th className="text-left px-3 py-2 font-semibold">Feito</th><th className="w-40" />
          </tr></thead>
          <tbody>{tarefas.map((t) => {
            const atrasada = !t.concluidaEm && new Date(t.prazo).getTime() < agora - 86_400_000;
            return (
              <tr key={t.id} className="border-t border-border/60">
                <td className="pl-4 py-2">{t.concluidaEm ? (t.dispensadaMotivo && !t.automatica ? <MinusCircle className="w-4 h-4 text-muted-foreground" /> : <CheckCircle2 className="w-4 h-4 text-success" />) : <Circle className="w-4 h-4 text-muted-foreground/50" />}</td>
                <td className="px-3 py-2">
                  <span className={cn(t.concluidaEm && "text-muted-foreground")}>{t.titulo}</span>
                  {!t.obrigatorio && <span className="ml-1.5 text-[10px] text-muted-foreground">(opcional)</span>}
                  {t.acao && <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-info" title="Conclui sozinha pela evidência"><Sparkles className="w-3 h-3" />auto</span>}
                  {t.dispensadaMotivo && <span className="block text-[11px] text-muted-foreground">{t.automatica ? "" : "Dispensada: "}{t.dispensadaMotivo}</span>}
                </td>
                <td className="px-3 py-2 text-muted-foreground text-xs">{AREAS_TAREFA[t.area] ?? t.area}</td>
                <td className={cn("px-3 py-2 text-xs whitespace-nowrap", atrasada ? "text-danger font-medium" : "text-muted-foreground")}>{fmt(t.prazo)}{atrasada && " · atrasada"}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{t.concluidaEm ? <>{fmt(t.concluidaEm)}<span className="block text-[11px]">{t.concluidaPor}</span></> : "—"}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{editavel && (t.concluidaEm
                  ? (!t.automatica && <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => onAcao(t.id, "reabrir")}><RotateCcw className="w-3.5 h-3.5" /> Reabrir</Button>)
                  : <>
                    {!t.acao && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onAcao(t.id, "concluir")}>Concluir</Button>}
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={() => onDispensar(t.id)}>Dispensar</Button>
                  </>)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
    </div>
  );
}
