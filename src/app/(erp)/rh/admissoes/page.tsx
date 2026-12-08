"use client";

// Admissões (docs/rh-ciclo-vida-prd.md, fase 2): documentos + ASO admissional
// (bloqueante) → conclusão (colaborador ativo) → onboarding pelo checklist.
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import CreateDrawer from "@/components/shared/CreateDrawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import NovaAdmissao from "@/components/rh/NovaAdmissao";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { STATUS_ADMISSAO, TIPOS_CONTRATO } from "@/lib/rh-admissao-const";
import { CheckCircle2, Loader2, RotateCcw, Search, ShieldAlert, UserPlus } from "lucide-react";

type Item = {
  id: string; numero: string; nome: string; status: string; tipoContrato: string; tipoColaborador: string; dataPrevistaInicio: string; dataInicio: string | null;
  recontratacao: boolean; asoExcecaoMotivo: string | null; colaboradorId: string; cargo: { nome: string } | null;
  docs: { total: number; ok: number }; asoApto: boolean; checklist: { total: number; feitas: number; atrasadas: number };
};

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const STATUS_COR: Record<string, string> = { EM_ANDAMENTO: "bg-info/10 text-info", CONCLUIDA: "bg-success/10 text-success", CANCELADA: "bg-muted text-muted-foreground" };

export default function AdmissoesPage() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><Admissoes /></Suspense>;
}

