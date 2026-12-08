"use client";

// Relatórios da Manutenção no período (OS concluídas): custo por ativo / centro de
// custo / tipo / equipe, Pareto de falhas (sintoma × causa) e horas por executante.
// Backlogs (por ativo / por executante) são a situação de AGORA, fora do período;
// o por executante envia o link pessoal "Minhas OS" de cada mecânico por WhatsApp.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import FiltroPeriodo from "@/components/shared/FiltroPeriodo";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Check, Copy, Loader2, MessageCircle } from "lucide-react";
import { brl, fmtHoras } from "@/components/manutencao/comum";
import { linkWhatsapp, telefoneValido } from "@/lib/manutencao/whatsapp";
import type { BacklogExecutante } from "@/lib/manutencao/backlog-executante";

type Linha = { chave: string; rotulo: string; os: number; maoObra: number; material: number; terceiros: number; total: number; link?: string };
type Dados = {
  totalOs: number; total: number; porAtivo: Linha[]; porCentro: Linha[]; porTipo: Linha[]; porEquipe: Linha[];
  pareto: { sintoma: string; causa: string; ocorrencias: number; acumulado: number }[]; totalFalhas: number;
  produtividade: { nome: string; horas: number; os: number; ocupacao: number }[];
};

const ABAS = [
  { id: "ativo", label: "Custo por ativo" },
  { id: "centro", label: "Por centro de custo" },
  { id: "tipo", label: "Por tipo" },
  { id: "equipe", label: "Por equipe" },
  { id: "pareto", label: "Pareto de falhas" },
  { id: "produtividade", label: "Horas por executante" },
  { id: "backlog", label: "Backlog por ativo" },
  { id: "backlog-exec", label: "Backlog por executante" },
];

const iso = (d: Date) => d.toLocaleDateString("sv-SE");

