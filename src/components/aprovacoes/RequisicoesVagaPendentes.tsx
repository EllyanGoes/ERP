"use client";

import { useCallback, useEffect, useState } from "react";
import { Briefcase, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MOTIVOS_VAGA } from "@/lib/rh-recrutamento-const";

type Item = {
  id: string; numero: string; quantidade: number; motivo: string; salarioProposto: string | null; justificativa: string | null; dataDesejada: string | null; criadoPor: string | null; setorNome: string | null;
  cargo: { nome: string; salarioMin: string | null; salarioMax: string | null };
};
const brl = (v: string | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

/** Requisições de vaga aguardando o aprovador logado — some quando não há. */
export default function RequisicoesVagaPendentes() {
  const [itens, setItens] = useState<Item[]>([]);
  const [obs, setObs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [erro, setErro] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/rh/requisicoes?aguardandoMinha=1");
    if (r.ok) setItens((await r.json()).data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function decidir(id: string, acao: "aprovar" | "reprovar") {
    if (acao === "reprovar" && !obs[id]?.trim()) { setErro("Informe o motivo da reprovação."); return; }
    setBusy(id + acao); setErro("");
    const r = await fetch(`/api/rh/requisicoes/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao, observacao: obs[id] ?? "" }) });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) { setErro(j.error || "Erro ao decidir"); return; }
    await load();
    window.dispatchEvent(new Event("aprovacoes:changed"));
  }

  if (itens.length === 0) return null;
  return (
    <div id="requisicoes" className="mb-6 rounded-xl border border-info/30 bg-info/5 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground mb-3"><Briefcase className="w-4 h-4 text-info" /> Requisições de vaga aguardando aprovação <span className="rounded-full bg-info text-white text-[10px] px-1.5 py-0.5">{itens.length}</span></p>
      {erro && <p className="text-sm text-danger mb-2">{erro}</p>}
      <div className="space-y-2">
        {itens.map((r) => {
          const v = Number(r.salarioProposto);
          const fora = !!v && ((r.cargo.salarioMin != null && v < Number(r.cargo.salarioMin)) || (r.cargo.salarioMax != null && v > Number(r.cargo.salarioMax)));
          return (
            <div key={r.id} className="rounded-lg border border-border bg-card px-3 py-2.5 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[14rem]">
                <p className="font-medium text-foreground">{r.numero} — {r.quantidade}× {r.cargo.nome}</p>
                <p className="text-xs text-muted-foreground">{MOTIVOS_VAGA[r.motivo] ?? r.motivo} · {r.setorNome ?? "sem setor"} · salário <span className={fora ? "text-warning font-semibold" : ""}>{brl(r.salarioProposto)}</span>
                  {fora && <> (faixa {brl(r.cargo.salarioMin)} a {brl(r.cargo.salarioMax)})</>}</p>
                <p className="text-[11px] text-muted-foreground">Pedido por {r.criadoPor ?? "—"}{r.justificativa ? ` · ${r.justificativa}` : ""}</p>
              </div>
              <Input value={obs[r.id] ?? ""} onChange={(e) => setObs((o) => ({ ...o, [r.id]: e.target.value }))} placeholder="Observação (obrigatória p/ reprovar)" className="w-60 h-8 text-sm" />
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decidir(r.id, "reprovar")} className="gap-1">
                {busy === r.id + "reprovar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />} Reprovar
              </Button>
              <Button size="sm" disabled={!!busy} onClick={() => decidir(r.id, "aprovar")} className="gap-1">
                {busy === r.id + "aprovar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Aprovar
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
