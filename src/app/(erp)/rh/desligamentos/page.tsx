"use client";

// Desligamentos (docs/rh-ciclo-vida-prd.md, fase 1): pedido → aprovação →
// checklist por área → efetivação → conclusão, com a entrevista de desligamento.
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import CreateDrawer from "@/components/shared/CreateDrawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import NovoDesligamento from "@/components/rh/NovoDesligamento";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { TIPOS_DESLIGAMENTO } from "@/lib/rh-desligamento-const";
import { StatusDesligamento, PrazoRescisao } from "@/components/rh/desligamento-ui";
import { Loader2, MessageSquareText, Search, UserMinus } from "lucide-react";

type Item = {
  id: string; numero: string; tipo: string; iniciativa: string; status: string; dataComunicacao: string; dataDesligamento: string; prazoRescisao: string | null;
  rescisaoPagaEm: string | null; efetivadoEm: string | null; concluidoEm: string | null; elegivelRecontratacao: boolean;
  colaborador: { id: string; nome: string; cargo: string | null; tipoColaborador: string; setor: { nome: string } | null; cargoCadastro: { nome: string } | null };
  entrevista: { id: string; recusou: boolean } | null;
  checklist: { total: number; feitas: number; atrasadas: number };
};

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
export default function DesligamentosPage() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><Desligamentos /></Suspense>;
}

function Desligamentos() {
  useTabTitle("RH — Desligamentos");
  const router = useRouter();
  const sp = useSearchParams();
  const [itens, setItens] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = usePersistedState("rh-deslig:status", "ABERTOS");
  const [busca, setBusca] = usePersistedState("rh-deslig:busca", "");
  // ?novo=<colaboradorId> (botão "Desligar" da ficha) abre o formulário já com o colaborador.
  const [novo, setNovo] = useState<string | null>(() => sp.get("novo"));

  const load = useCallback(async () => {
    const j = await fetch("/api/rh/desligamentos").then((r) => r.json()).catch(() => ({}));
    setItens(j.data ?? []); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  function fecharNovo(o: boolean) {
    if (o) return;
    setNovo(null);
    if (sp.get("novo")) router.replace("/rh/desligamentos", { scroll: false });
  }

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return itens.filter((d) =>
      (status === "TODOS" || (status === "ABERTOS" ? ["SOLICITADO", "EM_ANDAMENTO"].includes(d.status) : d.status === status)) &&
      (!q || [d.numero, d.colaborador.nome, d.colaborador.setor?.nome ?? "", TIPOS_DESLIGAMENTO[d.tipo]?.label ?? ""].some((x) => x.toLowerCase().includes(q))));
  }, [itens, status, busca]);

  const abertos = itens.filter((d) => ["SOLICITADO", "EM_ANDAMENTO"].includes(d.status));
  const prazoCritico = abertos.filter((d) => d.prazoRescisao && !d.rescisaoPagaEm && new Date(d.prazoRescisao).getTime() - Date.now() <= 3 * 86_400_000).length;

  return (
    <div>
      <PageHeader title="Desligamentos" subtitle="Checklist por área, prazos legais e entrevista de desligamento" breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Desligamentos" }]}
        action={<Button onClick={() => setNovo("")} className="gap-1.5"><UserMinus className="w-4 h-4" /> Novo desligamento</Button>} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <SelectMenu value={status} onChange={setStatus} className="w-52" options={[
            { value: "ABERTOS", label: "Em aberto" }, { value: "SOLICITADO", label: "Aguardando aprovação" }, { value: "EM_ANDAMENTO", label: "Em andamento" },
            { value: "CONCLUIDO", label: "Concluídos" }, { value: "CANCELADO", label: "Cancelados" }, { value: "REPROVADO", label: "Reprovados" }, { value: "TODOS", label: "Todos" },
          ]} />
          <div className="relative w-72">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar colaborador, setor, número…" className="pl-8 h-8" />
          </div>
          <p className="ml-auto text-xs text-muted-foreground">
            {abertos.length} em aberto{prazoCritico > 0 && <> · <span className="text-danger font-medium">{prazoCritico} c/ prazo de rescisão crítico</span></>}
          </p>
        </div>

        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : filtrados.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{itens.length === 0 ? "Nenhum desligamento registrado." : "Nada neste filtro."}</p> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Nº</th><th className="text-left px-3 py-2 font-semibold">Colaborador</th><th className="text-left px-3 py-2 font-semibold">Tipo</th>
                <th className="text-left px-3 py-2 font-semibold">Desligamento</th><th className="text-left px-3 py-2 font-semibold">Prazo rescisão</th>
                <th className="text-left px-3 py-2 font-semibold">Checklist</th><th className="text-left px-3 py-2 font-semibold">Entrevista</th><th className="text-left px-3 py-2 font-semibold">Situação</th>
              </tr></thead>
              <tbody>{filtrados.map((d) => (
                <tr key={d.id} className="border-t border-border/60 hover:bg-muted/40 cursor-pointer" onClick={(e) => { if ((e.target as HTMLElement).closest("a, button")) return; router.push(`/rh/desligamentos/${d.id}`); }}>
                  <td className="px-4 py-2 font-mono text-xs"><Link href={`/rh/desligamentos/${d.id}`} data-sem-popup className="text-muted-foreground hover:text-info">{d.numero}</Link></td>
                  <td className="px-3 py-2">
                    <span className="font-medium text-foreground">{d.colaborador.nome}</span>
                    <span className="block text-[11px] text-muted-foreground">{d.colaborador.cargoCadastro?.nome ?? d.colaborador.cargo ?? "—"} · {d.colaborador.setor?.nome ?? "sem setor"}{d.colaborador.tipoColaborador !== "FUNCIONARIO" && " · diarista"}</span>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{TIPOS_DESLIGAMENTO[d.tipo]?.label ?? d.tipo}{!d.elegivelRecontratacao && <span className="block text-[11px] text-danger">não recontratar</span>}</td>
                  <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{fmt(d.dataDesligamento)}{d.efetivadoEm ? null : d.status === "EM_ANDAMENTO" && <span className="block text-[11px]">aguarda a data</span>}</td>
                  <td className="px-3 py-2"><PrazoRescisao prazo={d.prazoRescisao} pagoEm={d.rescisaoPagaEm} /></td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{d.checklist.total ? <>
                    <span className={d.checklist.feitas === d.checklist.total ? "text-success font-medium" : "text-foreground"}>{d.checklist.feitas}/{d.checklist.total}</span>
                    {d.checklist.atrasadas > 0 && <span className="text-danger"> · {d.checklist.atrasadas} atrasada{d.checklist.atrasadas > 1 ? "s" : ""}</span>}
                  </> : <span className="text-muted-foreground/60">—</span>}</td>
                  <td className="px-3 py-2 text-xs">{d.entrevista ? <span className={d.entrevista.recusou ? "text-muted-foreground" : "text-success"}><MessageSquareText className="w-3.5 h-3.5 inline mr-1" />{d.entrevista.recusou ? "recusou" : "feita"}</span> : <span className="text-muted-foreground/60">—</span>}</td>
                  <td className="px-3 py-2"><StatusDesligamento s={d.status} /></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>

      <CreateDrawer open={novo !== null} onOpenChange={fecharNovo} title="Novo desligamento" width="lg" onCreated={load}>
        <NovoDesligamento colaboradorInicial={novo || null} />
      </CreateDrawer>
    </div>
  );
}
