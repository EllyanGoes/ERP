"use client";

// Requisições de vaga (docs/rh-ciclo-vida-prd.md 6.1): pedido → aprovação
// (fluxo REQUISICAO_VAGA) → o RH abre a vaga.
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import CreateDrawer from "@/components/shared/CreateDrawer";
import NovaRequisicao from "@/components/rh/NovaRequisicao";
import { Button } from "@/components/ui/button";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { MOTIVOS_VAGA, STATUS_REQUISICAO } from "@/lib/rh-recrutamento-const";
import { Briefcase, FilePlus2, Loader2 } from "lucide-react";

type Req = {
  id: string; numero: string; quantidade: number; motivo: string; salarioProposto: string | null; justificativa: string | null; dataDesejada: string | null;
  status: string; aprovacaoObservacao: string | null; criadoPor: string | null; createdAt: string; setorNome: string | null; substituiNome: string | null; aprovadorNome: string | null;
  cargo: { nome: string; salarioMin: string | null; salarioMax: string | null }; vagas: { id: string; numero: string; status: string }[];
};
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const brl = (v: string | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const COR: Record<string, string> = { EM_APROVACAO: "bg-warning/10 text-warning", APROVADA: "bg-success/10 text-success", REPROVADA: "bg-danger/10 text-danger", CANCELADA: "bg-muted text-muted-foreground" };

export default function RequisicoesPage() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><Requisicoes /></Suspense>;
}

function Requisicoes() {
  useTabTitle("RH — Requisições de vaga");
  const router = useRouter();
  const sp = useSearchParams();
  const [itens, setItens] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = usePersistedState("rh-req:status", "ABERTAS");
  const [novo, setNovo] = useState(() => !!(sp.get("novo") || sp.get("substituir")));
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);

  const load = useCallback(async () => {
    const j = await fetch("/api/rh/requisicoes").then((r) => r.json()).catch(() => ({}));
    setItens(j.data ?? []); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  function fecharNovo(o: boolean) {
    if (o) return;
    setNovo(false);
    if (sp.get("novo") || sp.get("substituir")) router.replace("/rh/requisicoes", { scroll: false });
  }
  async function acao(id: string, a: "abrirVaga" | "cancelar") {
    setOcupado(id + a); setErro("");
    const r = await fetch(`/api/rh/requisicoes/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: a }) });
    const j = await r.json().catch(() => ({}));
    setOcupado(null);
    if (!r.ok) { setErro(j.error || "Erro"); return; }
    if (a === "abrirVaga" && j.data?.id) { router.push(`/rh/vagas/${j.data.id}?editar=1`); return; }
    load();
  }

  const filtrados = itens.filter((r) => status === "TODAS" || (status === "ABERTAS" ? r.status === "EM_APROVACAO" || (r.status === "APROVADA" && r.vagas.length === 0) : r.status === status));

  return (
    <div>
      <PageHeader title="Requisições de vaga" subtitle="O gestor pede, o aprovador decide e o RH abre a vaga" breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Requisições de vaga" }]}
        action={<Button onClick={() => setNovo(true)} className="gap-1.5"><FilePlus2 className="w-4 h-4" /> Nova requisição</Button>} />
      <div className="px-8 pb-8 space-y-4">
        <SelectMenu value={status} onChange={setStatus} className="w-56" options={[
          { value: "ABERTAS", label: "Pendentes (aprovação ou vaga)" }, { value: "EM_APROVACAO", label: "Em aprovação" }, { value: "APROVADA", label: "Aprovadas" },
          { value: "REPROVADA", label: "Reprovadas" }, { value: "CANCELADA", label: "Canceladas" }, { value: "TODAS", label: "Todas" },
        ]} />
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : filtrados.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{itens.length ? "Nada neste filtro." : "Nenhuma requisição."}</p> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Nº</th><th className="text-left px-3 py-2 font-semibold">Cargo</th><th className="text-left px-3 py-2 font-semibold">Motivo</th>
                <th className="text-right px-3 py-2 font-semibold">Qtd</th><th className="text-right px-3 py-2 font-semibold">Salário</th><th className="text-left px-3 py-2 font-semibold">Para</th>
                <th className="text-left px-3 py-2 font-semibold">Situação</th><th className="w-56" />
              </tr></thead>
              <tbody>{filtrados.map((r) => {
                const v = Number(r.salarioProposto);
                const fora = !!v && ((r.cargo.salarioMin != null && v < Number(r.cargo.salarioMin)) || (r.cargo.salarioMax != null && v > Number(r.cargo.salarioMax)));
                return (
                  <tr key={r.id} className="border-t border-border/60 align-top">
                    <td className="px-4 py-2 font-mono text-xs text-muted-foreground">{r.numero}</td>
                    <td className="px-3 py-2"><span className="font-medium">{r.cargo.nome}</span><span className="block text-[11px] text-muted-foreground">{r.setorNome ?? "sem setor"} · por {r.criadoPor ?? "—"} em {fmt(r.createdAt)}</span>
                      {r.justificativa && <span className="block text-[11px] text-muted-foreground">{r.justificativa}</span>}</td>
                    <td className="px-3 py-2 text-xs">{MOTIVOS_VAGA[r.motivo] ?? r.motivo}{r.substituiNome && <span className="block text-muted-foreground">de {r.substituiNome}</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.quantidade}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums text-xs", fora && "text-warning font-medium")} title={fora ? "Fora da faixa do cargo" : undefined}>{brl(r.salarioProposto)}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{fmt(r.dataDesejada)}</td>
                    <td className="px-3 py-2"><span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", COR[r.status])}>{STATUS_REQUISICAO[r.status] ?? r.status}</span>
                      <span className="block text-[11px] text-muted-foreground mt-0.5">{r.status === "EM_APROVACAO" ? `com ${r.aprovadorNome ?? "—"}` : r.aprovacaoObservacao ?? ""}</span></td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {r.vagas.map((vg) => <Link key={vg.id} href={`/rh/vagas/${vg.id}`} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><Briefcase className="w-3.5 h-3.5" />{vg.numero}</Link>)}
                      {r.status === "APROVADA" && r.vagas.length === 0 && <Button size="sm" className="h-7 text-xs" disabled={!!ocupado} onClick={() => acao(r.id, "abrirVaga")}>Abrir vaga</Button>}
                      {(r.status === "EM_APROVACAO" || (r.status === "APROVADA" && r.vagas.length === 0)) && <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground ml-1" disabled={!!ocupado} onClick={() => acao(r.id, "cancelar")}>Cancelar</Button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>
      </div>
      <CreateDrawer open={novo} onOpenChange={fecharNovo} title="Nova requisição de vaga" width="lg" onCreated={load}>
        <NovaRequisicao substituir={sp.get("substituir")} desligamentoId={sp.get("desligamento")} />
      </CreateDrawer>
    </div>
  );
}
