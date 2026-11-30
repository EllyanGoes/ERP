"use client";

// Editor do plano — usado em pop-up (lista de planos, padrão dos Ativos) e em
// tela própria (/pcm/planos/cadastro/[id], "Abrir em janela"). Cabeçalho com
// indicadores do plano e abas: Dados do plano · Ativos e gatilho · Checklist ·
// Kit de materiais · Histórico de OS. A aplicação a cada ativo (repetição de calendário / medidor / o que
// vencer primeiro) é editada no PlanoAplicacaoDialog. Cada atividade do
// checklist pode ter seus itens (produto + qtd); a aba Kit mostra o total.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import EmptyState from "@/components/shared/EmptyState";
import DatePicker from "@/components/shared/DatePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { AlertTriangle, ArrowDown, ArrowUp, CalendarClock, Copy, ExternalLink, GripVertical, Loader2, Package, Plus, Search, Trash2, X, Zap } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusOSBadge, api, fmtData, useManutLookups } from "@/components/manutencao/comum";
import PlanoAplicacaoDialog, { descreverGeracao, type AplicacaoEdicao, type Geracao } from "@/components/manutencao/PlanoAplicacaoDialog";
import { descreverGatilho, fmtDia, fmtNum, type Previsao } from "@/lib/manutencao/gatilho";

type Medidor = { id: string; nome: string; unidade: string; acumulado: string; ritmoDia?: number | null };
type Aplicacao = AplicacaoEdicao & {
  ativo: boolean;
  ativoRef: { id: string; tag: string; nome: string; medidores: Medidor[] }; medidor: Medidor | null;
  previsao: Previsao; osAberta: { id: string; numero: string; status: string } | null;
  /** Próximas datas do calendário (projeção), p/ a linha do tempo. */
  proximas: string[];
};
type Plano = {
  id: string; codigo: string; nome: string; tipoId: string; equipeId: string | null; horasEstimadas: string | null; exigeParada: boolean;
  antecedenciaDias: number; toleranciaPct: number; observacoes: string | null; ativo: boolean; rota: string | null;
  tipo: { sigla: string; nome: string }; equipe: { id: string; nome: string } | null;
  tarefas: { id: string; descricao: string; tipoResposta: string; faixaMin: string | null; faixaMax: string | null; servicoId: string | null; ativoId: string | null; multiplo: number }[];
  // tarefaId: item que pertence a uma atividade do checklist (null = kit geral)
  materiais: { itemId: string; quantidade: string; tarefaId: string | null; multiplo: number; item: { codigo: string; descricao: string } }[];
  ativos: Aplicacao[];
  ordens: { id: string; numero: string; status: string; createdAt: string; programadaPara: string | null; concluidaEm: string | null; ativo: { tag: string } | null }[];
  indicadores: { os: number; concluidas: number; aderencia: number | null; atrasadas: number; proxima: string | null; horasReais: number; horasEstimadas: number; custoMedio: number | null };
  estoque: Record<string, { saldo: number; custo: number }>;
};

/** Gatilho em frase: "toda segunda às 07:00, a partir de 01/12 · OS 3 dias antes · prazo de 2 dias". */
function fraseGatilho(a: AplicacaoEdicao, antecedenciaDias: number): string {
  const partes = [descreverGatilho(a)];
  if (a.inicio) partes[0] += `, a partir de ${fmtDia(a.inicio)}`;
  if (a.gatilho !== "MEDIDOR") partes.push(`OS ${antecedenciaDias} dia(s) antes`);
  if (a.vencimentoDias != null) partes.push(`prazo de ${a.vencimentoDias} dia(s)`);
  if (a.agendarProxima === "APOS_CONCLUSAO") partes.push("conta a partir da conclusão");
  if (a.fimTipo === "DATA" && a.fimData) partes.push(`até ${fmtDia(a.fimData)}`);
  if (a.fimTipo === "OCORRENCIAS" && a.fimOcorrencias) partes.push(`${a.fimOcorrencias} execuções`);
  return partes.join(" · ");
}