export default function RelatoriosManutencaoPage() {
  useTabTitle("Manutenção — Relatórios");
  const [aba, setAba] = usePersistedState<string>("pcm:rel:aba", "ativo");
  const [de, setDe] = usePersistedState<string>("pcm:rel:de", iso(new Date(Date.now() - 90 * 86_400_000)));
  const [ate, setAte] = usePersistedState<string>("pcm:rel:ate", iso(new Date()));
  const [d, setD] = useState<Dados | null>(null);
  const [loading, setLoading] = useState(true); const [erro, setErro] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setErro("");
    const r = await fetch(`/api/pcm/relatorios?de=${de}&ate=${ate}`).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setErro(j?.error || "Erro ao carregar."); setLoading(false); return; }
    setD(j.data); setLoading(false);
  }, [de, ate]);
  useEffect(() => { load(); }, [load]);

  // Backlog: OS em aberto agora, agrupadas por ativo (independe do período).
  type OsAberta = { id: string; numero: string; status: string; prioridade: string; descricao: string; prazo: string | null; programadaPara: string | null; createdAt: string; localTexto: string | null; ativo: { id: string; tag: string; nome: string } | null };
  const [abertas, setAbertas] = useState<OsAberta[] | null>(null);
  useEffect(() => {
    if (aba !== "backlog" || abertas) return;
    fetch("/api/pcm/os?situacao=abertas").then((r) => r.json()).then((j) => setAbertas(j.data ?? [])).catch(() => setAbertas([]));
  }, [aba, abertas]);
  const backlog = (() => {
    if (!abertas) return [];
    const hoje = new Date(new Date().toDateString()).getTime();
    const m = new Map<string, { rotulo: string; os: OsAberta[]; atrasadas: number; maisAntiga: number }>();
    for (const o of abertas) {
      const k = o.ativo?.id ?? "-";
      const g = m.get(k) ?? { rotulo: o.ativo ? `${o.ativo.tag} — ${o.ativo.nome}` : "(sem ativo)", os: [], atrasadas: 0, maisAntiga: Infinity };
      g.os.push(o);
      const venc = o.prazo ?? o.programadaPara;
      if (venc && new Date(venc).getTime() < hoje) g.atrasadas++;
      g.maisAntiga = Math.min(g.maisAntiga, new Date(o.createdAt).getTime());
      m.set(k, g);
    }
    return Array.from(m.entries()).map(([k, g]) => ({ chave: k, ...g, dias: Math.floor((Date.now() - g.maisAntiga) / 86_400_000) })).sort((a, b) => b.os.length - a.os.length || b.dias - a.dias);
  })();

  const linhas = d ? ({ ativo: d.porAtivo, centro: d.porCentro, tipo: d.porTipo, equipe: d.porEquipe } as Record<string, Linha[]>)[aba] : undefined;

  return (
    <div>
      <PageHeader title="Relatórios da Manutenção" subtitle="OS concluídas no período" breadcrumbs={[{ label: "Manutenção", href: "/pcm" }, { label: "Relatórios" }]} />
      <div className="px-8 pb-10 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <FiltroPeriodo rotulo="Concluídas" obrigatorio de={de} ate={ate} onChange={(d, a) => { setDe(d); setAte(a); }} />
          {d && <p className="text-sm text-muted-foreground">{d.totalOs} OS · <b className="text-foreground">{brl(d.total)}</b></p>}
        </div>
        <div className="flex flex-wrap gap-1 border-b border-border">
          {ABAS.map((a) => <button key={a.id} onClick={() => setAba(a.id)} className={cn("text-sm px-3 py-2 -mb-px border-b-2", aba === a.id ? "border-info text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{a.label}</button>)}
        </div>
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {loading || !d ? <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : (
          <div className="bg-card border border-border rounded-xl overflow-x-auto">
            {linhas && (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2">{ABAS.find((a) => a.id === aba)?.label.replace(/^(Custo )?[Pp]or /, "")}</th><th className="text-right px-3 py-2">OS</th><th className="text-right px-3 py-2">Mão de obra</th><th className="text-right px-3 py-2">Material</th><th className="text-right px-3 py-2">Terceiros</th><th className="text-right px-3 py-2">Total</th><th className="text-left px-4 py-2 w-48">% do período</th></tr></thead>
                <tbody>{linhas.map((l) => (
                  <tr key={l.chave} className="border-t border-border/60">
                    <td className="px-4 py-1.5">{l.link ? <Link href={l.link} className="hover:underline">{l.rotulo}</Link> : l.rotulo}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{l.os}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{brl(l.maoObra)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{brl(l.material)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{brl(l.terceiros)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums font-medium">{brl(l.total)}</td>
                    <td className="px-4 py-1.5"><Barra v={d.total ? l.total / d.total : 0} /></td>
                  </tr>
                ))}
                {linhas.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">Nenhuma OS concluída no período.</td></tr>}</tbody>
              </table>
            )}
            {aba === "pareto" && (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2">Sintoma (defeito)</th><th className="text-left px-3 py-2">Causa</th><th className="text-right px-3 py-2">Ocorrências</th><th className="text-left px-4 py-2 w-48">Acumulado</th></tr></thead>
                <tbody>{d.pareto.map((p, i) => (
                  <tr key={i} className={cn("border-t border-border/60", p.acumulado - p.ocorrencias / (d.totalFalhas || 1) < 0.8 && "bg-warning/5")}>
                    <td className="px-4 py-1.5">{p.sintoma}</td><td className="px-3 py-1.5 text-muted-foreground">{p.causa}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{p.ocorrencias}</td>
                    <td className="px-4 py-1.5"><Barra v={p.acumulado} /></td>
                  </tr>
                ))}
                {d.pareto.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">Nenhuma falha registrada no período.</td></tr>}</tbody>
                {d.pareto.length > 0 && <tfoot><tr><td colSpan={4} className="px-4 py-2 text-[11px] text-muted-foreground">{d.totalFalhas} falhas no período. Destacadas: as combinações que somam os primeiros 80%.</td></tr></tfoot>}
              </table>
            )}
            {aba === "backlog" && (
              !abertas ? <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2">Ativo</th><th className="text-right px-3 py-2">OS abertas</th><th className="text-right px-3 py-2">Atrasadas</th><th className="text-right px-3 py-2">Mais antiga</th><th className="text-left px-4 py-2">OS</th></tr></thead>
                <tbody>{backlog.map((g) => (
                  <tr key={g.chave} className="border-t border-border/60 align-top">
                    <td className="px-4 py-1.5">{g.rotulo}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{g.os.length}</td>
                    <td className={cn("px-3 py-1.5 text-right tabular-nums", g.atrasadas && "text-danger font-medium")}>{g.atrasadas || "—"}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{g.dias} d</td>
                    <td className="px-4 py-1.5 text-xs"><div className="flex flex-wrap gap-1">{g.os.map((o) => <Link key={o.id} href={`/pcm/os?os=${o.id}`} className="rounded border border-border px-1.5 py-0.5 hover:bg-muted" title={o.descricao}>{o.numero}</Link>)}</div></td>
                  </tr>
                ))}
                {backlog.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">Nenhuma OS em aberto.</td></tr>}</tbody>
                <tfoot><tr><td colSpan={5} className="px-4 py-2 text-[11px] text-muted-foreground">Situação de agora (não depende do período). {abertas.length} OS em aberto.</td></tr></tfoot>
              </table>)
            )}
            {aba === "backlog-exec" && <BacklogPorExecutante />}
            {aba === "produtividade" && (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2">Executante</th><th className="text-right px-3 py-2">OS</th><th className="text-right px-3 py-2">Horas apontadas</th><th className="text-left px-4 py-2 w-48">Ocupação (44 h/sem.)</th></tr></thead>
                <tbody>{d.produtividade.map((p) => (
                  <tr key={p.nome} className="border-t border-border/60">
                    <td className="px-4 py-1.5">{p.nome}</td><td className="px-3 py-1.5 text-right tabular-nums">{p.os}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtHoras(p.horas)}</td>
                    <td className="px-4 py-1.5"><Barra v={Math.min(1, p.ocupacao)} rotulo={`${Math.round(p.ocupacao * 100)}%`} /></td>
                  </tr>
                ))}
                {d.produtividade.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">Nenhum apontamento no período.</td></tr>}</tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Backlog por executante: OS abertas agora por pessoa (responsável, equipe ou quem
// apontou) + envio do link pessoal "Minhas OS" por WhatsApp.
function BacklogPorExecutante() {
  const [dados, setDados] = useState<{ executantes: BacklogExecutante[]; semExecutante: number; totalAbertas: number } | null>(null);
  const [erro, setErro] = useState("");
  const [copiado, setCopiado] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/pcm/backlog-executante").then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j?.error || "Erro ao carregar."); return; }
      setDados(j.data);
    }).catch(() => setErro("Erro ao carregar."));
  }, []);
  const urlDe = (e: BacklogExecutante) => `${window.location.origin}${e.link}`;
  const mensagem = (e: BacklogExecutante) => {
    const nome = e.nome.split(/\s+/)[0];
    const primeiro = nome.charAt(0) + nome.slice(1).toLowerCase();
    return `Olá, ${primeiro}! Suas ordens de serviço da Manutenção ficam neste link — salve nos favoritos. Por ele você aponta as horas, responde o checklist e encerra a OS:\n${urlDe(e)}`;
  };
  async function copiar(e: BacklogExecutante) {
    await navigator.clipboard.writeText(urlDe(e)).catch(() => null);
    setCopiado(e.colaboradorId); setTimeout(() => setCopiado(null), 1500);
  }
  if (erro) return <p className="px-4 py-8 text-sm text-danger">{erro}</p>;
  if (!dados) return <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-muted text-xs text-muted-foreground"><tr>
        <th className="text-left px-4 py-2">Executante</th><th className="text-right px-3 py-2" title="Responsável ou já apontou horas">Atribuídas</th>
        <th className="text-right px-3 py-2" title="Só pela equipe da OS">Da equipe</th><th className="text-right px-3 py-2">Vencidas</th>
        <th className="text-right px-3 py-2">Em execução</th><th className="text-right px-3 py-2">Mais antiga</th>
        <th className="text-left px-4 py-2">OS</th><th className="text-right px-4 py-2">Link pessoal</th>
      </tr></thead>
      <tbody>{dados.executantes.map((e) => (
        <tr key={e.colaboradorId} className="border-t border-border/60 align-top">
          <td className="px-4 py-1.5">{e.nome}{e.emergencias > 0 && <span className="ml-1.5 rounded bg-danger/15 text-danger px-1.5 py-0.5 text-[10px] font-medium">{e.emergencias} emergência{e.emergencias > 1 ? "s" : ""}</span>}</td>
          <td className="px-3 py-1.5 text-right tabular-nums">{e.atribuidas || "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{e.daEquipe || "—"}</td>
          <td className={cn("px-3 py-1.5 text-right tabular-nums", e.vencidas && "text-danger font-medium")}>{e.vencidas || "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums">{e.emExecucao || "—"}</td>
          <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{e.maisAntigaDias} d</td>
          <td className="px-4 py-1.5 text-xs"><div className="flex flex-wrap gap-1">{e.os.map((o) => (
            <Link key={o.id} href={`/pcm/os?os=${o.id}`} title={`${o.titulo}${o.vinculo === "EQUIPE" ? " · pela equipe" : ""}`}
              className={cn("rounded border px-1.5 py-0.5 hover:bg-muted", o.vencida ? "border-danger/50 text-danger" : "border-border", o.vinculo === "EQUIPE" && "border-dashed")}>{o.numero}</Link>
          ))}</div></td>
          <td className="px-4 py-1.5">
            <div className="flex justify-end gap-1">
              {telefoneValido(e.telefone) ? (
                <a href={linkWhatsapp(e.telefone!, mensagem(e))} target="_blank" rel="noopener noreferrer" data-sem-popup
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"><MessageCircle className="w-3.5 h-3.5 text-success" /> WhatsApp</a>
              ) : (
                <span className="text-[11px] text-muted-foreground px-1 py-1" title="Cadastre o celular do colaborador para enviar pelo WhatsApp">sem celular</span>
              )}
              <button type="button" onClick={() => copiar(e)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted">
                {copiado === e.colaboradorId ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />} Copiar
              </button>
            </div>
          </td>
        </tr>
      ))}
      {dados.executantes.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">Nenhuma OS em aberto com executante.</td></tr>}</tbody>
      <tfoot><tr><td colSpan={8} className="px-4 py-2 text-[11px] text-muted-foreground">
        Situação de agora (não depende do período). {dados.totalAbertas} OS em aberto{dados.semExecutante > 0 && <> · <b className="text-warning">{dados.semExecutante} sem responsável nem equipe</b> (não aparecem para ninguém)</>}.
        Borda tracejada = só pela equipe. O link pessoal mostra ao mecânico as OS dele (A fazer / Feitas) e abre cada uma já identificado.
      </td></tr></tfoot>
    </table>
  );
}

function Barra({ v, rotulo }: { v: number; rotulo?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full bg-info" style={{ width: `${Math.max(0, Math.min(100, v * 100))}%` }} /></div>
      <span className="text-[11px] text-muted-foreground tabular-nums w-10 text-right">{rotulo ?? `${Math.round(v * 100)}%`}</span>
    </div>
  );
}
