"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { UserMinus, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TIPOS_DESLIGAMENTO } from "@/lib/rh-desligamento-const";

type Item = {
  id: string; numero: string; tipo: string; dataComunicacao: string; dataDesligamento: string; motivoResumo: string | null; criadoPor: string | null; createdAt: string;
  colaborador: { nome: string; cargo: string | null; setor: { nome: string } | null; cargoCadastro: { nome: string } | null };
};
const fmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });

/** Desligamentos (iniciativa da empresa) aguardando o aprovador logado — some quando não há. */
export default function DesligamentosPendentes() {
  const [itens, setItens] = useState<Item[]>([]);
  const [obs, setObs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [erro, setErro] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/rh/desligamentos?aguardandoMinha=1");
    if (r.ok) setItens((await r.json()).data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decidir(id: string, acao: "aprovar" | "reprovar") {
    if (acao === "reprovar" && !obs[id]?.trim()) { setErro("Informe o motivo da reprovação."); return; }
    setBusy(id + acao); setErro("");
    const r = await fetch(`/api/rh/desligamentos/${id}/acoes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao, observacao: obs[id] ?? "" }) });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setErro(j.error || "Erro ao decidir"); return; }
    await load();
    window.dispatchEvent(new Event("aprovacoes:changed"));
  }

  if (itens.length === 0) return null;
  return (
    <div id="desligamentos" className="mb-6 rounded-xl border border-warning/30 bg-warning/5 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground mb-3"><UserMinus className="w-4 h-4 text-warning" /> Desligamentos aguardando aprovação <span className="rounded-full bg-warning text-white text-[10px] px-1.5 py-0.5">{itens.length}</span></p>
      {erro && <p className="text-sm text-danger mb-2">{erro}</p>}
      <div className="space-y-2">
        {itens.map((d) => (
          <div key={d.id} className="rounded-lg border border-border bg-card px-3 py-2.5 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[14rem]">
              <Link href={`/rh/desligamentos/${d.id}`} className="font-medium text-foreground hover:underline">{d.numero} — {d.colaborador.nome}</Link>
              <p className="text-xs text-muted-foreground">
                {TIPOS_DESLIGAMENTO[d.tipo]?.label ?? d.tipo} · {d.colaborador.cargoCadastro?.nome ?? d.colaborador.cargo ?? "—"} · {d.colaborador.setor?.nome ?? "sem setor"} · desligamento em {fmt(d.dataDesligamento)}
              </p>
              <p className="text-[11px] text-muted-foreground">Pedido por {d.criadoPor ?? "—"}{d.motivoResumo ? ` · ${d.motivoResumo}` : ""}</p>
            </div>
            <Input value={obs[d.id] ?? ""} onChange={(e) => setObs((o) => ({ ...o, [d.id]: e.target.value }))} placeholder="Observação (obrigatória p/ reprovar)" className="w-60 h-8 text-sm" />
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decidir(d.id, "reprovar")} className="gap-1">
              {busy === d.id + "reprovar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />} Reprovar
            </Button>
            <Button size="sm" disabled={!!busy} onClick={() => decidir(d.id, "aprovar")} className="gap-1">
              {busy === d.id + "aprovar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Aprovar
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
