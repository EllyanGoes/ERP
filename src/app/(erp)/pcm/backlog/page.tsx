"use client";

// Processo de BACKLOG do PCM — o trabalho por executar (OS abertas, programadas,
// em execução, pausadas e aguardando) medido contra a capacidade da equipe.
//   • Backlog em semanas = horas restantes (estimada − apontada) ÷ capacidade
//     semanal (executantes × h/semana). Referência de PCM: 2 a 4 semanas é saudável;
//     abaixo de 2 sobra gente, acima de 4 o trabalho acumula.
//   • Quadro: uma coluna por executante (responsável + executantes da OS) + "Sem
//     executante". A OS com 2+ executantes aparece em cada coluna (horas divididas).
//     Arrastar troca o executante daquela coluna; com Shift ADICIONA mais um.
//     Cada coluna envia o link pessoal "Minhas OS".
//   • Lista: a fila inteira, ordenada por urgência, com atribuição e programação na linha.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, Check, Clock, Copy, Kanban, List, Loader2, MessageCircle, PauseCircle, Plus, Search, Timer, UserX, X,
} from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";
import SeletorVisao, { type OpcaoVisao } from "@/components/shared/SeletorVisao";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import AcessoAppMecanico from "@/components/manutencao/AcessoAppMecanico";
import { linkWhatsapp, telefoneValido } from "@/lib/manutencao/whatsapp";
import type { ExecutanteBacklog, OSBacklog } from "@/lib/manutencao/backlog-executante";