/** Saldo em estoque e custo do item do kit (alerta quando o saldo não cobre a execução). */
function EstoqueItem({ e, qtd }: { e?: { saldo: number; custo: number }; qtd: number }) {
  if (!e) return <span className="text-[11px] text-muted-foreground">salve para ver o saldo</span>;
  const falta = e.saldo < qtd;
  return (
    <span className={cn("text-[11px] tabular-nums whitespace-nowrap", falta ? "text-warning" : "text-muted-foreground")} title={`Custo médio ${e.custo.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} / un`}>
      {falta && <AlertTriangle className="w-3 h-3 inline mr-0.5 -mt-0.5" />}saldo {e.saldo.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} · {(e.custo * qtd).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
    </span>
  );
}

function Kpi({ label, valor, nota, tom }: { label: string; valor: string; nota: string; tom?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 min-w-0">
      <p className="text-[11px] text-muted-foreground truncate">{label}</p>
      <p className={cn("text-base font-semibold tabular-nums truncate text-foreground", tom)}>{valor}</p>
      <p className="text-[10px] text-muted-foreground truncate">{nota}</p>
    </div>
  );
}
type Mat = { itemId: string; quantidade: string; rotulo: string; multiplo: number };
type Tarefa = { descricao: string; tipoResposta: string; faixaMin: string; faixaMax: string; servicoId: string; ativoId: string; multiplo: number; materiais: Mat[] };
/** "A cada N execuções" — revisão escalonada (250/500/750/1000 h num plano só). */
const MULTIPLOS = [1, 2, 3, 4, 6, 8, 12];

const RESPOSTAS = [{ value: "OK_NOK", label: "OK / NOK" }, { value: "NUMERO", label: "Medição (número)" }, { value: "TEXTO", label: "Texto" }, { value: "NENHUMA", label: "Seção (título)" }];
const ABAS = ["dados", "ativos", "checklist", "kit", "historico"] as const;
type Aba = (typeof ABAS)[number];

export default function PlanoEditor({ id, modo = "pagina", onFechar, onAbrirEmJanela, onMudou }: {
  id: string;
  modo?: "pagina" | "popup";
  onFechar?: () => void;
  /** Presente no pop-up: mostra "Abrir em janela". */
  onAbrirEmJanela?: () => void;
  /** Avisa a lista quando o plano/aplicações mudam. */
  onMudou?: () => void;
}) {
  const lk = useManutLookups();
  const [p, setP] = useState<Plano | null>(null);
  useTabTitle(modo === "pagina" && p ? `Plano ${p.codigo}` : null);
  const [cab, setCab] = useState<Record<string, string | boolean>>({});
  const [tarefas, setTarefas] = useState<Tarefa[]>([]);
  const [mats, setMats] = useState<Mat[]>([]);
  const [itens, setItens] = useState<{ id: string; codigo: string; descricao: string }[]>([]);
  const [msg, setMsg] = useState(""); const [ok, setOk] = useState(""); const [saving, setSaving] = useState(false);
  const [abaSalva, setAba] = usePersistedState<Aba>("pcm:plano:aba", "ativos");
  const aba: Aba = ABAS.includes(abaSalva) ? abaSalva : "ativos";

  const load = useCallback(async () => {
    const j = await fetch(`/api/pcm/planos-cadastro/${id}`).then((r) => r.json()).catch(() => ({}));
    const d: Plano | undefined = j.data;
    if (!d) { setMsg(j.error || "Plano não encontrado."); return; }
    setP(d);
    setCab({ codigo: d.codigo, nome: d.nome, tipoId: d.tipoId, equipeId: d.equipeId ?? "", horasEstimadas: d.horasEstimadas ?? "", exigeParada: d.exigeParada,
      antecedenciaDias: String(d.antecedenciaDias), toleranciaPct: String(d.toleranciaPct), observacoes: d.observacoes ?? "", ativo: d.ativo, rota: d.rota ?? "" });
    const mat = (m: Plano["materiais"][number]): Mat => ({ itemId: m.itemId, quantidade: String(Number(m.quantidade)), rotulo: `${m.item.codigo} — ${m.item.descricao}`, multiplo: m.multiplo ?? 1 });
    setTarefas(d.tarefas.map((t) => ({ descricao: t.descricao, tipoResposta: t.tipoResposta, faixaMin: t.faixaMin ?? "", faixaMax: t.faixaMax ?? "", servicoId: t.servicoId ?? "", ativoId: t.ativoId ?? "", multiplo: t.multiplo ?? 1,
      materiais: d.materiais.filter((m) => m.tarefaId === t.id).map(mat) })));
    setMats(d.materiais.filter((m) => !m.tarefaId).map(mat));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetch("/api/itens?limit=3000").then((r) => r.json()).then((j) => setItens(j.data ?? [])).catch(() => {}); }, []);

  async function salvar() {
    setSaving(true); setMsg(""); setOk("");
    const r = await api(`/api/pcm/planos-cadastro/${id}`, "PATCH", { ...cab, tarefas, materiais: mats });
    setSaving(false);
    if (!r.ok) { setMsg(r.error!); return; }
    setOk("Plano salvo."); load(); onMudou?.();
  }
  // Arrastar para reordenar o checklist.
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const moverPara = (de: number, para: number) => {
    if (de === para) return;
    const t = [...tarefas]; const [x] = t.splice(de, 1); t.splice(para, 0, x); setTarefas(t);
  };
  // Copiar o checklist (com os itens das atividades) de outro plano.
  const [copiar, setCopiar] = useState<{ planos: { id: string; codigo: string; nome: string; _count: { tarefas: number } }[]; busca: string } | null>(null);
  const [copiando, setCopiando] = useState(false);
  async function abrirCopiar() {
    const j = await fetch("/api/pcm/planos-cadastro").then((r) => r.json()).catch(() => ({}));
    setCopiar({ planos: (j.data ?? []).filter((x: { id: string; _count: { tarefas: number } }) => x.id !== id && x._count.tarefas > 0), busca: "" });
  }
  async function copiarDe(outroId: string) {
    setCopiando(true);
    const j = await fetch(`/api/pcm/planos-cadastro/${outroId}`).then((r) => r.json()).catch(() => ({}));
    setCopiando(false);
    const d: Plano | undefined = j.data;
    if (!d) return;
    const usados = new Set([...tarefas.flatMap((t) => t.materiais.map((m) => m.itemId)), ...mats.map((m) => m.itemId)]);
    const mat = (m: Plano["materiais"][number]): Mat => ({ itemId: m.itemId, quantidade: String(Number(m.quantidade)), rotulo: `${m.item.codigo} — ${m.item.descricao}`, multiplo: m.multiplo ?? 1 });
    const novas: Tarefa[] = d.tarefas.map((t) => ({ descricao: t.descricao, tipoResposta: t.tipoResposta, faixaMin: t.faixaMin ?? "", faixaMax: t.faixaMax ?? "", servicoId: t.servicoId ?? "", ativoId: "", multiplo: t.multiplo ?? 1,
      materiais: d.materiais.filter((m) => m.tarefaId === t.id && !usados.has(m.itemId)).map(mat) }));
    setTarefas([...tarefas, ...novas]);
    setCopiar(null);
    setOk(`${novas.length} item(ns) copiados de ${d.codigo} — confira e clique em “Salvar plano”.`);
  }
  const mover = (i: number, d: number) => { const t = [...tarefas]; const j = i + d; if (j < 0 || j >= t.length) return; [t[i], t[j]] = [t[j], t[i]]; setTarefas(t); };

  // ── ações em lote nas aplicações ────────────────────────────────────────────
  const [selApl, setSelApl] = useState<Set<string>>(new Set());
  const [inicioLote, setInicioLote] = useState("");
  const [lote, setLote] = useState(false);
  async function emLote(campos: Record<string, unknown>) {
    setLote(true); setMsg(""); setOk("");
    let falhas = 0;
    for (const paId of Array.from(selApl)) {
      const r = await api(`/api/pcm/planos-cadastro/${id}/ativos`, "PATCH", { paId, ...campos });
      if (!r.ok) falhas++;
    }
    setLote(false);
    if (falhas) setMsg(`${falhas} aplicação(ões) não foram alteradas.`); else setOk(`${selApl.size} aplicação(ões) atualizadas.`);
    load(); onMudou?.();
  }

  // ── aplicação a ativos ──────────────────────────────────────────────────────
  const [dialogApl, setDialogApl] = useState<{ open: boolean; aplicacao: Aplicacao | null }>({ open: false, aplicacao: null });
  const [gerando, setGerando] = useState<string | null>(null);
  const abrirApl = (a?: Aplicacao) => setDialogApl({ open: true, aplicacao: a ?? null });
  async function alternarApl(a: Aplicacao) { await api(`/api/pcm/planos-cadastro/${id}/ativos`, "PATCH", { paId: a.id, ativo: !a.ativo }); load(); onMudou?.(); }
  async function removerApl(a: Aplicacao) {
    if (!confirm(`Remover a aplicação do plano em ${a.ativoRef.tag}? O histórico de OS continua.`)) return;
    await api(`/api/pcm/planos-cadastro/${id}/ativos?paId=${a.id}`, "DELETE"); load();
  }
  async function gerarAgora(a: Aplicacao) {
    setGerando(a.id); setMsg(""); setOk("");
    const r = await api<{ geracao?: Geracao }>(`/api/pcm/planos-cadastro/${id}/ativos`, "PATCH", { paId: a.id, gerarAgora: true });
    setGerando(null);
    if (!r.ok) { setMsg(r.error!); return; }
    const aviso = descreverGeracao(r.data?.geracao);
    if (r.data?.geracao?.gerada) setOk(aviso ?? ""); else setMsg(aviso ?? "");
    load();
  }
  function irParaDadosDoPlano() {
    setDialogApl({ open: false, aplicacao: null });
    setAba("dados");
  }

  // Regras do plano como estão no FORMULÁRIO (o dialog mostra o que vai valer, mesmo antes de salvar).
  const regras = useMemo(() => ({
    antecedenciaDias: Math.max(0, Math.round(Number(cab.antecedenciaDias)) || 0),
    toleranciaPct: Math.max(0, Math.round(Number(cab.toleranciaPct)) || 0),
  }), [cab.antecedenciaDias, cab.toleranciaPct]);

  // Itens do kit: os de cada atividade + os gerais; um produto só entra uma vez no plano.
  const itensUsados = useMemo(() => new Set([...tarefas.flatMap((t) => t.materiais.map((m) => m.itemId)), ...mats.map((m) => m.itemId)]), [tarefas, mats]);
  const totalKit = itensUsados.size;
  const opcoesItens = useMemo(() => itens.map((x) => ({ value: x.id, label: `${x.codigo} — ${x.descricao}` })), [itens]);
  const addItem = (lista: Mat[], v: string): Mat[] | null => {
    const it = itens.find((x) => x.id === v);
    if (!it || itensUsados.has(v)) return null;
    return [...lista, { itemId: v, quantidade: "1", rotulo: `${it.codigo} — ${it.descricao}`, multiplo: 1 }];
  };
  const setTarefa = (i: number, patch: Partial<Tarefa>) => setTarefas((cur) => cur.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  // Rótulo do escalonamento a partir da 1ª aplicação: no medidor vira "a cada 500 h"; senão "a cada 2ª execução".
  const opcoesMultiplo = useMemo(() => {
    const apl = p?.ativos.find((a) => a.ativo && a.intervaloMedida) ?? null;
    const base = apl?.intervaloMedida ? Number(apl.intervaloMedida) : 0;
    const un = apl?.medidor?.unidade ?? "h";
    return MULTIPLOS.map((m) => ({
      value: String(m),
      label: m === 1 ? "Toda execução" : base ? `A cada ${(base * m).toLocaleString("pt-BR")} ${un}` : `A cada ${m}ª execução`,
    }));
  }, [p]);

  if (!p) return msg ? <div className="p-8 text-sm text-danger">{msg}</div> : <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;

  const atrasadas = p.ativos.filter((a) => a.ativo && a.previsao.atrasada).length;
  // Kit da execução (checklist + geral) × custo médio; itens sem saldo suficiente.
  const linhasKit = [...tarefas.flatMap((t) => t.materiais), ...mats];
  const custoKit = linhasKit.reduce((t, m) => t + (Number(m.quantidade) || 0) * (p.estoque[m.itemId]?.custo ?? 0), 0);
  const faltaKit = linhasKit.filter((m) => p.estoque[m.itemId] && p.estoque[m.itemId].saldo < (Number(m.quantidade) || 0)).length;
  const abas: { id: Aba; label: string; n: string | number | null; alerta: boolean }[] = [
    { id: "dados", label: "Dados do plano", n: null, alerta: !cab.ativo },
    { id: "ativos", label: "Ativos e gatilho", n: p.ativos.length, alerta: p.ativos.length === 0 || atrasadas > 0 },
    { id: "checklist", label: "Checklist", n: tarefas.length, alerta: false },
    { id: "kit", label: "Kit de materiais", n: totalKit, alerta: false },
    { id: "historico", label: "Histórico de OS", n: p.ordens.length || null, alerta: false },
  ];
  const equipeNome = lk.equipes.find((e) => e.id === String(cab.equipeId ?? ""))?.nome ?? p.equipe?.nome;
  const tipoSel = lk.tipos.find((t) => t.id === String(cab.tipoId ?? ""));
  const resumoDados = [
    tipoSel ? `${tipoSel.sigla} — ${tipoSel.nome}` : `${p.tipo.sigla} — ${p.tipo.nome}`,
    equipeNome ? `equipe ${equipeNome}` : "sem equipe",
    cab.horasEstimadas ? `${fmtNum(String(cab.horasEstimadas), 1)} h estimadas` : null,
    `OS ${regras.antecedenciaDias} dias antes`, `tolerância ${regras.toleranciaPct}%`,
    cab.exigeParada ? "exige parada" : null,
    cab.rota ? `rota ${cab.rota}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className={cn(modo === "popup" && "flex flex-col h-full min-h-0")}>
      {modo === "pagina" ? (
        <PageHeader title={`${p.codigo} — ${p.nome}`} subtitle={`${p.ativo ? "" : "Plano inativo (não gera OS) · "}${resumoDados}`} breadcrumbs={[{ label: "Manutenção" }, { label: "Planos", href: "/pcm/planos/cadastro" }, { label: p.codigo }]}
          action={<Button onClick={salvar} disabled={saving}>{saving ? "Salvando…" : "Salvar plano"}</Button>} />
      ) : (
        <div className="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-border shrink-0">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs text-muted-foreground">Plano {p.codigo}{!p.ativo && <span className="ml-2 text-danger">inativo — não gera OS</span>}</p>
            <h2 className="text-lg font-semibold text-foreground leading-tight">{p.nome}</h2>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">{resumoDados}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" onClick={salvar} disabled={saving}>{saving ? "Salvando…" : "Salvar plano"}</Button>
            {onAbrirEmJanela && <Button size="sm" variant="outline" className="gap-1.5" onClick={onAbrirEmJanela}><ExternalLink className="w-3.5 h-3.5" /> Abrir em janela</Button>}
            {onFechar && <button onClick={onFechar} className="ml-1 text-muted-foreground hover:text-foreground" title="Fechar"><X className="w-4 h-4" /></button>}
          </div>
        </div>
      )}
      <div className={cn("space-y-4", modo === "pagina" ? "px-8 pb-10" : "flex-1 min-h-0 overflow-y-auto px-6 py-4")}>
        {/* Indicadores do plano (12 meses) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <Kpi label="Aderência no prazo" valor={p.indicadores.aderencia == null ? "—" : `${Math.round(p.indicadores.aderencia * 100)}%`} nota={`${p.indicadores.concluidas} concluída(s) em 12 meses`}
            tom={p.indicadores.aderencia == null ? "" : p.indicadores.aderencia < 0.7 ? "text-danger" : p.indicadores.aderencia < 0.9 ? "text-warning" : "text-success"} />
          <Kpi label="Atrasadas" valor={String(p.indicadores.atrasadas)} nota="OS abertas com prazo vencido" tom={p.indicadores.atrasadas ? "text-danger" : "text-success"} />
          <Kpi label="Próxima OS" valor={p.indicadores.proxima ? fmtDia(p.indicadores.proxima) : "—"} nota={p.ativos.filter((a) => a.ativo).length ? `${p.ativos.filter((a) => a.ativo).length} ativo(s)` : "sem ativo aplicado"} />
          <Kpi label="Horas reais × estimadas" valor={`${fmtNum(p.indicadores.horasReais, 1)} h`} nota={`estimado ${fmtNum(p.indicadores.horasEstimadas, 1)} h`}
            tom={p.indicadores.horasEstimadas > 0 && p.indicadores.horasReais > p.indicadores.horasEstimadas * 1.2 ? "text-warning" : ""} />
          <Kpi label="Custo médio / execução" valor={p.indicadores.custoMedio == null ? "—" : p.indicadores.custoMedio.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} nota="mão de obra + material + terceiros" />
          <Kpi label="Kit por execução" valor={custoKit.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} nota={faltaKit ? `${faltaKit} item(ns) sem saldo` : "estimado pelo custo médio"} tom={faltaKit ? "text-warning" : ""} />
        </div>
        {msg && <p className="text-sm text-danger">{msg}</p>}
        {ok && <p className="text-sm text-success">{ok}</p>}

        {/* Abas */}
        <div className="flex flex-wrap gap-1 border-b border-border">
          {abas.map((a) => (
            <button key={a.id} onClick={() => setAba(a.id)} className={cn("text-sm px-3 py-2 -mb-px border-b-2 inline-flex items-center gap-1.5", aba === a.id ? "border-info text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {a.label}
              {a.n != null && <span className={cn("text-[11px] rounded-full px-1.5 tabular-nums", a.alerta ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground")}>{a.n}</span>}
            </button>
          ))}
        </div>

        {/* Dados do plano */}
        {aba === "dados" && (
            <div className="bg-card border border-border rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
              <div><Label>Código</Label><Input value={String(cab.codigo ?? "")} onChange={(e) => setCab({ ...cab, codigo: e.target.value })} /></div>
              <div className="md:col-span-3"><Label>Nome</Label><Input value={String(cab.nome ?? "")} onChange={(e) => setCab({ ...cab, nome: e.target.value })} /></div>
              <div><Label>Tipo</Label><SelectMenu value={String(cab.tipoId ?? "")} onChange={(v) => setCab({ ...cab, tipoId: v })} options={lk.tipos.map((t) => ({ value: t.id, label: `${t.sigla} — ${t.nome}` }))} /></div>
              <div><Label>Equipe</Label><SelectMenu value={String(cab.equipeId ?? "")} onChange={(v) => setCab({ ...cab, equipeId: v })} options={[{ value: "", label: "—" }, ...lk.equipes.map((e) => ({ value: e.id, label: e.nome }))]} /></div>
              <div><Label>Horas estimadas</Label><Input inputMode="decimal" value={String(cab.horasEstimadas ?? "")} onChange={(e) => setCab({ ...cab, horasEstimadas: e.target.value })} /></div>
              <div><Label>Gerar OS com antecedência (dias)</Label><Input inputMode="numeric" value={String(cab.antecedenciaDias ?? "")} onChange={(e) => setCab({ ...cab, antecedenciaDias: e.target.value })} /></div>
              <div><Label>Tolerância p/ aderência (%)</Label><Input inputMode="numeric" value={String(cab.toleranciaPct ?? "")} onChange={(e) => setCab({ ...cab, toleranciaPct: e.target.value })} /></div>
              <p className="md:col-span-2 text-[11px] text-muted-foreground pt-5">Quando a próxima execução é agendada (sempre / só após concluir) e o prazo da OS ficam na aplicação de cada ativo.</p>
              <label className="flex items-center gap-2 text-sm pt-5"><input type="checkbox" className="rounded" checked={!!cab.exigeParada} onChange={(e) => setCab({ ...cab, exigeParada: e.target.checked })} /> Exige parar o ativo</label>
              <label className="flex items-center gap-2 text-sm pt-5"><input type="checkbox" className="rounded" checked={!!cab.ativo} onChange={(e) => setCab({ ...cab, ativo: e.target.checked })} /> Plano ativo</label>
              <div className="md:col-span-2"><Label>Rota</Label><Input value={String(cab.rota ?? "")} onChange={(e) => setCab({ ...cab, rota: e.target.value })} placeholder="Ex.: Lubrificação 3 dias" /></div>
              <p className="md:col-span-2 text-[11px] text-muted-foreground pt-5">Planos com a mesma rota que vencem juntos saem numa OS só, com as atividades agrupadas por ativo. Deixe vazio para OS própria.</p>
              <div className="md:col-span-4"><Label>Observações</Label><Textarea rows={2} value={String(cab.observacoes ?? "")} onChange={(e) => setCab({ ...cab, observacoes: e.target.value })} /></div>
              <p className="md:col-span-4 text-[11px] text-muted-foreground">As mudanças aqui, no checklist e no kit entram com “Salvar plano”. A aplicação aos ativos salva na hora, pelo próprio dialog.</p>
            </div>
        )}

        {/* Ativos e gatilho */}
        {aba === "ativos" && (
          <div className="bg-card border border-border rounded-xl p-4">
            {p.ativos.length === 0 ? (
              <EmptyState icon={<CalendarClock className="w-10 h-10" />} title="Nenhum ativo aplicado" description="O plano só gera OS depois de aplicado a um ativo, com o gatilho (calendário, medidor ou os dois)."
                action={<Button className="gap-1" onClick={() => abrirApl()}><Plus className="w-4 h-4" /> Aplicar a um ativo</Button>} className="py-10" />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <h3 className="text-sm font-semibold flex-1">Ativos e gatilho {atrasadas > 0 && <span className="ml-2 text-[11px] font-normal text-danger">{atrasadas} atrasada(s)</span>}</h3>
                  {selApl.size > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-info/30 bg-info/5 px-2 py-1 text-xs">
                      <span className="font-medium text-info">{selApl.size} selecionado(s)</span>
                      <Button size="sm" variant="ghost" className="h-7 px-2" disabled={lote} onClick={() => emLote({ ativo: false })}>Pausar</Button>
                      <Button size="sm" variant="ghost" className="h-7 px-2" disabled={lote} onClick={() => emLote({ ativo: true })}>Retomar</Button>
                      <span className="text-muted-foreground">Início</span>
                      <div className="w-36"><DatePicker value={inicioLote} onChange={(v) => setInicioLote(v ?? "")} /></div>
                      <Button size="sm" variant="ghost" className="h-7 px-2" disabled={lote || !inicioLote} onClick={() => emLote({ inicio: inicioLote })}>Aplicar início</Button>
                      <Button size="sm" variant="ghost" className="h-7 px-2" disabled={lote} onClick={() => emLote({ recalcularProxima: true })} title="Próxima data a partir de hoje (descarta vencimento antigo)">Recalcular próxima</Button>
                      <button onClick={() => setSelApl(new Set())} className="p-1 text-muted-foreground hover:text-foreground" title="Limpar seleção"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  )}
                  <Button size="sm" variant="outline" className="gap-1" onClick={() => abrirApl()}><Plus className="w-3.5 h-3.5" /> Aplicar a um ativo</Button>
                </div>
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground"><tr>
                    <th className="w-7 py-1 text-left"><input type="checkbox" className="rounded" checked={p.ativos.length > 0 && p.ativos.every((a) => selApl.has(a.id))} onChange={(e) => setSelApl(e.target.checked ? new Set(p.ativos.map((a) => a.id)) : new Set())} /></th>
                    <th className="text-left py-1">Ativo</th><th className="text-left py-1">Gatilho</th><th className="text-left py-1">Última</th><th className="text-left py-1">Próxima</th><th />
                  </tr></thead>
                  <tbody>{p.ativos.map((a) => {
                    const pv = a.previsao;
                    return (
                      <Fragment key={a.id}>
                      <tr className={cn("border-t border-border/60 align-top", !a.ativo && "opacity-50")}>
                        <td className="py-1.5"><input type="checkbox" className="rounded" checked={selApl.has(a.id)} onChange={(e) => { const n = new Set(selApl); if (e.target.checked) n.add(a.id); else n.delete(a.id); setSelApl(n); }} /></td>
                        <td className="py-1.5"><div>{a.ativoRef.tag} — {a.ativoRef.nome}</div>{!a.ativo && <div className="text-[11px] text-muted-foreground">{pv.encerrada ? "plano encerrado" : "aplicação pausada"}</div>}{a.responsavelIds?.length > 0 && <div className="text-[11px] text-muted-foreground">{a.responsavelIds.length} responsável(is)</div>}</td>
                        <td className="py-1.5 text-xs max-w-[28rem]">
                          <div className="text-foreground">{fraseGatilho(a, regras.antecedenciaDias)}</div>
                          {a.medidor && <div className="text-muted-foreground">{a.medidor.nome} · atual {fmtNum(a.medidor.acumulado, 2)} {a.medidor.unidade}{a.medidor.ritmoDia ? ` · ~${fmtNum(a.medidor.ritmoDia, 1)} ${a.medidor.unidade}/dia` : ""}</div>}
                        </td>
                        <td className="py-1.5 text-xs">{fmtDia(a.ultimaExecucao)}{a.ultimaMedida ? ` · ${fmtNum(a.ultimaMedida, 2)} ${a.medidor?.unidade ?? ""}` : ""}</td>
                        <td className="py-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={cn(pv.atrasada && a.ativo && "text-danger font-medium")}>{pv.resumo}</span>
                            {a.ativo && pv.atrasada && <span className="text-[11px] px-1.5 rounded-full border border-danger/30 bg-danger/10 text-danger">atrasada</span>}
                            {a.ativo && pv.vencida && !pv.atrasada && <span className="text-[11px] px-1.5 rounded-full border border-warning/30 bg-warning/10 text-warning">na janela</span>}
                            {pv.encerrada && <span className="text-[11px] px-1.5 rounded-full border border-border bg-muted text-muted-foreground">encerrada</span>}
                          </div>
                          {a.osAberta && <div className="mt-0.5 inline-flex items-center gap-1.5 text-muted-foreground"><Link href={`/pcm/os?os=${a.osAberta.id}`} className="text-info hover:underline">{a.osAberta.numero}</Link> <StatusOSBadge s={a.osAberta.status} /></div>}
                        </td>
                        <td className="py-1.5 text-right whitespace-nowrap text-xs">
                          {a.ativo && pv.vencida && !a.osAberta && (
                            <button className="inline-flex items-center gap-1 text-warning hover:underline disabled:opacity-50" disabled={gerando === a.id} onClick={() => gerarAgora(a)} title="Gerar a OS desta aplicação agora">
                              {gerando === a.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />} gerar agora
                            </button>
                          )}
                          <button className="ml-3 text-info hover:underline" onClick={() => abrirApl(a)}>editar</button>
                          {!pv.encerrada && <button className="ml-3 text-muted-foreground hover:underline" onClick={() => alternarApl(a)}>{a.ativo ? "pausar" : "reativar"}</button>}
                          <button className="ml-3 text-muted-foreground hover:text-danger" onClick={() => removerApl(a)} title="Remover aplicação"><Trash2 className="w-3.5 h-3.5 inline" /></button>
                        </td>
                      </tr>
                      {a.ativo && a.proximas.length > 0 && (
                        <tr className={cn(!a.ativo && "opacity-50")}>
                          <td />
                          <td colSpan={5} className="pb-2">
                            {/* Linha do tempo: próximas execuções (projeção do gatilho) */}
                            <div className="flex items-center gap-1 overflow-x-auto">
                              <span className="text-[10px] uppercase tracking-wide text-muted-foreground mr-1 shrink-0">Próximas</span>
                              {a.proximas.map((d, i) => {
                                const passada = new Date(d) < new Date(new Date().toDateString());
                                return <span key={d} className={cn("shrink-0 text-[11px] tabular-nums rounded-md border px-1.5 py-0.5", i === 0 ? (passada ? "border-danger/40 bg-danger/10 text-danger" : "border-info/40 bg-info/10 text-info") : "border-border text-muted-foreground")}>{fmtDia(d, false)}</span>;
                              })}
                              {a.agendarProxima === "APOS_CONCLUSAO" && <span className="text-[11px] text-muted-foreground ml-1">· as seguintes contam da conclusão</span>}
                            </div>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}</tbody>
                </table>
                <p className="text-[11px] text-muted-foreground mt-2">A OS nasce {regras.antecedenciaDias} dias antes do vencimento (calendário) ou quando faltar a margem para o marco (medidor). Para criar várias OS de uma vez (ex.: 3 meses), use “Gerar preventivas” nas Ordens de Serviço.</p>
              </>
            )}
          </div>
        )}

        {/* Checklist */}
        {aba === "checklist" && (
          <div className="bg-card border border-border rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <h3 className="text-sm font-semibold flex-1">Checklist ({tarefas.length})</h3>
              <Button size="sm" variant="outline" className="gap-1" onClick={abrirCopiar}><Copy className="w-3.5 h-3.5" /> Copiar de outro plano</Button>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setTarefas([...tarefas, { descricao: "", tipoResposta: "NENHUMA", faixaMin: "", faixaMax: "", servicoId: "", ativoId: "", multiplo: 1, materiais: [] }])}><Plus className="w-3.5 h-3.5" /> Seção</Button>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setTarefas([...tarefas, { descricao: "", tipoResposta: "OK_NOK", faixaMin: "", faixaMax: "", servicoId: "", ativoId: "", multiplo: 1, materiais: [] }])}><Plus className="w-3.5 h-3.5" /> Item</Button>
            </div>
            <div className="space-y-1.5">
              {tarefas.map((t, i) => (
                <div key={i}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(i)); e.dataTransfer.effectAllowed = "move"; setTimeout(() => setArrastando(i), 0); }}
                  onDragEnd={() => { setArrastando(null); setSobre(null); }}
                  onDragOver={(e) => { if (arrastando === null) return; e.preventDefault(); if (sobre !== i) setSobre(i); }}
                  onDrop={(e) => { e.preventDefault(); if (arrastando !== null) moverPara(arrastando, i); setArrastando(null); setSobre(null); }}
                  className={cn("flex flex-wrap items-center gap-2 rounded-md", t.tipoResposta === "NENHUMA" && "bg-muted/50 px-1 pt-1 mt-2", arrastando === i && "opacity-40", sobre === i && arrastando !== null && arrastando !== i && "ring-2 ring-info/50")}>
                  <GripVertical className="w-3.5 h-3.5 text-muted-foreground/50 cursor-grab shrink-0" />
                  <span className="text-xs text-muted-foreground w-6 text-right">{i + 1}</span>
                  <Input className={cn("flex-1 min-w-[16rem] h-8 text-sm", t.tipoResposta === "NENHUMA" && "font-semibold")} value={t.descricao} onChange={(e) => { const n = [...tarefas]; n[i] = { ...t, descricao: e.target.value }; setTarefas(n); }} placeholder="Verificar / trocar / medir…" />
                  <SelectMenu value={t.tipoResposta} onChange={(v) => { const n = [...tarefas]; n[i] = { ...t, tipoResposta: v }; setTarefas(n); }} options={RESPOSTAS} triggerClassName="h-8 text-xs w-40" />
                  {t.tipoResposta === "NUMERO" && <>
                    <Input className="h-8 w-20 text-xs" placeholder="mín" value={t.faixaMin} onChange={(e) => { const n = [...tarefas]; n[i] = { ...t, faixaMin: e.target.value }; setTarefas(n); }} />
                    <Input className="h-8 w-20 text-xs" placeholder="máx" value={t.faixaMax} onChange={(e) => { const n = [...tarefas]; n[i] = { ...t, faixaMax: e.target.value }; setTarefas(n); }} />
                  </>}
                  <SelectMenu value={String(t.multiplo)} onChange={(v) => setTarefa(i, { multiplo: Number(v) })} options={opcoesMultiplo} triggerClassName={cn("h-8 text-xs w-40", t.multiplo > 1 && "text-info")} />
                  <button onClick={() => mover(i, -1)} className="text-muted-foreground hover:text-foreground"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button onClick={() => mover(i, 1)} className="text-muted-foreground hover:text-foreground"><ArrowDown className="w-3.5 h-3.5" /></button>
                  <button onClick={() => setTarefas(tarefas.filter((_, k) => k !== i))} className="text-muted-foreground hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
                  {/* Itens da atividade: produto + quantidade (vão para a OS ligados a esta linha) */}
                  <div className="basis-full pl-8 pb-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1"><Package className="w-3 h-3" /> Itens{t.materiais.length ? ` (${t.materiais.length})` : ""}</span>
                      {t.materiais.map((m, k) => (
                        <span key={m.itemId} className="inline-flex items-center gap-1 text-xs rounded-md border border-border bg-muted/30 pl-2 pr-1 py-0.5">
                          <span className="max-w-[18rem] truncate" title={m.rotulo}>{m.rotulo}</span>
                          <Input className="h-6 w-14 text-[11px] px-1" inputMode="decimal" value={m.quantidade} onChange={(e) => setTarefa(i, { materiais: t.materiais.map((x, j) => (j === k ? { ...x, quantidade: e.target.value } : x)) })} />
                          <button onClick={() => setTarefa(i, { materiais: t.materiais.filter((_, j) => j !== k) })} className="text-muted-foreground hover:text-danger"><X className="w-3 h-3" /></button>
                        </span>
                      ))}
                      <ComboboxWithCreate value="" onChange={(v) => { const n = addItem(t.materiais, v); if (n) setTarefa(i, { materiais: n }); }} options={opcoesItens} disabledValues={Array.from(itensUsados)} placeholder="+ item" triggerClassName="h-6 text-[11px] w-40" menuMinWidth={380} />
                    </div>
                  </div>
                </div>
              ))}
              {tarefas.length === 0 && <p className="text-xs text-muted-foreground">Sem checklist — a OS gerada vem só com a descrição do plano.</p>}
              <p className="text-[11px] text-muted-foreground pt-1">O checklist vira as linhas da OS gerada. Atividade “a cada 500 h / 1000 h…” só entra nessas revisões (no horímetro, a revisão é o marco: 1000 h = 4ª de 250 h) — um plano só por máquina. Entra com “Salvar plano”.</p>
            </div>
          </div>
        )}

        {/* Kit */}
        {aba === "kit" && (
          <div className="bg-card border border-border rounded-xl p-4">
            <div className="flex items-center justify-between mb-2"><h3 className="text-sm font-semibold">Kit de materiais previstos ({totalKit})</h3><span className="text-xs text-muted-foreground">custo estimado por execução: <b className="text-foreground">{custoKit.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</b>{faltaKit > 0 && <span className="text-warning"> · {faltaKit} item(ns) sem saldo suficiente</span>}</span></div>
            <div className="space-y-1.5">
              {tarefas.some((t) => t.materiais.length > 0) && (
                <div className="rounded-md border border-border/60 bg-muted/20 p-2 mb-2 space-y-1">
                  <p className="text-[11px] text-muted-foreground">Itens das atividades do checklist (edite na aba Checklist):</p>
                  {tarefas.flatMap((t, i) => t.materiais.map((m) => (
                    <div key={m.itemId} className="flex items-center gap-2 text-sm"><span className="flex-1">{m.rotulo}</span><EstoqueItem e={p.estoque[m.itemId]} qtd={Number(m.quantidade) || 0} /><span className="text-xs text-muted-foreground">{m.quantidade} · atividade {i + 1}{t.descricao ? ` — ${t.descricao.slice(0, 40)}` : ""}</span></div>
                  )))}
                </div>
              )}
              {mats.length > 0 && tarefas.some((t) => t.materiais.length > 0) && <p className="text-[11px] text-muted-foreground">Kit geral (sem atividade):</p>}
              {mats.map((m, i) => (
                <div key={m.itemId} className="flex items-center gap-2 text-sm">
                  <span className="flex-1">{m.rotulo}</span>
                  <EstoqueItem e={p.estoque[m.itemId]} qtd={Number(m.quantidade) || 0} />
                  <SelectMenu value={String(m.multiplo)} onChange={(v) => { const n = [...mats]; n[i] = { ...m, multiplo: Number(v) }; setMats(n); }} options={opcoesMultiplo} triggerClassName={cn("h-8 text-xs w-40", m.multiplo > 1 && "text-info")} />
                  <Input className="h-8 w-24 text-xs" inputMode="decimal" value={m.quantidade} onChange={(e) => { const n = [...mats]; n[i] = { ...m, quantidade: e.target.value }; setMats(n); }} />
                  <button onClick={() => setMats(mats.filter((_, k) => k !== i))} className="text-muted-foreground hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <div className="w-full max-w-md"><ComboboxWithCreate value="" onChange={(v) => { const n = addItem(mats, v); if (n) setMats(n); }} options={opcoesItens} disabledValues={Array.from(itensUsados)} placeholder="Adicionar produto ao kit geral…" /></div>
              <p className="text-[11px] text-muted-foreground">O kit aparece na OS como “previsto”; a baixa real é pela requisição vinculada à OS. Entra com “Salvar plano”.</p>
            </div>
          </div>
        )}

        {/* Histórico de OS */}
        {aba === "historico" && (
          <div className="bg-card border border-border rounded-xl p-4">
            <h3 className="text-sm font-semibold mb-2">Histórico de OS do plano</h3>
            {p.ordens.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma OS gerada ainda.</p> : (
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="text-left py-1">OS</th><th className="text-left py-1">Ativo</th><th className="text-left py-1">Programada</th><th className="text-left py-1">Concluída</th><th className="text-left py-1">Status</th></tr></thead>
                <tbody>{p.ordens.map((o) => (
                  <tr key={o.id} className="border-t border-border/60">
                    <td className="py-1.5"><Link href={`/pcm/os/${o.id}`} className="text-info hover:underline">{o.numero}</Link></td>
                    <td className="py-1.5 text-xs">{o.ativo?.tag ?? "—"}</td>
                    <td className="py-1.5 text-xs">{fmtData(o.programadaPara ?? o.createdAt)}</td>
                    <td className="py-1.5 text-xs">{fmtData(o.concluidaEm)}</td>
                    <td className="py-1.5"><StatusOSBadge s={o.status} /></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            {p.ordens.length >= 30 && <p className="text-[11px] text-muted-foreground mt-2">Mostrando as 30 mais recentes.</p>}
          </div>
        )}
      </div>

      <Dialog open={!!copiar} onOpenChange={(v) => !v && setCopiar(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader><DialogTitle>Copiar checklist de outro plano</DialogTitle></DialogHeader>
          {copiar && <>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input autoFocus value={copiar.busca} onChange={(e) => setCopiar({ ...copiar, busca: e.target.value })} placeholder="Buscar plano…" className="h-9 w-full pl-8 pr-2 text-sm border border-border rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-info/50" />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border border border-border rounded-lg">
              {copiar.planos.filter((x) => !copiar.busca || `${x.codigo} ${x.nome}`.toLowerCase().includes(copiar.busca.toLowerCase())).map((x) => (
                <button key={x.id} type="button" disabled={copiando} onClick={() => copiarDe(x.id)} className="w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2 disabled:opacity-50">
                  <span className="font-mono text-xs text-muted-foreground">{x.codigo}</span><span className="flex-1">{x.nome}</span><span className="text-xs text-muted-foreground">{x._count.tarefas} itens</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">Os itens entram no fim do checklist (com os materiais das atividades). Nada é salvo até “Salvar plano”.</p>
          </>}
        </DialogContent>
      </Dialog>

      <PlanoAplicacaoDialog
        planoId={id} regras={regras} aplicacao={dialogApl.aplicacao} ativos={lk.ativos} open={dialogApl.open}
        onClose={() => setDialogApl({ open: false, aplicacao: null })}
        onSaved={(aviso) => { setDialogApl({ open: false, aplicacao: null }); setMsg(""); setOk(aviso ? `Aplicação salva. ${aviso}` : "Aplicação salva."); load(); onMudou?.(); }}
        onAjustarPlano={irParaDadosDoPlano}
      />
    </div>
  );
}