function Admissoes() {
  useTabTitle("RH — Admissões");
  const router = useRouter();
  const sp = useSearchParams();
  const [itens, setItens] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = usePersistedState("rh-adm:status", "ABERTAS");
  const [busca, setBusca] = usePersistedState("rh-adm:busca", "");
  // ?novo=1 abre o formulário; ?recontratar=<colaboradorId> já com o CPF dele.
  const [novo, setNovo] = useState<string | null>(() => sp.get("recontratar") ?? (sp.get("novo") ? "" : null));

  const load = useCallback(async () => {
    const j = await fetch("/api/rh/admissoes").then((r) => r.json()).catch(() => ({}));
    setItens(j.data ?? []); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  function fecharNovo(o: boolean) {
    if (o) return;
    setNovo(null);
    if (sp.get("novo") || sp.get("recontratar")) router.replace("/rh/admissoes", { scroll: false });
  }

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return itens.filter((a) =>
      (status === "TODAS" || (status === "ABERTAS" ? a.status === "EM_ANDAMENTO" : a.status === status)) &&
      (!q || [a.numero, a.nome, a.cargo?.nome ?? ""].some((x) => x.toLowerCase().includes(q))));
  }, [itens, status, busca]);

  const hoje = Date.now();
  const abertas = itens.filter((a) => a.status === "EM_ANDAMENTO");
  const criticas = abertas.filter((a) => a.tipoColaborador === "FUNCIONARIO" && !a.asoApto && !a.asoExcecaoMotivo && new Date(a.dataPrevistaInicio).getTime() - hoje <= 2 * 86_400_000).length;

  return (
    <div>
      <PageHeader title="Admissões" subtitle="Documentos, ASO admissional e onboarding — o colaborador só fica ativo ao concluir" breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Admissões" }]}
        action={<Button onClick={() => setNovo("")} className="gap-1.5"><UserPlus className="w-4 h-4" /> Nova admissão</Button>} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <SelectMenu value={status} onChange={setStatus} className="w-48" options={[
            { value: "ABERTAS", label: "Em andamento" }, { value: "CONCLUIDA", label: "Concluídas" }, { value: "CANCELADA", label: "Canceladas" }, { value: "TODAS", label: "Todas" },
          ]} />
          <div className="relative w-72">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, cargo, número…" className="pl-8 h-8" />
          </div>
          <p className="ml-auto text-xs text-muted-foreground">
            {abertas.length} em andamento{criticas > 0 && <> · <span className="text-danger font-medium">{criticas} começa(m) em até 2 dias sem ASO</span></>}
          </p>
        </div>

        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : filtrados.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{itens.length === 0 ? "Nenhuma admissão registrada." : "Nada neste filtro."}</p> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Nº</th><th className="text-left px-3 py-2 font-semibold">Nome</th><th className="text-left px-3 py-2 font-semibold">Contrato</th>
                <th className="text-left px-3 py-2 font-semibold">Início</th><th className="text-left px-3 py-2 font-semibold">Documentos</th><th className="text-left px-3 py-2 font-semibold">ASO</th>
                <th className="text-left px-3 py-2 font-semibold">Checklist</th><th className="text-left px-3 py-2 font-semibold">Situação</th>
              </tr></thead>
              <tbody>{filtrados.map((a) => {
                const dias = Math.ceil((new Date(a.dataPrevistaInicio).getTime() - hoje) / 86_400_000);
                const clt = a.tipoColaborador === "FUNCIONARIO";
                return (
                  <tr key={a.id} className="border-t border-border/60 hover:bg-muted/40 cursor-pointer" onClick={(e) => { if ((e.target as HTMLElement).closest("a, button")) return; router.push(`/rh/admissoes/${a.id}`); }}>
                    <td className="px-4 py-2 font-mono text-xs"><Link href={`/rh/admissoes/${a.id}`} data-sem-popup className="text-muted-foreground hover:text-info">{a.numero}</Link></td>
                    <td className="px-3 py-2"><span className="font-medium text-foreground">{a.nome}</span>{a.recontratacao && <RotateCcw className="w-3 h-3 inline ml-1.5 text-muted-foreground" aria-label="Recontratação" />}
                      <span className="block text-[11px] text-muted-foreground">{a.cargo?.nome ?? "sem cargo"}</span></td>
                    <td className="px-3 py-2 text-muted-foreground text-xs">{TIPOS_CONTRATO[a.tipoContrato]?.label ?? a.tipoContrato}</td>
                    <td className={cn("px-3 py-2 text-xs whitespace-nowrap", a.status === "EM_ANDAMENTO" && dias < 0 ? "text-danger font-medium" : "text-muted-foreground")}>
                      {fmt(a.dataInicio ?? a.dataPrevistaInicio)}{a.status === "EM_ANDAMENTO" && <span className="block text-[11px]">{dias < 0 ? `previsto há ${-dias}d` : dias === 0 ? "hoje" : `em ${dias}d`}</span>}</td>
                    <td className={cn("px-3 py-2 text-xs", a.docs.ok === a.docs.total ? "text-success" : "text-foreground")}>{a.docs.ok}/{a.docs.total}</td>
                    <td className="px-3 py-2 text-xs">{!clt ? <span className="text-muted-foreground/60">—</span>
                      : a.asoApto ? <span className="text-success inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />apto</span>
                      : a.asoExcecaoMotivo ? <span className="text-warning">liberado s/ ASO</span>
                      : <span className={cn("inline-flex items-center gap-1", a.status === "EM_ANDAMENTO" && dias <= 2 ? "text-danger font-medium" : "text-warning")}><ShieldAlert className="w-3.5 h-3.5" />pendente</span>}</td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{a.checklist.total ? <>
                      <span className={a.checklist.feitas === a.checklist.total ? "text-success font-medium" : "text-foreground"}>{a.checklist.feitas}/{a.checklist.total}</span>
                      {a.checklist.atrasadas > 0 && <span className="text-danger"> · {a.checklist.atrasadas} atrasada{a.checklist.atrasadas > 1 ? "s" : ""}</span>}
                    </> : "—"}</td>
                    <td className="px-3 py-2"><span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", STATUS_COR[a.status])}>{STATUS_ADMISSAO[a.status] ?? a.status}</span></td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>
      </div>

      <CreateDrawer open={novo !== null} onOpenChange={fecharNovo} title="Nova admissão" width="lg" onCreated={load}>
        <NovaAdmissao colaboradorInicial={novo || null} />
      </CreateDrawer>
    </div>
  );
}