type Visao = "quadro" | "lista";
const VISOES: readonly OpcaoVisao<Visao>[] = [
  { key: "quadro", label: "Quadro por executante", icon: Kanban },
  { key: "lista", label: "Lista", icon: List },
];
const SEM = "__sem__";
const ORDEM_PRIORIDADE: Record<string, number> = { EMERGENCIA: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 };
const PRIORIDADE: Record<string, { label: string; dot: string }> = {
  EMERGENCIA: { label: "Emergência", dot: "bg-danger" },
  ALTA: { label: "Alta", dot: "bg-orange-500" },
  MEDIA: { label: "Média", dot: "bg-warning" },
  BAIXA: { label: "Baixa", dot: "bg-success" },
};
const TZ = "America/Sao_Paulo";
const fmtDia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
const fmtH = (h: number) => `${h.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
/** Horas que ainda faltam na OS (estimada − apontada); sem estimativa = null. */
const restante = (o: OSBacklog) => (o.horasEstimadas == null ? null : Math.max(0, o.horasEstimadas - o.horasApontadas));
/** Pessoas na OS (responsável primeiro). */
const pessoas = (o: OSBacklog) => [o.responsavelId, ...o.executantesIds].filter((x): x is string => !!x);
const idadeDias = (o: OSBacklog) => Math.floor((Date.now() - new Date(o.criadaEm).getTime()) / 86_400_000);

function urgencia(a: OSBacklog, b: OSBacklog): number {
  return Number(b.prioridade === "EMERGENCIA") - Number(a.prioridade === "EMERGENCIA")
    || Number(b.vencida) - Number(a.vencida)
    || Number(a.bloqueada) - Number(b.bloqueada)
    || (ORDEM_PRIORIDADE[a.prioridade] ?? 9) - (ORDEM_PRIORIDADE[b.prioridade] ?? 9)
    || (a.prazo ?? a.programadaPara ?? "9").localeCompare(b.prazo ?? b.programadaPara ?? "9")
    || a.criadaEm.localeCompare(b.criadaEm);
}

/** Semanas de backlog → cor (2–4 saudável). */
function corSemanas(s: number | null): string {
  if (s == null) return "text-muted-foreground";
  if (s > 4) return "text-danger";
  if (s < 2) return "text-info";
  return "text-success";
}

export default function BacklogPCMPage() {
  useTabTitle("PCM — Backlog");
  const [visao, setVisao] = usePersistedState<Visao>("pcm:backlog:visao", "quadro");
  const [hSemana, setHSemana] = usePersistedState<number>("pcm:backlog:hsemana", 44);
  const [extras, setExtras] = usePersistedState<string[]>("pcm:backlog:extras", []);
  const [q, setQ] = usePersistedState<string>("pcm:backlog:q", "");
  const [soVencidas, setSoVencidas] = usePersistedState<boolean>("pcm:backlog:vencidas", false);

  const [os, setOs] = useState<OSBacklog[] | null>(null);
  const [execs, setExecs] = useState<ExecutanteBacklog[]>([]);
  const [colaboradores, setColaboradores] = useState<{ id: string; nome: string; telefone: string | null }[]>([]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState<string | null>(null);
  const [adicionando, setAdicionando] = useState(false);
  const [arrastando, setArrastando] = useState<{ id: string; de: string } | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro("");
    const r = await fetch("/api/pcm/backlog").catch(() => null);
    const j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setErro(j?.error || "Erro ao carregar o backlog."); setOs([]); return; }
    setOs(j.data.os); setExecs(j.data.executantes);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    fetch("/api/pcm/lookups").then((r) => r.json()).then((j) => setColaboradores(j.data?.colaboradores ?? [])).catch(() => {});
  }, []);

  const nomeDe = useCallback((id: string) => execs.find((e) => e.id === id)?.nome ?? colaboradores.find((c) => c.id === id)?.nome ?? "—", [execs, colaboradores]);

  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (os ?? []).filter((o) => (!soVencidas || o.vencida)
      && (!t || [o.numero, o.titulo, o.ativo ?? "", o.tipoNome, ...pessoas(o).map(nomeDe)].some((x) => x.toLowerCase().includes(t))))
      .sort(urgencia);
  }, [os, q, soVencidas, nomeDe]);

  // Colunas: quem é responsável de alguma OS + adicionados à mão (persistidos).
  const colunas = useMemo(() => {
    const ids = new Set<string>(extras);
    for (const o of os ?? []) for (const p of pessoas(o)) ids.add(p);
    return Array.from(ids).sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), "pt-BR"));
  }, [os, extras, nomeDe]);

  const kpi = useMemo(() => {
    const todas = os ?? [];
    const horas = todas.reduce((s, o) => s + (restante(o) ?? 0), 0);
    const capacidade = colunas.length * hSemana;
    return {
      total: todas.length,
      horas,
      semEstimativa: todas.filter((o) => o.horasEstimadas == null).length,
      capacidade,
      semanas: capacidade > 0 ? horas / capacidade : null,
      vencidas: todas.filter((o) => o.vencida).length,
      semExecutante: todas.filter((o) => pessoas(o).length === 0).length,
      bloqueadas: todas.filter((o) => o.bloqueada).length,
    };
  }, [os, colunas.length, hSemana]);

  async function atualizar(id: string, corpo: Record<string, unknown>) {
    const antes = os;
    setOs((l) => (l ?? []).map((o) => (o.id === id ? { ...o, ...corpo } as OSBacklog : o)));
    setSalvando(id); setErro("");
    const r = await fetch(`/api/pcm/os/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }).catch(() => null);
    setSalvando(null);
    if (!r?.ok) {
      const j = await r?.json().catch(() => ({}));
      setErro(j?.error || "Não foi possível salvar."); setOs(antes);
      return;
    }
    if ("programadaPara" in corpo || "prazo" in corpo || "responsavelId" in corpo) carregar(); // recalcula "vencida" / executantes
  }

  /** Solta o cartão: troca quem estava na coluna de origem pelo da coluna de destino
   *  (Shift = adiciona sem tirar ninguém). Em "Sem executante" tira a pessoa de origem. */
  function soltar(coluna: string, adicionar: boolean) {
    const a = arrastando;
    setArrastando(null); setSobre(null);
    if (!a || a.de === coluna) return;
    const o = os?.find((x) => x.id === a.id);
    if (!o) return;
    const atual = pessoas(o);
    let nova: string[];
    if (coluna === SEM) nova = atual.filter((p) => p !== a.de);
    else if (atual.includes(coluna)) nova = adicionar ? atual : atual.filter((p) => p !== a.de);
    else if (adicionar || a.de === SEM) nova = [...atual, coluna];
    else nova = atual.map((p) => (p === a.de ? coluna : p));
    if (nova.join() === atual.join()) return;
    atualizar(o.id, { responsavelId: nova[0] ?? null, executantesIds: nova.slice(1) });
  }

  const opcoesColab = useMemo(() => colaboradores.map((c) => ({ value: c.id, label: c.nome })), [colaboradores]);

  return (
    <div>
      <PageHeader title="Backlog" subtitle="Trabalho por executar × capacidade da equipe — atribua, programe e envie a cada um as OS dele"
        breadcrumbs={[{ label: "PCM", href: "/pcm" }, { label: "Backlog" }]} />
      <div className="px-8 pb-10 space-y-4">
        {/* KPIs em uma linha */}
        <div className="flex flex-wrap items-stretch gap-2">
          <Kpi rotulo="OS no backlog" valor={String(kpi.total)} extra={kpi.bloqueadas ? `${kpi.bloqueadas} aguardando material/terceiro` : undefined} />
          <Kpi rotulo="Horas restantes" valor={fmtH(kpi.horas)} extra={kpi.semEstimativa ? `${kpi.semEstimativa} OS sem estimativa` : "todas estimadas"} alerta={kpi.semEstimativa > 0} />
          <div className="rounded-xl border border-border bg-card px-3.5 py-2 min-w-[11rem]">
            <p className="text-[11px] text-muted-foreground">Capacidade semanal</p>
            <p className="text-lg font-semibold text-foreground tabular-nums leading-tight">{fmtH(kpi.capacidade)}</p>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              {colunas.length} executante{colunas.length === 1 ? "" : "s"} ×
              <input type="number" min={1} max={80} value={hSemana} onChange={(e) => setHSemana(Math.max(1, Math.min(80, Number(e.target.value) || 44)))}
                className="w-10 rounded border border-border bg-background px-1 text-[11px] text-foreground tabular-nums" aria-label="Horas por semana de cada executante" /> h/sem.
            </p>
          </div>
          <Kpi rotulo="Backlog" valor={kpi.semanas == null ? "—" : `${kpi.semanas.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} sem.`}
            extra="saudável: 2 a 4 semanas" cor={corSemanas(kpi.semanas)} />
          <Kpi rotulo="Vencidas" valor={String(kpi.vencidas)} cor={kpi.vencidas ? "text-danger" : undefined} onClick={() => setSoVencidas(!soVencidas)} ativo={soVencidas} />
          <Kpi rotulo="Sem executante" valor={String(kpi.semExecutante)} cor={kpi.semExecutante ? "text-warning" : undefined} extra="arraste para alguém" />
        </div>

        {/* Barra */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 h-9 w-72">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar OS, ativo, executante…" className="flex-1 min-w-0 bg-transparent text-sm focus:outline-none" />
            {q && <button type="button" onClick={() => setQ("")} aria-label="Limpar"><X className="w-3.5 h-3.5 text-muted-foreground" /></button>}
          </label>
          {soVencidas && (
            <button type="button" onClick={() => setSoVencidas(false)} className="inline-flex items-center gap-1 rounded-full bg-danger/10 text-danger px-2.5 h-7 text-xs font-medium">
              Só vencidas <X className="w-3 h-3" />
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {visao === "quadro" && (
              adicionando ? (
                <div className="w-64">
                  <ComboboxWithCreate options={opcoesColab} value="" placeholder="Escolha o colaborador" disabledValues={colunas}
                    onChange={(v) => { if (v) setExtras(Array.from(new Set([...extras, v]))); setAdicionando(false); }} />
                </div>
              ) : (
                <button type="button" onClick={() => setAdicionando(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 h-9 text-sm hover:bg-muted">
                  <Plus className="w-4 h-4" /> Executante
                </button>
              )
            )}
            <SeletorVisao opcoes={VISOES} valor={visao} onChange={setVisao} />
          </div>
        </div>

        {erro && <p className="text-sm text-danger">{erro}</p>}

        {!os ? (
          <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : visao === "quadro" ? (
          <div className="flex gap-3 overflow-x-auto pb-3 items-start">
            {[SEM, ...colunas].map((col) => {
              const itens = filtradas.filter((o) => (col === SEM ? pessoas(o).length === 0 : pessoas(o).includes(col)));
              // OS com vários executantes: as horas restantes se dividem entre eles.
              const horas = itens.reduce((s, o) => s + (restante(o) ?? 0) / Math.max(1, pessoas(o).length), 0);
              const semanas = col === SEM ? null : horas / hSemana;
              const exec = execs.find((e) => e.id === col);
              const manual = col !== SEM && extras.includes(col) && !(os ?? []).some((o) => pessoas(o).includes(col));
              return (
                <section key={col}
                  onDragOver={(e) => { if (arrastando) { e.preventDefault(); setSobre(col); } }}
                  onDragLeave={() => setSobre((s) => (s === col ? null : s))}
                  onDrop={(e) => { e.preventDefault(); soltar(col, e.shiftKey); }}
                  className={cn("w-72 shrink-0 rounded-xl border bg-muted/40 flex flex-col max-h-[calc(100vh-17rem)]",
                    sobre === col ? "border-info ring-2 ring-info/30" : "border-border", col === SEM && itens.length > 0 && "border-warning/50 bg-warning/5")}>
                  <header className="px-3 pt-2.5 pb-2 border-b border-border/70 space-y-1">
                    <div className="flex items-center gap-1.5">
                      {col === SEM ? <UserX className="w-4 h-4 text-warning" /> : null}
                      <p className="text-sm font-semibold text-foreground truncate flex-1" title={col === SEM ? undefined : nomeDe(col)}>{col === SEM ? "Sem executante" : nomeDe(col)}</p>
                      <span className="rounded-full bg-background px-2 py-0.5 text-[11px] tabular-nums text-foreground">{itens.length}</span>
                      {manual && (
                        <button type="button" title="Tirar coluna" onClick={() => setExtras(extras.filter((x) => x !== col))} className="text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{fmtH(horas)}</span>
                      {semanas != null && <span className={cn("font-medium", corSemanas(semanas))}>{semanas.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} sem.</span>}
                      {col !== SEM && <span className="ml-auto"><EnviarLink colaboradorId={col} exec={exec} nome={nomeDe(col)} /></span>}
                    </div>
                  </header>
                  <div className="p-2 space-y-2 overflow-y-auto min-h-[4rem]">
                    {itens.map((o) => (
                      <Cartao key={o.id} o={o} salvando={salvando === o.id} outros={pessoas(o).filter((p) => p !== col).map(nomeDe)}
                        onDragStart={() => setArrastando({ id: o.id, de: col })} onDragEnd={() => { setArrastando(null); setSobre(null); }} />
                    ))}
                    {itens.length === 0 && <p className="text-[11px] text-muted-foreground text-center py-4">{col === SEM ? "Tudo atribuído." : "Arraste OS para cá."}</p>}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-3 py-2">OS</th><th className="text-left px-3 py-2">Prioridade</th><th className="text-left px-3 py-2">Serviço / ativo</th>
                <th className="text-left px-3 py-2">Status</th><th className="text-left px-3 py-2 w-48">Programada</th><th className="text-right px-3 py-2">Est.</th>
                <th className="text-right px-3 py-2">Restam</th><th className="text-right px-3 py-2">Idade</th><th className="text-left px-3 py-2 w-56">Executante</th>
              </tr></thead>
              <tbody>{filtradas.map((o) => {
                const pr = PRIORIDADE[o.prioridade] ?? { label: o.prioridade, dot: "bg-muted-foreground" };
                const r = restante(o);
                return (
                  <tr key={o.id} className={cn("border-t border-border/60", o.vencida && "bg-danger/5")}>
                    <td className="px-3 py-1.5 whitespace-nowrap"><Link href={`/pcm/os?os=${o.id}`} className="font-mono text-xs hover:underline">{o.numero}</Link> <span className="text-[11px] text-muted-foreground">{o.tipoSigla}</span></td>
                    <td className="px-3 py-1.5 whitespace-nowrap"><span className="inline-flex items-center gap-1.5 text-xs"><span className={cn("w-2 h-2 rounded-full", pr.dot)} />{pr.label}</span></td>
                    <td className="px-3 py-1.5 max-w-[24rem]"><p className="truncate" title={o.titulo}>{o.titulo}</p>{o.ativo && <p className="text-[11px] text-muted-foreground truncate">{o.ativo}</p>}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-xs">
                      <span className={cn(o.bloqueada && "text-warning")}>{o.statusLabel}</span>
                      {o.emAndamento && <Timer className="inline w-3.5 h-3.5 ml-1 text-success" />}
                      {o.vencida && <span className="block text-[11px] text-danger font-medium">vencida {fmtDia((o.prazo ?? o.programadaPara)!)}</span>}
                    </td>
                    <td className="px-3 py-1.5">
                      <DatePicker value={o.programadaPara ? new Date(o.programadaPara).toLocaleDateString("en-CA", { timeZone: TZ }) : ""} className="w-40" triggerClassName="h-8"
                        onChange={(v) => atualizar(o.id, { programadaPara: v ? new Date(`${v}T08:00:00-03:00`).toISOString() : null })} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{o.horasEstimadas != null ? fmtH(o.horasEstimadas) : <span className="text-warning">—</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r != null ? fmtH(r) : "—"}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{idadeDias(o)} d</td>
                    <td className="px-3 py-1.5">
                      <ComboboxWithCreate options={opcoesColab} value={o.responsavelId ?? ""} allowNone noneLabel="Sem executante" placeholder="Atribuir…" triggerClassName="h-8"
                        onChange={(v) => atualizar(o.id, { responsavelId: v || null })} />
                      {o.executantesIds.length > 0 && <p className="text-[11px] text-info mt-0.5 truncate" title={o.executantesIds.map(nomeDe).join(", ")}>+ {o.executantesIds.map((p) => nomeDe(p).split(" ")[0]).join(", ")}</p>}
                    </td>
                  </tr>
                );
              })}
              {filtradas.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">{q || soVencidas ? "Nada encontrado com esse filtro." : "Backlog zerado."}</td></tr>}</tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">
          Executantes = responsável + executantes da OS (arraste com Shift para adicionar mais um). Horas restantes = estimada − já apontada (OS sem estimativa não entram na conta — estime-as na OS).
          Em aguardando material/terceiro a OS conta no backlog, mas não dá para executar.
        </p>
      </div>
    </div>
  );
}

function Kpi({ rotulo, valor, extra, cor, alerta, onClick, ativo }: {
  rotulo: string; valor: string; extra?: string; cor?: string; alerta?: boolean; onClick?: () => void; ativo?: boolean;
}) {
  const C = onClick ? "button" : "div";
  return (
    <C type={onClick ? "button" : undefined} onClick={onClick}
      className={cn("rounded-xl border bg-card px-3.5 py-2 min-w-[9rem] text-left", ativo ? "border-danger/60 ring-1 ring-danger/30" : "border-border", onClick && "hover:bg-muted/50")}>
      <p className="text-[11px] text-muted-foreground">{rotulo}</p>
      <p className={cn("text-lg font-semibold tabular-nums leading-tight", cor ?? "text-foreground")}>{valor}</p>
      {extra && <p className={cn("text-[11px]", alerta ? "text-warning" : "text-muted-foreground")}>{extra}</p>}
    </C>
  );
}

function Cartao({ o, salvando, outros, onDragStart, onDragEnd }: { o: OSBacklog; salvando: boolean; outros: string[]; onDragStart: () => void; onDragEnd: () => void }) {
  const pr = PRIORIDADE[o.prioridade] ?? { label: o.prioridade, dot: "bg-muted-foreground" };
  const quando = o.prazo ?? o.programadaPara;
  const r = restante(o);
  return (
    <div draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", o.id); onDragStart(); }} onDragEnd={onDragEnd}
      className={cn("rounded-lg border bg-card p-2.5 cursor-grab active:cursor-grabbing shadow-sm", o.vencida ? "border-danger/50" : "border-border", salvando && "opacity-60")}>
      <div className="flex items-center gap-1.5 text-[11px]">
        <span className={cn("w-2 h-2 rounded-full shrink-0", pr.dot)} title={pr.label} />
        <Link href={`/pcm/os?os=${o.id}`} className="font-mono font-semibold text-foreground hover:underline" draggable={false}>{o.numero}</Link>
        <span className="text-muted-foreground">{o.tipoSigla}</span>
        {o.emAndamento && <Timer className="w-3.5 h-3.5 text-success" aria-label="Cronômetro rodando" />}
        {o.bloqueada && <PauseCircle className="w-3.5 h-3.5 text-warning" aria-label={o.statusLabel} />}
        <span className="ml-auto tabular-nums text-muted-foreground">{r != null ? fmtH(r) : <span className="text-warning" title="Sem estimativa de horas">? h</span>}</span>
      </div>
      <p className="text-sm text-foreground leading-snug mt-1 line-clamp-2">{o.titulo}</p>
      {o.ativo && <p className="text-[11px] text-muted-foreground truncate">{o.ativo}</p>}
      {outros.length > 0 && <p className="text-[11px] text-info truncate" title={outros.join(", ")}>com {outros.map((n) => n.split(" ")[0]).join(", ")}</p>}
      <div className="flex items-center gap-2 mt-1.5 text-[11px]">
        <span className={cn("text-muted-foreground", o.bloqueada && "text-warning")}>{o.statusLabel}</span>
        {o.vencida ? (
          <span className="ml-auto inline-flex items-center gap-0.5 text-danger font-medium"><AlertTriangle className="w-3 h-3" /> {quando ? fmtDia(quando) : "vencida"}</span>
        ) : quando ? (
          <span className="ml-auto inline-flex items-center gap-0.5 text-muted-foreground"><Clock className="w-3 h-3" /> {fmtDia(quando)}</span>
        ) : null}
      </div>
    </div>
  );
}

/** Envia/copia o link pessoal "Minhas OS" do executante. */
function EnviarLink({ colaboradorId, exec, nome }: { colaboradorId: string; exec?: ExecutanteBacklog; nome: string }) {
  const [copiado, setCopiado] = useState(false);
  const [dados, setDados] = useState<{ link: string; telefone: string | null } | null>(exec ? { link: exec.link, telefone: exec.telefone } : null);
  useEffect(() => {
    if (exec) { setDados({ link: exec.link, telefone: exec.telefone }); return; }
    fetch(`/api/pcm/backlog?colaboradorId=${encodeURIComponent(colaboradorId)}`).then((r) => r.json()).then((j) => j.data && setDados({ link: j.data.link, telefone: j.data.telefone })).catch(() => {});
  }, [colaboradorId, exec]);
  if (!dados) return null;
  const url = `${window.location.origin}${dados.link}`;
  const primeiro = nome.split(/\s+/)[0];
  const msg = `Olá, ${primeiro.charAt(0)}${primeiro.slice(1).toLowerCase()}! Suas ordens de serviço da Manutenção ficam neste app. No primeiro acesso, crie um PIN de 4 a 6 números (é a sua senha, não conte para ninguém). Por ele você aponta as horas, responde o checklist e encerra a OS:\n${url}`;
  return (
    <span className="inline-flex items-center gap-1">
      {telefoneValido(dados.telefone) ? (
        <a href={linkWhatsapp(dados.telefone!, msg)} target="_blank" rel="noopener noreferrer" data-sem-popup title="Enviar o link das OS dele por WhatsApp"
          className="inline-flex items-center rounded p-1 hover:bg-background"><MessageCircle className="w-3.5 h-3.5 text-success" /></a>
      ) : (
        <span title="Sem celular no cadastro" className="inline-flex items-center rounded p-1 opacity-40"><MessageCircle className="w-3.5 h-3.5" /></span>
      )}
      <button type="button" title="Copiar link das OS dele" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => null); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }}
        className="inline-flex items-center rounded p-1 hover:bg-background">
        {copiado ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
      <AcessoAppMecanico compacto colaboradorId={colaboradorId} nome={nome} onLinkNovo={(link) => setDados((d) => d && { ...d, link })} />
    </span>
  );
}
