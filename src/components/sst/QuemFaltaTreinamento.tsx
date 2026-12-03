"use client";

// SST › Treinamentos › "Por treinamento": escolhe o tipo e vê, colaborador a
// colaborador, quem ainda falta fazer (nunca fez / reciclagem vencida), quem
// vence em breve e quem está em dia. Base: função que exige o treinamento
// (SstFuncaoTreinamento) — ou todos os colaboradores, para treinamentos que
// não estão vinculados a função (integração, DDS, brigada…).
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { GraduationCap, Search } from "lucide-react";
import { fmtData, participaSst } from "@/components/sst/comum";

type Tipo = { id: string; nome: string; norma: string | null; validadeMeses: number | null; ativo: boolean };
type Turma = { id: string; data: string; tipo: { id: string }; participantes: { colaboradorId: string; validade: string | null; aprovado: boolean }[] };
type Colab = { id: string; nome: string; ativo: boolean; afastamento?: unknown | null; funcao: { id?: string; nome: string } | null };
type Funcao = { id: string; requisitosTreinamento: { treinamentoTipo: { id: string } }[] };
type Mandato = { inicio: string; fim: string; membros: { colaboradorId: string; papel?: string | null }[] };

type Situacao = "NUNCA" | "VENCIDO" | "VENCE" | "EM_DIA";
const JANELA_DIAS = 60;
const SIT: Record<Situacao, { label: string; cls: string }> = {
  NUNCA: { label: "Nunca fez", cls: "bg-danger/10 text-danger" },
  VENCIDO: { label: "Reciclagem vencida", cls: "bg-danger/10 text-danger" },
  VENCE: { label: "Vence em breve", cls: "bg-warning/10 text-warning" },
  EM_DIA: { label: "Em dia", cls: "bg-success/10 text-success" },
};
type FiltroSit = "FALTA" | "VENCE" | "EM_DIA" | "TODOS";

