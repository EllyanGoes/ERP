"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import FiltroPeriodo, { type DateRange } from "@/components/shared/FiltroPeriodo";
import Dica from "@/components/shared/Dica";
import EscClose from "@/components/shared/EscClose";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { corArea, iconeArea } from "@/lib/pcp/area-visual";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import { useFilterBar, FilterBarToggle, FilterBarChips, CHIP_TRIGGER, type FiltroChip } from "@/components/shared/FilterBar";
import PrintButton from "@/components/shared/PrintButton";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Loader2, Factory, RefreshCw, Download } from "lucide-react";
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";

// Cores dos gráficos (pares validados p/ daltonismo e contraste nos 2 temas):
// produzido = ciano do PCP; perda = âmbar (tabelas/empilhado); quebra = vermelho (linha).
const COR_PRODUZIDO = "#0891b2";
const COR_QUEBRA = "#dc2626";
const COR_VEICULOS = "#7c3aed";

type ProdutoLinha = { itemId: string; codigo: string; descricao: string; unidade?: string | null; pecas: number; paletes: number; perda: number; ops: number };
type AreaLinha = { area: string; sequencia: number; ops: number; pecas: number; paletes: number; perda: number; vagoes: number | null; vagonetas: number | null; produtos: ProdutoLinha[] };
type DiaLinha = { dia: string; area: string; pecas: number; paletes: number; perda: number; veiculos: number };
type OpDia = { dia: string; area: string; id: string; numero: string; fluxo?: string | null; vagoes?: number; vagonetas?: number; hora: string | null; apontadoPor: string | null; pecas: number; paletes: number; perda: number; veiculos: number; produtos: string };
type LinhaBase = { dia: string; numero: string; fluxo: string | null; area: string; sequencia: number; codigo: string; descricao: string; unidade: string | null; quantidade: number; paletes: number; perda: number; hora: string | null; apontadoPor: string | null };
type FluxoOpt = { id: string; nome: string };

