"use client";

// Modelo do checklist de desligamento da empresa. Vale para os próximos
// desligamentos; os já abertos mantêm as tarefas que foram geradas.
import { useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { ArrowDown, ArrowUp, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";

const ROTULO_ACAO: Record<string, Record<string, string>> = {
  DESLIGAMENTO: { ASO: "ASO demissional", EPI: "EPIs devolvidos", USUARIO_ERP: "Usuário do ERP desativado", RESCISAO_PAGA: "Data da rescisão paga", ENTREVISTA: "Entrevista registrada" },
  ADMISSAO: { DOCUMENTOS: "Documentos recebidos", ASO: "ASO admissional apto", EPI: "EPIs da função entregues", INTEGRACAO: "Integração feita", USUARIO_ERP: "Usuário do ERP criado", TREINAMENTOS_CARGO: "Treinamentos da função em dia" },
};

type Item = { titulo: string; area: string; prazoDias: number | string; obrigatorio: boolean; somenteFuncionario: boolean; acao: string | null };

export default function ChecklistsPage() {
  useTabTitle("RH — Checklists");
  const [tipo, setTipo] = usePersistedState("rh-checklists:tipo", "ADMISSAO");
  const [itens, setItens] = useState<Item[] | null>(null);
  const [areas, setAreas] = useState<Record<string, string>>({});
  const [acoes, setAcoes] = useState<Record<string, string>>({});
  const [sujo, setSujo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);

  useEffect(() => {
    setItens(null); setSujo(false); setOk(false);
    fetch(`/api/rh/checklists?tipo=${tipo}`).then((r) => r.json()).then((j) => {
      setItens((j.data?.itens ?? []).map((i: Item) => ({ titulo: i.titulo, area: i.area, prazoDias: i.prazoDias, obrigatorio: i.obrigatorio, somenteFuncionario: i.somenteFuncionario, acao: i.acao })));
      setAreas(j.areas ?? {}); setAcoes(j.acoes ?? {});
    }).catch(() => setErro("Erro ao carregar"));
  }, [tipo]);

  function mudar(i: number, p: Partial<Item>) { setItens((l) => l!.map((x, k) => (k === i ? { ...x, ...p } : x))); setSujo(true); setOk(false); }
  function mover(i: number, d: -1 | 1) {
    setItens((l) => { const n = [...l!]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; });
    setSujo(true); setOk(false);
  }
  async function salvar() {
    setErro(""); setSalvando(true);
    const r = await fetch(`/api/rh/checklists?tipo=${tipo}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itens }) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Erro ao salvar"); return; }
    setSujo(false); setOk(true);
  }

  const usadas = new Set((itens ?? []).map((i) => i.acao).filter(Boolean));
  return (
    <div>
      <PageHeader title="Checklists de admissão e desligamento" subtitle={tipo === "ADMISSAO" ? "Tarefas geradas em cada admissão — prazo em dias a partir do início (negativo = antes)" : "Tarefas geradas em cada desligamento — prazo em dias a partir da data do término"}
        breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Checklists" }]}
        action={<div className="flex items-center gap-3">{ok && <span className="text-xs text-success">Salvo.</span>}<Button onClick={salvar} disabled={!sujo || salvando}>{salvando ? "Salvando…" : "Salvar"}</Button></div>} />
      <div className="px-8 pb-8 space-y-3">
        <SelectMenu value={tipo} onChange={(v) => { if (sujo) { setErro("Salve as alterações antes de trocar de checklist."); return; } setErro(""); setTipo(v); }} className="w-60"
          options={[{ value: "ADMISSAO", label: "Admissão e onboarding" }, { value: "DESLIGAMENTO", label: "Desligamento" }]} />
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {!itens ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="w-16" /><th className="text-left px-3 py-2 font-semibold">Tarefa</th><th className="text-left px-3 py-2 font-semibold w-40">Área</th>
                <th className="text-left px-3 py-2 font-semibold w-24">Prazo (dias)</th><th className="text-left px-3 py-2 font-semibold w-56">Conclusão automática</th>
                <th className="text-center px-2 py-2 font-semibold w-24">Obrigatória</th><th className="text-center px-2 py-2 font-semibold w-28" title="Não gera para diarista/prestador">Só CLT</th><th className="w-10" />
              </tr></thead>
              <tbody>{itens.map((it, i) => (
                <tr key={i} className="border-t border-border/60">
                  <td className="pl-3 py-1.5 whitespace-nowrap">
                    <button className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i === itens.length - 1} onClick={() => mover(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
                  </td>
                  <td className="px-3 py-1.5"><Input className="h-8" value={it.titulo} onChange={(e) => mudar(i, { titulo: e.target.value })} /></td>
                  <td className="px-3 py-1.5"><SelectMenu value={it.area} onChange={(v) => mudar(i, { area: v })} options={Object.entries(areas).map(([k, l]) => ({ value: k, label: l }))} /></td>
                  <td className="px-3 py-1.5"><Input className="h-8" type="number" value={it.prazoDias} onChange={(e) => mudar(i, { prazoDias: e.target.value })} /></td>
                  <td className="px-3 py-1.5"><SelectMenu value={it.acao ?? ""} onChange={(v) => mudar(i, { acao: v || null })} placeholder="Manual"
                    options={[{ value: "", label: "Manual" }, ...Object.entries(acoes).filter(([k]) => k === it.acao || !usadas.has(k)).map(([k]) => ({ value: k, label: ROTULO_ACAO[tipo]?.[k] ?? k }))]} />
                    {it.acao && <span className="text-[10px] text-info inline-flex items-center gap-0.5 mt-0.5"><Sparkles className="w-3 h-3" />{acoes[it.acao]}</span>}</td>
                  <td className="text-center"><input type="checkbox" className="rounded" checked={it.obrigatorio} onChange={(e) => mudar(i, { obrigatorio: e.target.checked })} /></td>
                  <td className="text-center"><input type="checkbox" className="rounded" checked={it.somenteFuncionario} onChange={(e) => mudar(i, { somenteFuncionario: e.target.checked })} /></td>
                  <td className="pr-2"><button className="p-1 text-muted-foreground hover:text-danger" onClick={() => { setItens((l) => l!.filter((_, k) => k !== i)); setSujo(true); }}><Trash2 className="w-4 h-4" /></button></td>
                </tr>
              ))}</tbody>
            </table>
            <div className="border-t border-border/60 px-3 py-2">
              <Button size="sm" variant="ghost" className="gap-1 text-xs" onClick={() => { setItens((l) => [...l!, { titulo: "", area: "RH", prazoDias: 0, obrigatorio: true, somenteFuncionario: false, acao: null }]); setSujo(true); }}><Plus className="w-3.5 h-3.5" /> Adicionar tarefa</Button>
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Tarefas com conclusão automática fecham sozinhas quando a evidência aparece no ERP (ASO lançado, EPIs devolvidos, usuário desativado, data da rescisão, entrevista registrada). Qualquer tarefa pode ser dispensada com motivo.</p>
      </div>
    </div>
  );
}