export default function QuemFaltaTreinamento({ tipos, turmas, colabs, onCriarTurma }: {
  tipos: Tipo[]; turmas: Turma[]; colabs: Colab[];
  onCriarTurma: (tipoId: string, colaboradorIds: string[]) => void;
}) {
  const ativos = tipos.filter((t) => t.ativo);
  const [tipoId, setTipoId] = useState("");
  const [escopo, setEscopo] = useState<"FUNCAO" | "TODOS">("FUNCAO");
  const [membrosCipa, setMembrosCipa] = useState<Map<string, string>>(new Map());
  const [filtro, setFiltro] = useState<FiltroSit>("FALTA");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [funcoes, setFuncoes] = useState<Funcao[]>([]);

  useEffect(() => { fetch("/api/sst/funcoes").then((r) => r.json()).then((j) => setFuncoes(j.data ?? [])).catch(() => {}); }, []);
  // NR-05 (CIPA) é obrigação de quem é MEMBRO do mandato vigente, não da função.
  useEffect(() => {
    fetch("/api/sst/cipa").then((r) => r.json()).then((j) => {
      const agora = Date.now();
      const vigente = ((j.data ?? []) as Mandato[]).find((m) => new Date(m.inicio).getTime() <= agora && new Date(m.fim).getTime() >= agora);
      setMembrosCipa(new Map((vigente?.membros ?? []).map((m) => [m.colaboradorId, m.papel ?? "Membro"])));
    }).catch(() => {});
  }, []);
  useEffect(() => { if (!tipoId && ativos.length) setTipoId(ativos[0].id); }, [ativos.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSel(new Set()); }, [tipoId, escopo, filtro]);

  const tipo = tipos.find((t) => t.id === tipoId) ?? null;
  const ehCipa = (tipo?.norma ?? "").replace(/\s/g, "").toUpperCase() === "NR-05" || /\bCIPA\b/i.test(tipo?.nome ?? "");
  // Funções que exigem o treinamento escolhido.
  const funcoesExigem = useMemo(() => new Set(funcoes.filter((f) => f.requisitosTreinamento.some((r) => r.treinamentoTipo.id === tipoId)).map((f) => f.id)), [funcoes, tipoId]);
  const semVinculo = !ehCipa && funcoes.length > 0 && funcoesExigem.size === 0;
  const escopoEfetivo: "FUNCAO" | "TODOS" | "CIPA" = ehCipa && escopo === "FUNCAO" ? "CIPA" : semVinculo ? "TODOS" : escopo;

  const linhas = useMemo(() => {
    if (!tipoId) return [];
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    // Última participação APROVADA de cada colaborador nesse tipo.
    const ultima = new Map<string, { data: string; validade: string | null; turmaId: string }>();
    for (const u of turmas) {
      if (u.tipo.id !== tipoId) continue;
      for (const p of u.participantes) {
        if (!p.aprovado) continue;
        const atual = ultima.get(p.colaboradorId);
        if (!atual || u.data > atual.data) ultima.set(p.colaboradorId, { data: u.data, validade: p.validade, turmaId: u.id });
      }
    }
    return colabs
      .filter(participaSst)
      .filter((c) => escopoEfetivo === "TODOS" || (escopoEfetivo === "CIPA" ? membrosCipa.has(c.id) : !!(c.funcao?.id && funcoesExigem.has(c.funcao.id))))
      .map((c) => {
        const u = ultima.get(c.id) ?? null;
        let situacao: Situacao = "NUNCA";
        let dias: number | null = null;
        if (u) {
          situacao = "EM_DIA";
          if (u.validade) {
            dias = Math.round((new Date(u.validade).getTime() - hoje.getTime()) / 86_400_000);
            situacao = dias < 0 ? "VENCIDO" : dias <= JANELA_DIAS ? "VENCE" : "EM_DIA";
          }
        }
        return { c, u, situacao, dias, exige: ehCipa ? membrosCipa.has(c.id) : !!(c.funcao?.id && funcoesExigem.has(c.funcao.id)) };
      })
      .sort((a, b) => {
        const ordem: Record<Situacao, number> = { NUNCA: 0, VENCIDO: 1, VENCE: 2, EM_DIA: 3 };
        return ordem[a.situacao] - ordem[b.situacao] || a.c.nome.localeCompare(b.c.nome, "pt-BR");
      });
  }, [tipoId, turmas, colabs, funcoesExigem, escopoEfetivo, membrosCipa, ehCipa]);

  const cont = useMemo(() => ({
    FALTA: linhas.filter((l) => l.situacao === "NUNCA" || l.situacao === "VENCIDO").length,
    VENCE: linhas.filter((l) => l.situacao === "VENCE").length,
    EM_DIA: linhas.filter((l) => l.situacao === "EM_DIA").length,
    TODOS: linhas.length,
  }), [linhas]);

  const q = busca.trim().toLowerCase();
  const visiveis = linhas.filter((l) =>
    (filtro === "TODOS" || (filtro === "FALTA" ? l.situacao === "NUNCA" || l.situacao === "VENCIDO" : l.situacao === filtro))
    && (!q || l.c.nome.toLowerCase().includes(q) || (l.c.funcao?.nome ?? "").toLowerCase().includes(q)));
  const todosMarcados = visiveis.length > 0 && visiveis.every((l) => sel.has(l.c.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-border">
        <SelectMenu value={tipoId} onChange={setTipoId} className="w-80" placeholder="Escolha o treinamento…"
          options={ativos.map((t) => ({ value: t.id, label: t.norma ? `${t.nome} (${t.norma})` : t.nome }))} />
        <div className="flex rounded-lg border border-border overflow-hidden text-sm" title={semVinculo ? "Nenhuma função exige este treinamento — mostrando todos os colaboradores" : undefined}>
          {([["FUNCAO", ehCipa ? "Membros da CIPA" : "Funções que exigem"], ["TODOS", "Todos os colaboradores"]] as const).map(([k, l]) => (
            <button key={k} disabled={semVinculo} onClick={() => setEscopo(k)}
              className={cn("px-3 py-1.5 disabled:cursor-not-allowed", (k === "FUNCAO" ? escopoEfetivo !== "TODOS" : escopoEfetivo === "TODOS") ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}>{l}</button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Colaborador ou função…" className="pl-8 h-9 w-56" autoComplete="off" />
        </div>
        <div className="flex-1" />
        <Button size="sm" className="gap-1.5" disabled={!tipoId || sel.size === 0} onClick={() => onCriarTurma(tipoId, Array.from(sel))}>
          <GraduationCap className="w-4 h-4" /> Criar turma{sel.size ? ` com ${sel.size}` : ""}
        </Button>
      </div>

      {tipo && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-border text-sm">
          {([["FALTA", "Falta fazer", "text-danger"], ["VENCE", `Vence em até ${JANELA_DIAS} dias`, "text-warning"], ["EM_DIA", "Em dia", "text-success"], ["TODOS", "Todos", "text-foreground"]] as const).map(([k, l, cor]) => (
            <button key={k} onClick={() => setFiltro(k)}
              className={cn("px-3 py-1 rounded-full border text-xs", filtro === k ? "border-info bg-info/10 text-info font-medium" : "border-border text-muted-foreground hover:bg-muted")}>
              {l} <span className={cn("font-semibold tabular-nums", filtro === k ? "" : cor)}>{cont[k]}</span>
            </button>
          ))}
          <span className="text-xs text-muted-foreground ml-auto">
            {tipo.validadeMeses ? `Validade: ${tipo.validadeMeses} meses` : "Sem reciclagem (vale uma vez)"}
            {semVinculo && " · nenhuma função exige este treinamento"}
            {escopoEfetivo === "CIPA" && (membrosCipa.size ? ` · ${membrosCipa.size} membro(s) do mandato vigente` : " · nenhum mandato vigente da CIPA")}
          </span>
        </div>
      )}

      {!tipoId ? <p className="px-4 py-8 text-sm text-muted-foreground text-center">Escolha um treinamento.</p>
        : visiveis.length === 0 ? <p className="px-4 py-8 text-sm text-muted-foreground text-center">{filtro === "FALTA" ? "Ninguém falta fazer este treinamento." : "Nenhum colaborador nesta situação."}</p>
        : (
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr>
              <th className="w-10 px-4 py-2"><input type="checkbox" checked={todosMarcados} onChange={() => setSel(todosMarcados ? new Set() : new Set(visiveis.map((l) => l.c.id)))} aria-label="Selecionar todos" /></th>
              <th className="text-left px-3 py-2 font-semibold">Colaborador</th>
              <th className="text-left px-3 py-2 font-semibold">Função</th>
              <th className="text-left px-3 py-2 font-semibold">Situação</th>
              <th className="text-left px-3 py-2 font-semibold">Último treinamento</th>
              <th className="text-left px-3 py-2 font-semibold">Validade</th>
            </tr></thead>
            <tbody>{visiveis.map((l) => (
              <tr key={l.c.id} className={cn("border-t border-border/60 cursor-pointer hover:bg-muted/40", sel.has(l.c.id) && "bg-info/5")} onClick={(e) => { if ((e.target as HTMLElement).closest("a, input")) return; toggle(l.c.id); }}>
                <td className="px-4 py-2"><input type="checkbox" checked={sel.has(l.c.id)} onChange={() => toggle(l.c.id)} aria-label={`Selecionar ${l.c.nome}`} /></td>
                <td className="px-3 py-2"><Link href={`/sst/colaboradores/${l.c.id}`} className="text-foreground hover:text-info">{l.c.nome}</Link></td>
                <td className="px-3 py-2 text-muted-foreground">{l.c.funcao?.nome ?? "—"}{ehCipa && membrosCipa.has(l.c.id) && <span className="ml-1.5 text-[11px] text-info">CIPA · {membrosCipa.get(l.c.id)}</span>}{escopoEfetivo === "TODOS" && !semVinculo && !l.exige && <span className="ml-1.5 text-[11px] text-muted-foreground/70">({ehCipa ? "não é membro" : "não exige"})</span>}</td>
                <td className="px-3 py-2"><span className={cn("inline-flex px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap", SIT[l.situacao].cls)}>{l.situacao === "VENCE" && l.dias != null ? `Vence em ${l.dias} dia(s)` : SIT[l.situacao].label}</span></td>
                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{l.u ? fmtData(l.u.data) : "—"}</td>
                <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{l.u?.validade ? fmtData(l.u.validade) : l.u ? "sem validade" : "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
    </div>
  );
}
