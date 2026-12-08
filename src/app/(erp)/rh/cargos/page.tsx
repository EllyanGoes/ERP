"use client";

// Cargos do RH (docs/rh-ciclo-vida-prd.md 4.1): função contratual (CBO, faixa,
// experiência) ligada à função SST (riscos/exames/EPIs) — cadastros separados.
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { AcoesLinha } from "@/components/sst/comum";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Briefcase, Download, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";

type Cargo = {
  id: string; nome: string; cbo: string | null; setorId: string | null; descricao: string | null; requisitos: string | null;
  salarioMin: string | null; salarioMax: string | null; sstFuncaoId: string | null; classificacaoCusto: string | null;
  experienciaDias1: number; experienciaDias2: number; quadroPrevisto: number | null; ativo: boolean;
  setor: { nome: string } | null; sstFuncao: { nome: string } | null; _count: { colaboradores: number };
};
type Opt = { id: string; nome: string; cbo?: string | null };

const brl = (v: string | null) => (v == null ? null : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }));
const VAZIO = { nome: "", cbo: "", setorId: "", sstFuncaoId: "", classificacaoCusto: "", salarioMin: "", salarioMax: "", experienciaDias1: "45", experienciaDias2: "45", quadroPrevisto: "", descricao: "", requisitos: "" };