const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const n1 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const hoje = () => new Date().toISOString().slice(0, 10);
const inicioMes = () => `${new Date().toISOString().slice(0, 8)}01`;
// % de perda sobre o APONTADO REAL (produzido), não sobre o planejado/descarregado.
const pctPerda = (pecas: number, perda: number) =>
  pecas > 0 && perda > 0 ? `${((perda / pecas) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—";

export default function RelatorioProducaoPage() {
  useTabTitle("Relatório de Produção");
  const [fluxos, setFluxos] = useState<FluxoOpt[]>([]);
  const [fluxoId, setFluxoId] = usePersistedState("rel-producao-fluxo", "");
  // Filtro de PERÍODO (1º clique = início, 2º = fim); vazio = mês atual até hoje.
  // Persistido por usuário — trocar de página e voltar mantém o período escolhido.
  const [periodo, setPeriodo] = usePersistedState<DateRange>("rel-producao-periodo", { from: "", to: "" });
  const from = periodo.from || inicioMes();
  const to = periodo.to || periodo.from || hoje();
  const [areas, setAreas] = useState<AreaLinha[] | null>(null);
  const [porDia, setPorDia] = useState<DiaLinha[]>([]);
  const [opsDia, setOpsDia] = useState<OpDia[]>([]);
  const [linhasBase, setLinhasBase] = useState<LinhaBase[]>([]);
  // Último dia com produção registrada (qualquer período) — explica o gráfico vazio.
  const [ultimaProducao, setUltimaProducao] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  // Área selecionada — as ABAS (mesmo padrão do Fluxo de Produção) escolhem a área.
  const [areaSel, setAreaSel] = usePersistedState("rel-producao-area", "");
  // Agrupamento do gráfico: colunas por dia, mês ou ano.
  const [granularidade, setGranularidade] = usePersistedState<"dia" | "mes" | "ano">("rel-producao-gran", "dia");
  // Dia clicado no gráfico → pop-up com o resumo das OPs.
  const [diaPopup, setDiaPopup] = useState<string | null>(null);
  // Séries ocultas no gráfico diário — clique na legenda esconde/mostra a série.
  const [seriesOcultas, setSeriesOcultas] = usePersistedState<Record<string, boolean>>("rel-producao-series", {});
  const toggleSerie = (dataKey?: unknown) => {
    if (typeof dataKey !== "string" || !dataKey) return;
    setSeriesOcultas((s) => ({ ...s, [dataKey]: !s[dataKey] }));
  };

  useEffect(() => {
    fetch("/api/pcp/fluxos").then((r) => r.json()).then((j) => setFluxos((j.data ?? []).map((f: { id: string; nome: string }) => ({ id: f.id, nome: f.nome })))).catch(() => {});
  }, []);

  // Áreas (chips) vêm das ETAPAS DO FLUXO — ficam visíveis mesmo sem produção
  // no período (antes vinham dos dados e sumiam quando o relatório voltava vazio).
  const [areasFluxo, setAreasFluxo] = useState<string[]>([]);
  // Sem fluxo escolhido, as abas vêm do 1º fluxo (senão sumiam sem dados no período).
  const fluxoAbas = fluxoId || fluxos[0]?.id || "";
  useEffect(() => {
    if (!fluxoAbas) { setAreasFluxo([]); return; }
    fetch(`/api/pcp/ordens/area/abas?fluxoId=${fluxoAbas}`)
      .then((r) => r.json())
      .then((j) => setAreasFluxo(((j.areas ?? []) as { nome: string; centroTrabalho: string | null }[]).map((a) => a.centroTrabalho ?? a.nome)))
      .catch(() => setAreasFluxo([]));
  }, [fluxoAbas]);

  // Chips: etapas do fluxo (estáveis) ou, sem fluxo selecionado, as áreas com dados.
  // Etapas do fluxo + áreas com dados que não estejam nele (outros fluxos).
  const chipsAreas = [...areasFluxo, ...(areas ?? []).map((a) => a.area).filter((a) => !areasFluxo.includes(a))];
  // Sem chip "Todas as áreas": garante uma área válida selecionada.
  useEffect(() => {
    if (!chipsAreas.length) return;
    if (!areaSel || !chipsAreas.includes(areaSel)) setAreaSel(chipsAreas[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chipsAreas.join("|")]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const params = new URLSearchParams();
      if (fluxoId) params.set("fluxoId", fluxoId);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const r = await fetch(`/api/pcp/relatorios/producao?${params.toString()}`);
      const j = await r.json();
      setAreas(j.data ?? []);
      setPorDia(j.porDia ?? []);
      setOpsDia(j.ops ?? []);
      setLinhasBase(j.linhas ?? []);
      setUltimaProducao(j.ultimaProducao ?? null);
    } finally { setCarregando(false); }
  }, [fluxoId, from, to]);
  useEffect(() => { carregar(); }, [carregar]);

  // Atualiza SOZINHO: ao voltar o foco/visibilidade para a aba e a cada 60s —
  // apontamentos feitos no Fluxo de Produção aparecem sem clicar em Atualizar.
  // Pausa com a aba oculta; a carga inicial já vem do efeito acima.
  usePollingVisivel(carregar, 60_000, true, false);

  // Totais da ÁREA selecionada — os cards do topo batem com a tabela abaixo
  // (antes somavam todas as etapas e confundiam: 780k "produzido" era a soma
  // de conformação+secagem+queima+embalar, não a produção final).
  const areaAtual = (areas ?? []).find((a) => a.area === areaSel) ?? null;
  const totalPecas = areaAtual?.pecas ?? 0;
  const totalPerda = areaAtual?.perda ?? 0;
  // Unidade da área: Preparação/Mistura produzem em LOTE (não em peças) — se
  // todos os produtos da área têm a mesma unidade, usa a dela; senão "pç".
  const unidadeArea = (() => {
    const us = new Set((areaAtual?.produtos ?? []).map((p) => p.unidade || "pç"));
    return us.size === 1 ? Array.from(us)[0].toLowerCase() : "pç";
  })();

  // Série do gráfico agrupada por DIA, MÊS ou ANO (buckets sem produção entram
  // zerados p/ o eixo do tempo ser honesto), filtrada pela área da aba.
  const serieDias = useMemo(() => {
    if (!from || !to) return [];
    // Chave do bucket: dia = "YYYY-MM-DD"; mês = "YYYY-MM"; ano = "YYYY".
    const chave = (iso: string) => (granularidade === "ano" ? iso.slice(0, 4) : granularidade === "mes" ? iso.slice(0, 7) : iso);
    const rotulo = (k: string) => (granularidade === "ano" ? k : granularidade === "mes" ? `${k.slice(5, 7)}/${k.slice(0, 4)}` : `${k.slice(8, 10)}/${k.slice(5, 7)}`);
    const mapa = new Map<string, { pecas: number; paletes: number; perda: number; veiculos: number }>();
    for (const d of porDia) {
      if (areaSel && d.area !== areaSel) continue;
      const k = chave(d.dia);
      const cur = mapa.get(k) ?? { pecas: 0, paletes: 0, perda: 0, veiculos: 0 };
      cur.pecas += d.pecas; cur.paletes += d.paletes ?? 0; cur.perda += d.perda; cur.veiculos += d.veiculos;
      mapa.set(k, cur);
    }
    const out: { dia: string; label: string; producao: number; paletes: number; quebra: number; veiculos: number }[] = [];
    const ini = new Date(`${from}T12:00:00`);
    const fim = new Date(`${to}T12:00:00`);
    const vistos = new Set<string>();
    for (let t = ini.getTime(); t <= fim.getTime() && out.length < 190; t += 86400000) {
      const iso = new Date(t).toISOString().slice(0, 10);
      const k = chave(iso);
      if (vistos.has(k)) continue;
      vistos.add(k);
      const v = mapa.get(k);
      out.push({ dia: k, label: rotulo(k), producao: v?.pecas ?? 0, paletes: v?.paletes ?? 0, quebra: v?.perda ?? 0, veiculos: v?.veiculos ?? 0 });
    }
    return out;
  }, [porDia, areaSel, from, to, granularidade]);
  const temProducao = serieDias.some((d) => d.producao > 0 || d.quebra > 0);
  // Áreas sem vagão/vagoneta (Preparação, Mistura…) não ganham o eixo da direita.
  const temVeiculos = serieDias.some((d) => d.veiculos > 0);
  // Poucas colunas (mês/ano) ficam largas; muitas (dia) ficam finas.
  const larguraBarra = serieDias.length <= 6 ? 72 : serieDias.length <= 31 ? 32 : 16;
  const fmtEixo = (v: number) => v.toLocaleString("pt-BR", { notation: v >= 10000 ? "compact" : "standard" });
  const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

  // Download da BASE do período (todas as áreas, não só a aba): planilha com
  // 3 abas — linhas OP×área×produto, etapas por OP (vagões) e resumo por produto.
  // xlsx carregado só no clique (não pesa no bundle da tela).
  const [baixando, setBaixando] = useState(false);
  async function baixarBase() {
    setBaixando(true);
    try {
      const XLSX = await import("xlsx");
      const data = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
      const pct = (q: number, p: number) => (q > 0 ? Math.round((p / q) * 10000) / 100 : null);
      const ordenar = <T extends { dia: string; numero: string }>(xs: T[]) => [...xs].sort((a, b) => a.dia.localeCompare(b.dia) || a.numero.localeCompare(b.numero));
      const base = ordenar(linhasBase).map((l) => ({
        "Data": data(l.dia), "OP": l.numero, "Fluxo": l.fluxo ?? "", "Área": l.area, "Etapa (seq.)": l.sequencia,
        "Código": l.codigo, "Produto": l.descricao, "Un.": l.unidade ?? "",
        "Quantidade": l.quantidade, "Paletes": l.paletes, "Perda": l.perda, "% perda": pct(l.quantidade, l.perda),
        "Hora conclusão": l.hora ?? "", "Apontado por": l.apontadoPor ?? "",
      }));
      const etapas = ordenar(opsDia).map((o) => ({
        "Data": data(o.dia), "OP": o.numero, "Fluxo": o.fluxo ?? "", "Área": o.area,
        "Quantidade": o.pecas, "Paletes": o.paletes, "Perda": o.perda, "% perda": pct(o.pecas, o.perda),
        "Vagões": o.vagoes ?? 0, "Vagonetas": o.vagonetas ?? 0,
        "Hora conclusão": o.hora ?? "", "Apontado por": o.apontadoPor ?? "", "Produtos": o.produtos,
      }));
      const resumo = (areas ?? []).flatMap((a) => a.produtos.map((p) => ({
        "Área": a.area, "Código": p.codigo, "Produto": p.descricao, "Un.": p.unidade ?? "",
        "OPs": p.ops, "Quantidade": p.pecas, "Paletes": p.paletes, "Perda": p.perda, "% perda": pct(p.pecas, p.perda),
      })));
      const wb = XLSX.utils.book_new();
      const aba = (linhas: Record<string, unknown>[], nome: string) => {
        const ws = XLSX.utils.json_to_sheet(linhas.length ? linhas : [{ "Sem dados no período": "" }]);
        const chaves = Object.keys(linhas[0] ?? {});
        ws["!cols"] = chaves.map((k) => ({ wch: Math.min(60, Math.max(k.length, ...linhas.map((l) => String(l[k] ?? "").length)) + 2) }));
        XLSX.utils.book_append_sheet(wb, ws, nome);
      };
      aba(base, "Base");
      aba(etapas, "Etapas por OP");
      aba(resumo, "Resumo por produto");
      XLSX.writeFile(wb, `producao_${from}_a_${to}.xlsx`);
    } finally { setBaixando(false); }
  }

  // Barra de filtros padrão (shared/FilterBar): o período fica na toolbar
  // (insumo principal — vazio = mês atual); o fluxo de produção vira chip.
  const filterBar = useFilterBar("pcp:rel-producao:filtros", ["fluxo"]);
  const chipsFiltro: FiltroChip[] = [
    {
      key: "fluxo", label: "Fluxo de produção",
      icon: <Factory className="w-4 h-4 text-muted-foreground" />,
      disponivel: fluxos.length > 0,
      ativo: fluxoId !== "",
      limpar: () => setFluxoId(""),
      render: () => (
        <ComboboxWithCreate
          value={fluxoId}
          onChange={setFluxoId}
          allowNone
          noneLabel="Todos os fluxos"
          placeholder="Fluxo de produção"
          triggerClassName={cn(CHIP_TRIGGER, "w-auto max-w-[16rem] border-border bg-card")}
          menuMinWidth={280}
          options={fluxos.map((f) => ({ value: f.id, label: f.nome }))}
        />
      ),
    },
  ];

  return (
    <div>
      {/* Sem PageHeader: aproveitamento de tela — o Imprimir mora na linha de filtros. */}
      <div className="px-8 pt-4 pb-10 space-y-4">
        {/* Toolbar enxuta (estilo Notion): período + funil + atualizar + totais;
            o fluxo de produção vira chip na linha abaixo. */}
        <div className="no-print space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[15rem]">
              <FiltroPeriodo rotulo="Período" textoVazio="mês atual" de={periodo.from} ate={periodo.to} onChange={(d, a) => setPeriodo({ from: d, to: a })} />
            </div>
            {/* Funil: mostra/esconde a linha de chips (filtros seguem ativos). */}
            <FilterBarToggle bar={filterBar} chips={chipsFiltro} />
            <button onClick={carregar} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted">
              <RefreshCw className={carregando ? "w-4 h-4 animate-spin" : "w-4 h-4"} /> Atualizar
            </button>
            {/* Totais do período, ao lado do Atualizar. */}
            <div className="flex items-center gap-3 ml-2">
              <div className="rounded-lg border border-border bg-card px-3 py-1">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">Produzido</p>
                <p className="text-sm font-bold tabular-nums text-foreground leading-tight">{n(totalPecas)} <span className="text-[10px] font-normal text-muted-foreground">{unidadeArea}</span></p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-1">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">Perda</p>
                <p className="text-sm font-bold tabular-nums text-amber-600 leading-tight">{n(totalPerda)} <span className="text-[10px] font-normal text-muted-foreground">{unidadeArea} · {pctPerda(totalPecas, totalPerda)}</span></p>
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button onClick={baixarBase} disabled={baixando || carregando || !linhasBase.length}
                title="Baixa em Excel a base do período (todas as áreas): linhas por OP e produto, etapas e resumo"
                className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted disabled:opacity-50">
                {baixando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Baixar base
              </button>
              <PrintButton />
            </div>
          </div>
          {/* Linha de CHIPS de filtro (padrão do sistema — shared/FilterBar). */}
          <FilterBarChips bar={filterBar} chips={chipsFiltro} />
        </div>

        {/* Abas por ÁREA (mesmo padrão do Fluxo de Produção: ícone colorido +
            tooltip) + agrupamento do gráfico (dia/mês/ano) à direita. */}
        <div className="no-print flex border-b border-border">
          {chipsAreas.map((nome, i) => {
            const cor = corArea(i);
            const Icone = iconeArea(nome);
            const ativa = areaSel === nome;
            return (
              <Dica key={nome} label={nome}>
              <button onClick={() => setAreaSel(nome)}
                className={cn("px-3.5 py-2.5 border-b-2 -mb-px whitespace-nowrap transition-colors inline-flex items-center gap-1.5",
                  ativa ? cn(cor.borda, cor.txt) : "border-transparent hover:bg-muted/60")}>
                <Icone className={cn("w-5 h-5", cor.txt)} />
              </button>
              </Dica>
            );
          })}
          {/* Agrupamento das colunas do gráfico */}
          <div className="ml-auto flex items-center self-center pb-1">
            <div className="flex rounded-lg border border-border p-0.5 text-xs">
              {([["dia", "Dia"], ["mes", "Mês"], ["ano", "Ano"]] as const).map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setGranularidade(k)}
                  className={cn("px-2.5 py-1 rounded-md transition-colors", granularidade === k ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground")}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── Gráfico da área selecionada ─────────────────────────────────────── */}
        {(
          <div className="rounded-xl border border-border bg-card px-4 pt-4 pb-2">
            {!temProducao ? (
              <div className="py-16 text-center space-y-1">
                <p className="text-sm text-foreground">Nenhuma produção apontada{areaSel ? ` em ${areaSel}` : ""} neste período.</p>
                {ultimaProducao && (
                  <p className="text-xs text-muted-foreground">
                    Último apontamento registrado: <b>{dataBR(ultimaProducao)}</b>
                    {ultimaProducao < from ? (
                      <> — <button type="button" className="text-cyan-600 hover:underline" onClick={() => setPeriodo({ from: `${ultimaProducao.slice(0, 8)}01`, to: ultimaProducao })}>ver esse mês</button></>
                    ) : null}
                  </p>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={340}>
                <ComposedChart data={serieDias} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap="18%" style={{ cursor: "pointer" }}
                  onClick={(e) => { const dia = (e as { activePayload?: { payload?: { dia?: string } }[] })?.activePayload?.[0]?.payload?.dia; if (dia) setDiaPopup(dia); }}>
                  <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.18} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={18} />
                  <YAxis yAxisId="pecas" width={56} tick={{ fontSize: 11, fill: "#94a3b8" }} tickFormatter={fmtEixo} axisLine={false} tickLine={false} />
                  {temVeiculos && (
                    <YAxis yAxisId="veiculos" orientation="right" width={44} allowDecimals={false} tick={{ fontSize: 11, fill: COR_VEICULOS }} axisLine={false} tickLine={false} />
                  )}
                  <Tooltip
                    cursor={{ fill: "#94a3b8", fillOpacity: 0.08 }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const p = (payload[0]?.payload ?? {}) as { producao?: number; paletes?: number; quebra?: number; veiculos?: number };
                      return (
                        <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-md space-y-0.5" style={{ fontSize: 12 }}>
                          <p className="font-medium text-foreground">{granularidade === "dia" ? "Dia" : granularidade === "mes" ? "Mês" : "Ano"} {label}</p>
                          <p style={{ color: COR_PRODUZIDO }}>Produção: {n(p.producao ?? 0)} {unidadeArea}{p.paletes ? <> · <b>{n1(p.paletes)} paletes</b></> : null}</p>
                          <p style={{ color: COR_QUEBRA }}>Quebra: {n(p.quebra ?? 0)} {unidadeArea}{(p.producao ?? 0) > 0 && (p.quebra ?? 0) > 0 ? ` (${pctPerda(p.producao ?? 0, p.quebra ?? 0)})` : ""}</p>
                          {temVeiculos && <p style={{ color: COR_VEICULOS }}>Vagões descarregados: {p.veiculos ?? 0}</p>}
                          <p className="text-[11px] text-muted-foreground pt-0.5">Clique na coluna para ver as OPs</p>
                        </div>
                      );
                    }}
                  />
                  {/* Legenda CLICÁVEL: esconde/mostra a série (ex.: tirar os vagões do gráfico). */}
                  <Legend
                    onClick={(e) => toggleSerie((e as { dataKey?: unknown })?.dataKey)}
                    formatter={(v: string, entry) => {
                      const key = (entry as { dataKey?: unknown })?.dataKey;
                      const oculta = typeof key === "string" && seriesOcultas[key];
                      return <span style={{ color: oculta ? "#cbd5e1" : "#64748b", fontSize: 12, cursor: "pointer", textDecoration: oculta ? "line-through" : "none" }}>{v}</span>;
                    }}
                  />
                  <Bar yAxisId="pecas" name={`Produção (${unidadeArea})`} dataKey="producao" stackId="p" fill={COR_PRODUZIDO} maxBarSize={larguraBarra} hide={!!seriesOcultas.producao} />
                  <Bar yAxisId="pecas" name={`Quebra (${unidadeArea})`} dataKey="quebra" stackId="p" fill={COR_QUEBRA} radius={[4, 4, 0, 0]} maxBarSize={larguraBarra} hide={!!seriesOcultas.quebra} />
                  {/* Vagões em LINHA no eixo da direita — como barra parecia outra produção do mesmo tamanho. */}
                  {temVeiculos && (
                    <Line yAxisId="veiculos" name="Vagões descarregados (eixo à direita)" dataKey="veiculos" type="monotone" stroke={COR_VEICULOS} strokeWidth={2}
                      dot={{ r: serieDias.length > 31 ? 0 : 3, fill: COR_VEICULOS }} activeDot={{ r: 4 }} hide={!!seriesOcultas.veiculos} />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        )}

        {/* Pop-up: resumo das OPs do bucket clicado (dia, mês ou ano) */}
        {diaPopup && (() => {
          // Prefixo casa a granularidade: "YYYY-MM-DD" (dia), "YYYY-MM" (mês), "YYYY" (ano).
          const doDia = opsDia.filter((o) => o.dia.startsWith(diaPopup) && (!areaSel || o.area === areaSel));
          const tot = doDia.reduce((s, o) => ({ pecas: s.pecas + o.pecas, paletes: s.paletes + (o.paletes ?? 0), perda: s.perda + o.perda, veiculos: s.veiculos + o.veiculos }), { pecas: 0, paletes: 0, perda: 0, veiculos: 0 });
          const [y, m, d] = diaPopup.split("-");
          const tituloPeriodo = d ? `${d}/${m}/${y}` : m ? `${m}/${y}` : y;
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDiaPopup(null)}>
              <EscClose onClose={() => setDiaPopup(null)} />
              <div className="w-full max-w-3xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                    <Factory className="w-5 h-5 text-cyan-600" /> OPs de {tituloPeriodo}{areaSel ? ` — ${areaSel}` : ""}
                  </h2>
                  <button onClick={() => setDiaPopup(null)} className="text-muted-foreground hover:text-foreground text-sm">Fechar ✕</button>
                </div>
                <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                  {doDia.length} OP(s) · {n(tot.pecas)} pç · {n1(tot.paletes)} paletes · quebra {n(tot.perda)} pç ({pctPerda(tot.pecas, tot.perda)}){tot.veiculos ? ` · ${tot.veiculos} vagões descarregados` : ""}
                </p>
                {doDia.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">Nenhuma OP concluída neste dia.</p>
                ) : (
                  <div className="mt-3 rounded-lg border border-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground bg-muted border-b border-border">
                          <th className="px-3 py-1.5 font-semibold">OP</th>
                          <th className="px-3 py-1.5 font-semibold">Área</th>
                          <th className="px-3 py-1.5 font-semibold">Produtos (real)</th>
                          <th className="px-3 py-1.5 font-semibold text-right">Paletes</th>
                          <th className="px-3 py-1.5 font-semibold text-right">Quebra</th>
                          <th className="px-3 py-1.5 font-semibold text-right">Vagões</th>
                          <th className="px-3 py-1.5 font-semibold text-right">Hora</th>
                        </tr>
                      </thead>
                      <tbody>
                        {doDia.map((o) => (
                          <tr key={`${o.id}-${o.area}`} className="border-b border-border/60 last:border-0">
                            <td className="px-3 py-1.5"><a href={`/pcp/ordens/${o.id}`} className="font-mono text-cyan-600 hover:underline">{o.numero}</a></td>
                            <td className="px-3 py-1.5 text-muted-foreground">{o.area}</td>
                            <td className="px-3 py-1.5">{o.produtos || "—"}{o.apontadoPor ? <span className="text-muted-foreground"> · {o.apontadoPor}</span> : null}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{o.paletes ? n1(o.paletes) : "—"}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-amber-600">{o.perda ? n(o.perda) : "—"}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{o.veiculos || "—"}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{o.hora ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* ── Tabela da ÁREA selecionada (imprimível), abaixo do gráfico ────── */}
        <div className="print-area space-y-4">
          {carregando && areas === null ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : !areas || areas.length === 0 ? (
            <div className="rounded-xl border border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
              Nenhuma etapa concluída no período/fluxo selecionado.
            </div>
          ) : (
            <>
              {areas.filter((a) => a.area === areaSel).map((a) => (
                <div key={a.area} className="rounded-xl border border-border bg-card overflow-hidden" style={{ breakInside: "avoid" }}>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 border-b border-border bg-muted/60">
                    <h2 className="font-bold text-sm text-foreground uppercase tracking-wide flex items-center gap-2">
                      <Factory className="w-4 h-4 text-cyan-600" /> {a.area}
                    </h2>
                    <span className="text-xs text-muted-foreground">{a.ops} OP(s)</span>
                    <div className="ml-auto flex items-center gap-4 text-xs tabular-nums">
                      <span className="text-foreground font-semibold">{n(a.pecas)} {unidadeArea}</span>
                      {a.paletes ? <span className="text-muted-foreground">{n1(a.paletes)} paletes</span> : null}
                      <span className="text-amber-600">perda {n(a.perda)} {unidadeArea} ({pctPerda(a.pecas, a.perda)})</span>
                      {a.vagoes ? <span className="text-muted-foreground">{a.vagoes} vagões</span> : null}
                      {a.vagonetas ? <span className="text-muted-foreground">{a.vagonetas} vagonetas</span> : null}
                    </div>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border">
                        <th className="px-5 py-2 font-semibold">Produto</th>
                        <th className="px-3 py-2 font-semibold text-right">OPs</th>
                        <th className="px-3 py-2 font-semibold text-right">Quantidade</th>
                        <th className="px-3 py-2 font-semibold">Un.</th>
                        <th className="px-3 py-2 font-semibold text-right">Paletes</th>
                        <th className="px-3 py-2 font-semibold text-right">Perda</th>
                        <th className="px-5 py-2 font-semibold text-right">% perda</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.produtos.map((p) => (
                        <tr key={p.itemId} className="border-b border-border/60 last:border-0">
                          <td className="px-5 py-2"><span className="font-mono text-xs text-muted-foreground mr-2">{p.codigo}</span>{p.descricao}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{p.ops}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-medium">{n(p.pecas)}</td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{p.unidade ?? "pç"}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{p.paletes ? n1(p.paletes) : "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-amber-600">{p.perda ? n(p.perda) : "—"}</td>
                          <td className="px-5 py-2 text-right tabular-nums text-amber-600">{pctPerda(p.pecas, p.perda)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