export default function CargosPage() {
  useTabTitle("RH — Cargos");
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [setores, setSetores] = useState<Opt[]>([]);
  const [funcoes, setFuncoes] = useState<Opt[]>([]);
  const [semCargo, setSemCargo] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = usePersistedState("rh-cargos:busca", "");
  const [mostrar, setMostrar] = usePersistedState("rh-cargos:mostrar", "ATIVOS");
  const [edit, setEdit] = useState<{ id: string | null; f: typeof VAZIO } | null>(null);
  const [excluir, setExcluir] = useState<Cargo | null>(null);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const load = useCallback(async () => {
    const j = await fetch("/api/rh/cargos").then((r) => r.json()).catch(() => ({}));
    setCargos(j.data ?? []); setSetores(j.setores ?? []); setFuncoes(j.funcoes ?? []); setSemCargo(j.semCargo ?? 0); setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return cargos.filter((c) => (mostrar === "TODOS" || c.ativo) && (!q || [c.nome, c.cbo ?? "", c.setor?.nome ?? ""].some((x) => x.toLowerCase().includes(q))));
  }, [cargos, busca, mostrar]);

  function abrir(c?: Cargo) {
    setErro("");
    setEdit({ id: c?.id ?? null, f: c ? {
      nome: c.nome, cbo: c.cbo ?? "", setorId: c.setorId ?? "", sstFuncaoId: c.sstFuncaoId ?? "", classificacaoCusto: c.classificacaoCusto ?? "",
      salarioMin: c.salarioMin ?? "", salarioMax: c.salarioMax ?? "", experienciaDias1: String(c.experienciaDias1), experienciaDias2: String(c.experienciaDias2),
      quadroPrevisto: c.quadroPrevisto != null ? String(c.quadroPrevisto) : "", descricao: c.descricao ?? "", requisitos: c.requisitos ?? "",
    } : VAZIO });
  }
  async function salvar() {
    if (!edit) return;
    setErro(""); setOcupado(true);
    const r = await fetch(edit.id ? `/api/rh/cargos?id=${edit.id}` : "/api/rh/cargos", { method: edit.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(edit.f) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Erro ao salvar"); return; }
    setEdit(null); load();
  }
  async function importar() {
    setOcupado(true); setMsg("");
    const r = await fetch("/api/rh/cargos?acao=importar", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    setMsg(r.ok ? `${j.criados} cargo(s) criado(s), ${j.vinculados} colaborador(es) vinculado(s).` : j.error || "Erro ao importar");
    load();
  }
  async function confirmarExcluir() {
    if (!excluir) return;
    setOcupado(true);
    const r = await fetch(`/api/rh/cargos?id=${excluir.id}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    setOcupado(false); setExcluir(null);
    if (j.inativado) setMsg(`"${excluir.nome}" tem colaboradores — foi inativado em vez de excluído.`);
    load();
  }
  const set = (k: keyof typeof VAZIO, v: string) => setEdit((e) => (e ? { ...e, f: { ...e.f, [k]: v } } : e));

  return (
    <div>
      <PageHeader title="Cargos" subtitle="Função contratual: CBO, faixa salarial, experiência e a função SST correspondente" breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Cargos" }]}
        action={<Button onClick={() => abrir()} className="gap-1.5"><Plus className="w-4 h-4" /> Novo cargo</Button>} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-72">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cargo, CBO, setor…" className="pl-8 h-8" />
          </div>
          <SelectMenu value={mostrar} onChange={setMostrar} className="w-36" options={[{ value: "ATIVOS", label: "Ativos" }, { value: "TODOS", label: "Todos" }]} />
          {semCargo > 0 && <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            {semCargo} colaborador(es) ativo(s) sem cargo vinculado
            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={importar} disabled={ocupado} title="Cria os cargos a partir do texto do campo Cargo da ficha e vincula"><Download className="w-3.5 h-3.5" /> Importar do cadastro</Button>
          </div>}
        </div>
        {msg && <p className="text-xs text-info">{msg}</p>}

        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : lista.length === 0 ? <div className="py-14 text-center text-sm text-muted-foreground"><Briefcase className="w-8 h-8 mx-auto mb-2 opacity-40" />Nenhum cargo cadastrado.</div> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Cargo</th><th className="text-left px-3 py-2 font-semibold">CBO</th><th className="text-left px-3 py-2 font-semibold">Setor</th>
                <th className="text-left px-3 py-2 font-semibold">Função SST</th><th className="text-left px-3 py-2 font-semibold">Faixa salarial</th>
                <th className="text-left px-3 py-2 font-semibold">Experiência</th><th className="text-right px-3 py-2 font-semibold">Quadro</th><th className="w-10" />
              </tr></thead>
              <tbody>{lista.map((c) => {
                const excede = c.quadroPrevisto != null && c._count.colaboradores > c.quadroPrevisto;
                return (
                  <tr key={c.id} className={cn("border-t border-border/60 hover:bg-muted/40", !c.ativo && "opacity-50")}>
                    <td className="px-4 py-2 font-medium text-foreground">{c.nome}{c.classificacaoCusto && <span className="ml-1.5 text-[10px] text-muted-foreground">{c.classificacaoCusto}</span>}{!c.ativo && <span className="ml-1.5 text-[10px] text-muted-foreground">inativo</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground font-mono text-xs">{c.cbo ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{c.setor?.nome ?? "—"}</td>
                    <td className="px-3 py-2">{c.sstFuncao?.nome ?? <span className="text-warning text-xs">sem vínculo</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{c.salarioMin || c.salarioMax ? `${brl(c.salarioMin) ?? "—"} a ${brl(c.salarioMax) ?? "—"}` : "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{c.experienciaDias1}{c.experienciaDias2 ? ` + ${c.experienciaDias2}` : ""} dias</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", excede ? "text-danger font-medium" : "text-muted-foreground")}>{c._count.colaboradores}{c.quadroPrevisto != null && ` / ${c.quadroPrevisto}`}</td>
                    <td className="px-2 py-1"><AcoesLinha acoes={[
                      { label: "Editar", icon: <Pencil className="w-4 h-4" />, onClick: () => abrir(c) },
                      { label: c._count.colaboradores ? "Inativar" : "Excluir", icon: <Trash2 className="w-4 h-4" />, onClick: () => setExcluir(c), danger: true },
                    ]} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>
      </div>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{edit?.id ? "Editar cargo" : "Novo cargo"}</DialogTitle></DialogHeader>
          {edit && <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2"><Label>Nome</Label><Input value={edit.f.nome} onChange={(e) => set("nome", e.target.value)} autoFocus /></div>
              <div><Label>CBO</Label><Input value={edit.f.cbo} onChange={(e) => set("cbo", e.target.value)} placeholder="ex.: 7842-05" /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Setor</Label><ComboboxWithCreate value={edit.f.setorId} onChange={(v) => set("setorId", v)} options={setores.map((s) => ({ value: s.id, label: s.nome }))} /></div>
              <div><Label>Função SST</Label><ComboboxWithCreate value={edit.f.sstFuncaoId} onChange={(v) => set("sstFuncaoId", v)} menuMinWidth={300} options={funcoes.map((f) => ({ value: f.id, label: f.nome }))} /></div>
              <div><Label>Classificação de custo</Label><SelectMenu value={edit.f.classificacaoCusto} onChange={(v) => set("classificacaoCusto", v)} placeholder="—" options={[{ value: "", label: "—" }, { value: "MOD", label: "MOD" }, { value: "MOI", label: "MOI" }, { value: "ADMIN", label: "Administrativo" }]} /></div>
            </div>
            <div className="grid grid-cols-5 gap-3">
              <div><Label>Salário mín.</Label><Input type="number" step="0.01" value={edit.f.salarioMin} onChange={(e) => set("salarioMin", e.target.value)} /></div>
              <div><Label>Salário máx.</Label><Input type="number" step="0.01" value={edit.f.salarioMax} onChange={(e) => set("salarioMax", e.target.value)} /></div>
              <div><Label>Experiência 1</Label><Input type="number" value={edit.f.experienciaDias1} onChange={(e) => set("experienciaDias1", e.target.value)} /></div>
              <div><Label>Prorrogação</Label><Input type="number" value={edit.f.experienciaDias2} onChange={(e) => set("experienciaDias2", e.target.value)} /></div>
              <div><Label>Quadro previsto</Label><Input type="number" value={edit.f.quadroPrevisto} onChange={(e) => set("quadroPrevisto", e.target.value)} /></div>
            </div>
            <p className="text-[11px] text-muted-foreground -mt-1">Experiência em dias (período 1 + prorrogação, máximo 90 no total — CLT art. 445).</p>
            <div><Label>Descrição / atribuições</Label><Textarea rows={3} value={edit.f.descricao} onChange={(e) => set("descricao", e.target.value)} /></div>
            <div><Label>Requisitos</Label><Textarea rows={2} value={edit.f.requisitos} onChange={(e) => set("requisitos", e.target.value)} placeholder="Escolaridade, experiência, CNH, NR…" /></div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button>
            <Button onClick={salvar} disabled={ocupado || !edit?.f.nome.trim()}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={!!excluir} onOpenChange={(o) => !o && setExcluir(null)} loading={ocupado} onConfirm={confirmarExcluir}
        title={excluir?._count.colaboradores ? "Inativar cargo" : "Excluir cargo"} confirmLabel={excluir?._count.colaboradores ? "Inativar" : "Excluir"}
        description={excluir?._count.colaboradores ? `"${excluir?.nome}" tem colaboradores vinculados — será inativado (some das listas, o histórico fica).` : `Excluir "${excluir?.nome}"?`} />
    </div>
  );
}
