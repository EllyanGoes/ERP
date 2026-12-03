"use client";

// Mapa de Áreas — tela cheia estilo Google Earth: satélite/ruas/topo, relevo 3D,
// camadas e polígonos (imóveis, jazidas, APP…), importar KML/SHP/GeoJSON/planilha,
// desenhar/editar, régua, exportar KML/GeoJSON e comparar áreas (soma/diferença).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft, ChevronRight, Crosshair, Download, Focus, Globe2, Layers, Loader2, Map as MapIcon, Maximize, Minimize, Mountain,
  MousePointer2, PenLine, Plus, Ruler, Satellite, Search, Square, SquareDashed, Trash2, Upload, X, Check, Pentagon,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SelectMenu from "@/components/shared/SelectMenu";
import SeletorVisao, { type OpcaoVisao } from "@/components/shared/SeletorVisao";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { bboxDe, fmtAreaM2, fmtDistancia, fmtHa, parseCoordenada, type GeometriaArea } from "@/lib/mapa/geo";
import MapaCanvas, { type AreaNoMapa, type EstatDesenho, type InfoImagem, type MapaBase, type MapaCanvasHandle, type ModoDesenho, vistaSalva } from "./MapaCanvas";
import PainelImportar from "./PainelImportar";
import PainelArea, { exportarAreas } from "./PainelArea";
import {
  api, CAMADAS_SUGERIDAS, CORES_COMPARACAO, corDaArea, jsonInit, SEM_CAMADA, type Area, type Camada, type Opcoes,
} from "./tipos";

const SANTANA: [number, number] = [-51.18, -0.058];

const BASES: readonly OpcaoVisao<MapaBase>[] = [
  { key: "satelite", label: "Satélite", icon: Satellite },
  { key: "satelite-rotulos", label: "Satélite + rótulos", icon: Globe2 },
  { key: "ruas", label: "Ruas (OpenStreetMap)", icon: MapIcon },
  { key: "topo", label: "Topográfico", icon: Mountain },
];

type Vista = { tipo: "lista" } | { tipo: "area"; id: string } | { tipo: "importar" } | { tipo: "nova" };
type Sessao = null | { tipo: "nova" } | { tipo: "editar"; areaId: string } | { tipo: "medir-dist" } | { tipo: "medir-area" };
const ESTAT_ZERO: EstatDesenho = { poligonos: 0, areaHa: 0, perimetroM: 0, distanciaM: 0, areaMedidaM2: 0 };

// Cache em memória (nível de módulo — sobrevive a sair e voltar à tela): a
// tela abre na hora com o último dado e revalida em segundo plano.
let cacheDados: { camadas: Camada[]; areas: Area[] } | null = null;
let cacheOpcoes: Opcoes | null = null;

type EstadoCaixa = "sim" | "nao" | "parcial";
/** Caixa de seleção de 3 estados (marcada / desmarcada / parcial), como no Google Earth. */
function CaixaTri({ estado, onChange }: { estado: EstadoCaixa; onChange: (v: boolean) => void }) {
  return (
    <input type="checkbox" className="w-3.5 h-3.5 accent-info cursor-pointer shrink-0" checked={estado === "sim"}
      ref={(el) => { if (el) el.indeterminate = estado === "parcial"; }}
      onChange={() => onChange(estado !== "sim")} onClick={(e) => e.stopPropagation()} />
  );
}

export default function MapaAreasApp() {
  const mapa = useRef<MapaCanvasHandle>(null);
  // Tela cheia "de verdade" do navegador + o app ocupando a janela (fixed): os
  // menus/diálogos do sistema abrem em portal no <body>, então não dá para pôr
  // só o mapa em fullscreen (eles sumiriam).
  const [telaCheia, setTelaCheia] = useState(false);
  useEffect(() => {
    const sair = () => { if (!document.fullscreenElement) setTelaCheia(false); };
    document.addEventListener("fullscreenchange", sair);
    return () => document.removeEventListener("fullscreenchange", sair);
  }, []);
  function alternarTelaCheia() {
    if (telaCheia) {
      setTelaCheia(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    } else {
      setTelaCheia(true);
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  const [camadas, setCamadas] = useState<Camada[]>(() => cacheDados?.camadas ?? []);
  const [areas, setAreas] = useState<Area[]>(() => cacheDados?.areas ?? []);
  const [opcoes, setOpcoes] = useState<Opcoes | null>(() => cacheOpcoes);
  const [carregando, setCarregando] = useState(() => !cacheDados);
  const [infoImagem, setInfoImagem] = useState<InfoImagem | null>(null);
  useEffect(() => { cacheDados = { camadas, areas }; }, [camadas, areas]);
  useEffect(() => { if (opcoes) cacheOpcoes = opcoes; }, [opcoes]);
  const [erro, setErro] = useState("");

  const [painel, setPainel] = usePersistedState<boolean>("mapa:painel", true);
  const [base, setBase] = usePersistedState<MapaBase>("mapa:base", "satelite");
  const [relevo, setRelevo] = usePersistedState<boolean>("mapa:relevo", false);
  const [visOverride, setVisOverride] = usePersistedState<Record<string, boolean>>("mapa:camadasVisiveis", {});
  const [busca, setBusca] = useState("");
  const [vista, setVista] = useState<Vista>({ tipo: "lista" });
  const [sessao, setSessao] = useState<Sessao>(null);
  const [modo, setModo] = useState<ModoDesenho>("static");
  const [estat, setEstat] = useState<EstatDesenho>(ESTAT_ZERO);
  const [preview, setPreview] = useState<GeometriaArea[]>([]);
  const [comparar, setComparar] = useState<string[]>([]);
  const [modoComparar, setModoComparar] = useState(false);
  // Visibilidade por área (além da camada) e pastas abertas — como no Google Earth.
  const [areaVisOverride, setAreaVisOverride] = usePersistedState<Record<string, boolean>>("mapa:areasVisiveis", {});
  const [pastaAberta, setPastaAberta] = usePersistedState<Record<string, boolean>>("mapa:pastasAbertas", {});
  const [coord, setCoord] = useState("");
  const [coordErro, setCoordErro] = useState(false);
  const [msg, setMsg] = useState("");

  // ── carga ──
  const carregar = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([
        api<{ data: Camada[] }>("/api/mapa/camadas"),
        api<{ data: Area[] }>("/api/mapa/areas"),
      ]);
      setCamadas(c.data); setAreas(a.data); setErro("");
      return a.data;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar o mapa.");
      return null;
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    void api<{ data: Opcoes }>("/api/mapa/opcoes").then((r) => setOpcoes(r.data)).catch(() => {});
  }, []);

  // 1ª carga: ?area=<id> voa até a área; senão enquadra tudo
  const primeiraRef = useRef(true);
  useEffect(() => {
    void carregar().then((lista) => {
      if (!lista || !primeiraRef.current) return;
      primeiraRef.current = false;
      const alvo = new URLSearchParams(window.location.search).get("area");
      const area = alvo ? lista.find((x) => x.id === alvo) : null;
      // espera o mapa terminar de montar
      const tentar = (n = 0) => {
        if (!mapa.current) { if (n < 40) setTimeout(() => tentar(n + 1), 100); return; }
        if (area) { setVista({ tipo: "area", id: area.id }); enquadrarAreas([area]); }
        // voltando à tela: o mapa já reabre na posição em que estava
        else if (lista.length && !vistaSalva()) enquadrarAreas(lista);
      };
      tentar();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function enquadrarAreas(lista: Area[], maxZoom = 17) {
    const bb = bboxDe(lista.map((a) => a.geojson.geometry));
    if (bb) setTimeout(() => mapa.current?.enquadrar(bb, maxZoom), 50);
  }

  // ── visibilidade de camadas ──
  const camadaVisivel = useCallback((id: string | null) => {
    const k = id ?? SEM_CAMADA;
    if (k in visOverride) return visOverride[k];
    return id ? camadas.find((c) => c.id === id)?.visivelPadrao ?? true : true;
  }, [visOverride, camadas]);

  const areaVisivel = useCallback((a: Area) => camadaVisivel(a.camadaId) && (areaVisOverride[a.id] ?? true), [camadaVisivel, areaVisOverride]);
  /** Estado da caixa de um grupo (camada ou "Meus lugares"). */
  function estadoGrupo(lista: Area[], camadaId?: string | null): EstadoCaixa {
    if (camadaId !== undefined && !camadaVisivel(camadaId)) return "nao";
    if (lista.length === 0) return camadaId !== undefined && camadaVisivel(camadaId) ? "sim" : "nao";
    const n = lista.filter(areaVisivel).length;
    return n === 0 ? "nao" : n === lista.length ? "sim" : "parcial";
  }
  /** Marca/desmarca um grupo inteiro: liga a(s) camada(s) e todas as áreas dela(s). */
  function marcarGrupo(camadaId: string | null, lista: Area[], v: boolean, todas = false) {
    const chaves = todas ? [...camadas.map((c) => c.id), SEM_CAMADA] : [camadaId ?? SEM_CAMADA];
    setVisOverride((o) => ({ ...o, ...Object.fromEntries(chaves.map((k) => [k, v])) }));
    setAreaVisOverride((o) => { const n = { ...o }; for (const a of lista) delete n[a.id]; return n; });
  }
  /** Marca uma área: se a camada estava oculta, liga a camada só com esta área. */
  function marcarArea(a: Area, v: boolean) {
    if (v && !camadaVisivel(a.camadaId)) {
      const irmas = areasDaCamada(a.camadaId ?? null);
      setVisOverride((o) => ({ ...o, [a.camadaId ?? SEM_CAMADA]: true }));
      setAreaVisOverride((o) => ({ ...o, ...Object.fromEntries(irmas.map((x) => [x.id, x.id === a.id])) }));
      return;
    }
    setAreaVisOverride((o) => ({ ...o, [a.id]: v }));
  }

  const selecionadaId = vista.tipo === "area" ? vista.id : null;
  const editandoId = sessao?.tipo === "editar" ? sessao.areaId : null;

  const corComparacao = useMemo(() => new Map(comparar.map((id, i) => [id, CORES_COMPARACAO[i % CORES_COMPARACAO.length]])), [comparar]);

  const areasNoMapa: AreaNoMapa[] = useMemo(() => areas
    .filter((a) => a.id !== editandoId && (areaVisivel(a) || a.id === selecionadaId || comparar.includes(a.id)))
    .map((a) => ({
      id: a.id, nome: a.nome, areaHa: a.areaHa, centro: [a.centroLng, a.centroLat] as [number, number], geometry: a.geojson.geometry,
      cor: corComparacao.get(a.id) ?? corDaArea(a), destaque: a.id === selecionadaId || comparar.includes(a.id),
    })), [areas, editandoId, areaVisivel, selecionadaId, comparar, corComparacao]);

  const termo = busca.trim().toLowerCase();
  const areasFiltradas = useMemo(() => areas.filter((a) => !termo || a.nome.toLowerCase().includes(termo) || a.tags.some((t) => t.includes(termo)) || (a.processo?.codigo.toLowerCase().includes(termo) ?? false)), [areas, termo]);
  const areaSel = selecionadaId ? areas.find((a) => a.id === selecionadaId) ?? null : null;

  function abrirArea(a: Area, voar = true) {
    if (sessao) return;
    setVista({ tipo: "area", id: a.id });
    setPainel(true);
    if (voar) enquadrarAreas([a]);
  }

  // ── desenho / régua ──
  function iniciarSessao(s: NonNullable<Sessao>, m: ModoDesenho) {
    mapa.current?.desenho.limpar();
    mapa.current?.marcarPonto(0, null);
    setSessao(s);
    trocarModo(m);
  }
  function trocarModo(m: ModoDesenho) {
    setModo(m);
    mapa.current?.desenho.modo(m);
  }
  function encerrarSessao() {
    mapa.current?.desenho.limpar();
    trocarModo("static");
    setSessao(null);
    setEstat(ESTAT_ZERO);
  }
  const [descartar, setDescartar] = useState<null | (() => void)>(null);
  function pedirEncerrar(depois?: () => void) {
    const fazer = () => { encerrarSessao(); depois?.(); };
    if ((sessao?.tipo === "nova" || sessao?.tipo === "editar") && estat.poligonos > 0) setDescartar(() => fazer);
    else fazer();
  }

  const onFimDesenho = useCallback((m: string) => {
    // depois de fechar um polígono/retângulo, vai para "ajustar" (vértices editáveis)
    if ((m === "polygon" || m === "rectangle") && (sessaoRef.current?.tipo === "nova" || sessaoRef.current?.tipo === "editar")) {
      setTimeout(() => { setModo("select"); mapa.current?.desenho.modo("select"); }, 0);
    }
  }, []);
  const sessaoRef = useRef<Sessao>(null);
  sessaoRef.current = sessao;

  function novaArea(m: "polygon" | "rectangle") {
    if (!opcoes?.pode.inserir) return;
    iniciarSessao({ tipo: "nova" }, m);
    setVista({ tipo: "nova" });
    setPainel(true);
  }
  function editarGeometria(a: Area) {
    iniciarSessao({ tipo: "editar", areaId: a.id }, "select");
    mapa.current?.desenho.carregar(a.geojson.geometry);
  }
  async function salvarGeometria() {
    if (sessao?.tipo !== "editar") return;
    const g = mapa.current?.desenho.poligonos();
    if (!g) { setMsg("Desenhe ao menos um polígono."); return; }
    try {
      const r = await api<{ data: Area }>(`/api/mapa/areas/${sessao.areaId}`, jsonInit("PATCH", { geojson: g }));
      setAreas((xs) => xs.map((x) => (x.id === r.data.id ? r.data : x)));
      encerrarSessao();
      setMsg(`Geometria salva — ${fmtHa(r.data.areaHa, 4)}.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Falha ao salvar a geometria.");
    }
  }

  // ── busca de coordenada ──
  function irParaCoordenada() {
    const c = parseCoordenada(coord);
    setCoordErro(!c);
    if (!c) return;
    mapa.current?.voarPara(c.lng, c.lat, 16);
    mapa.current?.marcarPonto(c.lng, c.lat);
  }

  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 5000); return () => clearTimeout(t); }, [msg]);

  // ── camadas ──
  const [novaCamada, setNovaCamada] = useState<{ nome: string; cor: string } | null>(null);
  const [excluirCamada, setExcluirCamada] = useState<Camada | null>(null);
  async function criarCamadas(lista: { nome: string; cor: string }[]) {
    try {
      for (const c of lista) await api("/api/mapa/camadas", jsonInit("POST", c));
      setNovaCamada(null);
      await carregar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Falha ao criar camada.");
    }
  }
  async function mudarCorCamada(c: Camada, cor: string) {
    setCamadas((xs) => xs.map((x) => (x.id === c.id ? { ...x, cor } : x)));
    setAreas((xs) => xs.map((a) => (a.camadaId === c.id && a.camada ? { ...a, camada: { ...a.camada, cor } } : a)));
    try { await api(`/api/mapa/camadas/${c.id}`, jsonInit("PATCH", { cor })); } catch (e) { setMsg(e instanceof Error ? e.message : "Falha ao salvar a cor."); }
  }
  async function confirmarExcluirCamada() {
    if (!excluirCamada) return;
    try {
      await api(`/api/mapa/camadas/${excluirCamada.id}`, { method: "DELETE" });
      setExcluirCamada(null);
      await carregar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Falha ao excluir camada.");
    }
  }

  const areasDaCamada = (id: string | null) => areas.filter((a) => (a.camadaId ?? null) === id);
  const semCamada = areasDaCamada(null);
  const compSel = comparar.map((id) => areas.find((a) => a.id === id)).filter((a): a is Area => !!a);

  const desenhando = sessao?.tipo === "nova" || sessao?.tipo === "editar";
  const medindo = sessao?.tipo === "medir-dist" || sessao?.tipo === "medir-area";

  return (
    <div className={cn("flex overflow-hidden bg-background", telaCheia ? "fixed inset-0 z-[9000]" : "relative h-full w-full")}>
      {/* ── Painel lateral ── */}
      <aside className={cn(
        "absolute sm:relative z-20 inset-y-0 left-0 bg-card border-r border-border flex flex-col transition-[width,transform] duration-200",
        painel ? "w-full sm:w-80 translate-x-0" : "w-0 -translate-x-full sm:translate-x-0 overflow-hidden",
      )}>
        {painel && vista.tipo === "importar" && (
          <PainelImportar camadas={camadas} opcoes={opcoes} onVoltar={() => { setVista({ tipo: "lista" }); setPreview([]); }}
            onPreview={(g) => { setPreview(g); if (g.length) { const bb = bboxDe(g); if (bb) mapa.current?.enquadrar(bb); } }}
            onImportado={async (ids) => {
              setPreview([]);
              const lista = await carregar();
              const novas = (lista ?? []).filter((a) => ids.includes(a.id));
              setMsg(`${ids.length} área(s) importada(s).`);
              if (novas.length === 1) { setVista({ tipo: "area", id: novas[0].id }); enquadrarAreas(novas); }
              else { setVista({ tipo: "lista" }); enquadrarAreas(novas); }
            }} />
        )}
        {painel && vista.tipo === "area" && areaSel && (
          <PainelArea area={areaSel} camadas={camadas} opcoes={opcoes} editandoGeometria={editandoId === areaSel.id}
            onVoltar={() => { if (editandoId) pedirEncerrar(() => setVista({ tipo: "lista" })); else setVista({ tipo: "lista" }); }}
            onSalvo={(a) => { setAreas((xs) => xs.map((x) => (x.id === a.id ? a : x))); setMsg("Área salva."); void carregar(); }}
            onExcluido={(id) => { setAreas((xs) => xs.filter((x) => x.id !== id)); setComparar((c) => c.filter((x) => x !== id)); setVista({ tipo: "lista" }); setMsg("Área excluída (cópia na Lixeira)."); void carregar(); }}
            onEditarGeometria={() => editarGeometria(areaSel)} />
        )}
        {painel && vista.tipo === "nova" && (
          <PainelNova camadas={camadas} opcoes={opcoes} estat={estat}
            onCancelar={() => pedirEncerrar(() => setVista({ tipo: "lista" }))}
            obterGeometria={() => mapa.current?.desenho.poligonos() ?? null}
            onSalvo={async (a) => {
              encerrarSessao();
              await carregar();
              setVista({ tipo: "area", id: a.id });
              setMsg(`Área criada — ${fmtHa(a.areaHa, 4)}.`);
            }} />
        )}
        {painel && (vista.tipo === "lista" || (vista.tipo === "area" && !areaSel)) && (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-3 pt-3 pb-2 border-b border-border space-y-2">
              <div className="flex items-center gap-2">
                <MapIcon className="w-4 h-4 text-info" />
                <div className="font-semibold text-sm flex-1">Mapa de Áreas</div>
                <button className="sm:hidden p-1 rounded hover:bg-muted" onClick={() => setPainel(false)} title="Ver o mapa"><X className="w-4 h-4" /></button>
              </div>
              <div className="flex gap-1.5">
                {opcoes?.pode.inserir && (
                  <>
                    <Button size="sm" variant="outline" className="gap-1.5 flex-1" disabled={!!sessao} onClick={() => setVista({ tipo: "importar" })}><Upload className="w-3.5 h-3.5" /> Importar</Button>
                    <Button size="sm" className="gap-1.5 flex-1" disabled={!!sessao} onClick={() => novaArea("polygon")}><PenLine className="w-3.5 h-3.5" /> Desenhar</Button>
                  </>
                )}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar área, tag ou processo…" className="h-8 pl-7 text-sm" />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto">
              {carregando && <div className="p-4 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>}
              {erro && <div className="m-3 text-xs rounded-md border border-danger/30 bg-danger/10 text-danger px-2 py-1.5">{erro}</div>}

              {/* Lugares — árvore no estilo do Google Earth: camada (pasta) com
                  caixa de 3 estados + áreas com caixa própria, cor e área em ha. */}
              {!carregando && (
                <div className="py-1.5 border-b border-border">
                  <div className="flex items-center gap-1.5 px-3 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <Layers className="w-3 h-3" /> Lugares
                    <span className="flex-1" />
                    {areas.length > 1 && (
                      <button className={cn("normal-case tracking-normal hover:text-foreground", modoComparar && "text-info font-medium")} title="Marque 2 ou mais áreas para comparar"
                        onClick={() => { setModoComparar((m) => !m); if (modoComparar) setComparar([]); }}>comparar</button>
                    )}
                    {opcoes?.pode.camadaInserir && <button className="hover:text-foreground normal-case tracking-normal inline-flex items-center gap-0.5" onClick={() => setNovaCamada({ nome: "", cor: "#3b82f6" })}><Plus className="w-3 h-3" /> camada</button>}
                  </div>
                  {camadas.length === 0 && areas.length === 0 && opcoes?.pode.camadaInserir && (
                    <div className="text-xs text-muted-foreground px-3 py-1 space-y-1.5">
                      <div>Nenhuma camada ainda. Sugestão: {CAMADAS_SUGERIDAS.map((c) => c.nome).join(", ")}.</div>
                      <Button size="sm" variant="outline" onClick={() => void criarCamadas(CAMADAS_SUGERIDAS)}>Criar camadas sugeridas</Button>
                    </div>
                  )}
                  {areas.length > 0 && (
                    <div className="flex items-center gap-1.5 px-2 py-0.5">
                      <span className="w-4" />
                      <CaixaTri estado={estadoGrupo(areas)} onChange={(v) => marcarGrupo(null, areas, v, true)} />
                      <span className="text-sm font-medium flex-1">Meus lugares</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums pr-1">{areas.length}</span>
                    </div>
                  )}
                  {[...camadas.map((c) => ({ c, lista: areasDaCamada(c.id) })), ...(semCamada.length ? [{ c: null as Camada | null, lista: semCamada }] : [])].map(({ c, lista }) => {
                    const chave = c?.id ?? SEM_CAMADA;
                    const visiveis = lista.filter((a) => areasFiltradas.includes(a));
                    if (termo && visiveis.length === 0) return null;
                    const aberta = termo ? true : (pastaAberta[chave] ?? true);
                    return (
                      <div key={chave}>
                        <div className="flex items-center gap-1.5 pl-6 pr-2 py-0.5 group hover:bg-muted/50">
                          <button className="w-4 text-muted-foreground hover:text-foreground" onClick={() => setPastaAberta((o) => ({ ...o, [chave]: !aberta }))} title={aberta ? "Recolher" : "Expandir"}>
                            {aberta ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                          <CaixaTri estado={estadoGrupo(lista, c?.id ?? null)} onChange={(v) => marcarGrupo(c?.id ?? null, lista, v)} />
                          {c && opcoes?.pode.camadaEditar
                            ? <input type="color" value={c.cor} onChange={(e) => void mudarCorCamada(c, e.target.value)} className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer shrink-0" title="Cor da camada" />
                            : <span className="w-3 h-3 rounded-sm border border-border shrink-0" style={{ background: c?.cor }} />}
                          <button className={cn("flex-1 text-left text-sm truncate", !c && "italic text-muted-foreground")} onClick={() => lista.length && enquadrarAreas(lista)} title="Enquadrar a camada">{c?.nome ?? "Sem camada"}</button>
                          <span className="text-[11px] text-muted-foreground tabular-nums">{lista.length}</span>
                          {lista.length > 0 && <button className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground" title="Exportar a camada (KML)" onClick={() => exportarAreas(c?.nome ?? "Sem camada", lista, "kml")}><Download className="w-3.5 h-3.5" /></button>}
                          {c && opcoes?.pode.camadaExcluir && <button className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-danger" title="Excluir camada" onClick={() => setExcluirCamada(c)}><Trash2 className="w-3.5 h-3.5" /></button>}
                        </div>
                        {aberta && visiveis.map((a) => {
                          const vis = areaVisivel(a);
                          return (
                            <div key={a.id} className={cn("flex items-start gap-1.5 pl-[3.25rem] pr-2 py-1 hover:bg-muted/50 cursor-pointer", a.id === selecionadaId && "bg-info/10")} onClick={() => abrirArea(a)}>
                              <span className="pt-0.5" onClick={(e) => e.stopPropagation()}><CaixaTri estado={vis ? "sim" : "nao"} onChange={(v) => marcarArea(a, v)} /></span>
                              <span className="w-3 h-3 mt-1 rounded-sm shrink-0" style={{ background: corComparacao.get(a.id) ?? corDaArea(a) }} />
                              <div className="flex-1 min-w-0">
                                <div className={cn("text-sm leading-snug", a.id === selecionadaId ? "text-info font-medium" : vis ? "text-foreground" : "text-muted-foreground")}>{a.nome}</div>
                                <div className="text-[11px] text-muted-foreground truncate">{[fmtHa(a.areaHa, 4), a.processo?.codigo].filter(Boolean).join(" · ")}</div>
                              </div>
                              {modoComparar && (
                                <input type="checkbox" title="Comparar" className="mt-1" checked={comparar.includes(a.id)} onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setComparar((x) => (e.target.checked ? [...x, a.id] : x.filter((y) => y !== a.id)))} />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                  {termo && areasFiltradas.length === 0 && <div className="px-3 py-4 text-center text-sm text-muted-foreground">Nada encontrado.</div>}
                  {areas.length === 0 && camadas.length > 0 && <div className="px-3 py-4 text-center text-sm text-muted-foreground">Nenhuma área ainda. Importe um KML/Shapefile ou desenhe no mapa.</div>}
                  <div className="px-3">
                  {novaCamada && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <input type="color" value={novaCamada.cor} onChange={(e) => setNovaCamada({ ...novaCamada, cor: e.target.value })} className="w-6 h-6 p-0 border-0 bg-transparent" />
                      <Input autoFocus value={novaCamada.nome} onChange={(e) => setNovaCamada({ ...novaCamada, nome: e.target.value })} placeholder="Nome da camada" className="h-7 text-sm flex-1"
                        onKeyDown={(e) => { if (e.key === "Enter" && novaCamada.nome.trim()) void criarCamadas([novaCamada]); if (e.key === "Escape") setNovaCamada(null); }} />
                      <button className="text-success disabled:opacity-40" disabled={!novaCamada.nome.trim()} onClick={() => void criarCamadas([novaCamada])}><Check className="w-4 h-4" /></button>
                      <button className="text-muted-foreground" onClick={() => setNovaCamada(null)}><X className="w-4 h-4" /></button>
                    </div>
                  )}
                  </div>
                </div>
              )}

              {/* Comparação */}
              {compSel.length >= 2 && (
                <div className="mx-3 my-2 rounded-md border border-info/30 bg-info/5 p-2 text-xs space-y-1">
                  <div className="flex items-center"><span className="font-medium flex-1">Comparação</span><button className="text-muted-foreground hover:text-foreground" onClick={() => setComparar([])}>limpar</button></div>
                  {compSel.map((a) => (
                    <div key={a.id} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: corComparacao.get(a.id) }} /><span className="flex-1 truncate">{a.nome}</span><span className="tabular-nums">{fmtHa(a.areaHa, 4)}</span></div>
                  ))}
                  <div className="border-t border-border pt-1 flex"><span className="flex-1">Soma</span><span className="tabular-nums font-medium">{fmtHa(compSel.reduce((s, a) => s + a.areaHa, 0), 4)}</span></div>
                  <div className="flex"><span className="flex-1">Diferença (1ª − 2ª)</span><span className="tabular-nums font-medium">{fmtHa(compSel[0].areaHa - compSel[1].areaHa, 4)}</span></div>
                  <div className="flex text-muted-foreground"><span className="flex-1">Variação</span><span className="tabular-nums">{compSel[1].areaHa ? `${(((compSel[0].areaHa - compSel[1].areaHa) / compSel[1].areaHa) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—"}</span></div>
                  <button className="text-info hover:underline" onClick={() => enquadrarAreas(compSel)}>Ver juntas no mapa</button>
                </div>
              )}

            </div>
          </div>
        )}
      </aside>

      {/* ── Mapa ── */}
      <div className="relative flex-1 min-w-0">
        <MapaCanvas ref={mapa} areas={areasNoMapa} base={base} relevo={relevo} preview={preview}
          centroInicial={SANTANA} medindo={medindo}
          onClickArea={(id) => { const a = areas.find((x) => x.id === id); if (a) abrirArea(a, false); }}
          onEstatDesenho={setEstat} onFimDesenho={onFimDesenho} onInfoImagem={setInfoImagem} />

        {/* data da imagem de satélite no centro do mapa */}
        {infoImagem?.data && (
          <div className="absolute bottom-2 right-2 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 z-10 pointer-events-none bg-card/90 border border-border rounded-md shadow-sm px-2 py-1 text-[11px] text-muted-foreground whitespace-nowrap"
            title="Data da imagem de satélite no centro do mapa (fonte: metadados do Esri World Imagery)">
            Imagem de satélite: <span className="font-medium text-foreground">{infoImagem.data}</span>
            {infoImagem.fonte && <> · {infoImagem.fonte}</>}
            {infoImagem.resolucaoM && <> · {infoImagem.resolucaoM.toLocaleString("pt-BR")} m/pixel</>}
          </div>
        )}

        {/* barra superior */}
        <div className="absolute top-2 left-2 right-14 z-10 flex flex-wrap items-center gap-1.5 pointer-events-none">
          <button className="pointer-events-auto h-8 w-8 grid place-items-center rounded-md bg-card/95 border border-border shadow-sm hover:bg-muted" onClick={() => setPainel(!painel)} title={painel ? "Recolher painel" : "Abrir painel"}>
            {painel ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
          <div className="pointer-events-auto flex items-center bg-card/95 border border-border rounded-md shadow-sm h-8">
            <Crosshair className="w-3.5 h-3.5 ml-2 text-muted-foreground shrink-0" />
            <input value={coord} onChange={(e) => { setCoord(e.target.value); setCoordErro(false); }} onKeyDown={(e) => { if (e.key === "Enter") irParaCoordenada(); }}
              placeholder={`-0.058, -51.18 ou 0°03'29"S 51°10'48"W`} className={cn("bg-transparent outline-none text-xs px-2 w-44 sm:w-60", coordErro && "text-danger")} title="Ir para coordenada (lat, long em decimal ou graus/min/seg) — Enter" />
          </div>
          {areas.length > 0 && (
            <div className="pointer-events-auto w-44 sm:w-56">
              <ComboboxWithCreate options={areas.map((a) => ({ value: a.id, label: a.nome, group: a.camada?.nome ?? "Sem camada" }))} value=""
                onChange={(id) => { const a = areas.find((x) => x.id === id); if (a) abrirArea(a); }} placeholder="Ir para área…" triggerClassName="h-8 bg-card/95 shadow-sm text-xs" />
            </div>
          )}
          <div className="pointer-events-auto"><SeletorVisao opcoes={BASES} valor={base} onChange={setBase} titulo="Mapa base" className="bg-card/95 shadow-sm" /></div>
          <button className={cn("pointer-events-auto h-8 px-2 inline-flex items-center gap-1.5 rounded-md border shadow-sm text-xs", relevo ? "bg-info text-white border-info" : "bg-card/95 border-border hover:bg-muted")} onClick={() => setRelevo(!relevo)} title="Relevo 3D (arraste com o botão direito ou Ctrl para inclinar/girar)">
            <Mountain className="w-3.5 h-3.5" /> Relevo 3D
          </button>
          <button className={cn("pointer-events-auto h-8 px-2 inline-flex items-center gap-1.5 rounded-md border shadow-sm text-xs", sessao?.tipo === "medir-dist" ? "bg-warning text-white border-warning" : "bg-card/95 border-border hover:bg-muted")}
            disabled={desenhando} onClick={() => (sessao?.tipo === "medir-dist" ? encerrarSessao() : iniciarSessao({ tipo: "medir-dist" }, "linestring"))} title="Medir distância">
            <Ruler className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Distância</span>
          </button>
          <button className={cn("pointer-events-auto h-8 px-2 inline-flex items-center gap-1.5 rounded-md border shadow-sm text-xs", sessao?.tipo === "medir-area" ? "bg-warning text-white border-warning" : "bg-card/95 border-border hover:bg-muted")}
            disabled={desenhando} onClick={() => (sessao?.tipo === "medir-area" ? encerrarSessao() : iniciarSessao({ tipo: "medir-area" }, "polygon"))} title="Medir área (sem salvar)">
            <SquareDashed className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Área</span>
          </button>
          {areas.length > 0 && (
            <button className="pointer-events-auto h-8 w-8 grid place-items-center rounded-md bg-card/95 border border-border shadow-sm hover:bg-muted" onClick={() => enquadrarAreas(areas.filter(areaVisivel), 16)} title="Enquadrar todas as áreas visíveis">
              <Focus className="w-3.5 h-3.5" />
            </button>
          )}
          <button className="pointer-events-auto h-8 w-8 grid place-items-center rounded-md bg-card/95 border border-border shadow-sm hover:bg-muted" onClick={alternarTelaCheia} title={telaCheia ? "Sair da tela cheia" : "Tela cheia"}>
            {telaCheia ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* régua */}
        {medindo && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10 bg-card/95 border border-border rounded-lg shadow-lg px-3 py-2 text-sm flex items-center gap-3">
            <Ruler className="w-4 h-4 text-warning" />
            {sessao?.tipo === "medir-dist"
              ? <span className="tabular-nums font-medium">{estat.distanciaM ? fmtDistancia(estat.distanciaM) : "Clique os pontos; duplo clique ou o último ponto termina"}</span>
              : <span className="tabular-nums font-medium">{estat.areaMedidaM2 ? fmtAreaM2(estat.areaMedidaM2) : "Clique os vértices; feche no primeiro ponto"}</span>}
            <button className="text-muted-foreground hover:text-foreground" onClick={encerrarSessao} title="Fechar a régua"><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* barra de desenho/edição */}
        {desenhando && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-10 bg-card/95 border border-border rounded-lg shadow-lg p-1.5 flex flex-wrap items-center gap-1 max-w-[calc(100%-1rem)]">
            {([["polygon", Pentagon, "Polígono"], ["rectangle", Square, "Retângulo"], ["select", MousePointer2, "Ajustar"]] as const).map(([k, Ic, l]) => (
              <button key={k} onClick={() => trocarModo(k)} className={cn("h-8 px-2 rounded-md inline-flex items-center gap-1 text-xs", modo === k ? "bg-info text-white" : "hover:bg-muted")} title={k === "select" ? "Arraste vértices/meio das arestas; botão direito no vértice remove; Delete apaga o polígono selecionado" : `Desenhar ${l.toLowerCase()} (adiciona ao multipolígono)`}>
                <Ic className="w-3.5 h-3.5" /> {l}
              </button>
            ))}
            <button className="h-8 px-2 rounded-md inline-flex items-center gap-1 text-xs hover:bg-muted" onClick={() => mapa.current?.desenho.excluirSelecionado()} title="Apagar o polígono selecionado"><Trash2 className="w-3.5 h-3.5" /></button>
            <span className="px-2 text-xs tabular-nums border-l border-border">
              <b>{fmtHa(estat.areaHa, 4)}</b> · {fmtDistancia(estat.perimetroM)}{estat.poligonos > 1 ? ` · ${estat.poligonos} polígonos` : ""}
            </span>
            {sessao?.tipo === "editar" && (
              <>
                <Button size="sm" className="h-8" disabled={estat.poligonos === 0} onClick={() => void salvarGeometria()}>Salvar geometria</Button>
                <Button size="sm" variant="outline" className="h-8" onClick={() => pedirEncerrar()}>Cancelar</Button>
              </>
            )}
          </div>
        )}

        {msg && <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 bg-card border border-border rounded-md shadow px-3 py-1.5 text-sm">{msg}</div>}
        {!carregando && areas.length === 0 && !sessao && vista.tipo === "lista" && opcoes?.pode.inserir && (
          <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-10 bg-card/95 border border-border rounded-lg shadow px-3 py-2 text-xs text-muted-foreground">
            Comece importando o KML/Shapefile do imóvel ou desenhando o polígono.
          </div>
        )}
      </div>

      <ConfirmDialog open={!!descartar} onOpenChange={(o) => { if (!o) setDescartar(null); }} title="Descartar desenho?" confirmLabel="Descartar"
        description="O polígono desenhado/alterado ainda não foi salvo." onConfirm={() => { descartar?.(); setDescartar(null); }} />
      <ConfirmDialog open={!!excluirCamada} onOpenChange={(o) => { if (!o) setExcluirCamada(null); }} title="Excluir camada" confirmLabel="Excluir"
        description={`A camada "${excluirCamada?.nome ?? ""}" será excluída. As ${excluirCamada ? areasDaCamada(excluirCamada.id).length : 0} área(s) dela continuam no mapa, "sem camada".`}
        onConfirm={() => void confirmarExcluirCamada()} />
    </div>
  );
}

// ── Painel de área nova (desenhada) ──
function PainelNova({ camadas, opcoes, estat, onCancelar, obterGeometria, onSalvo }: {
  camadas: Camada[]; opcoes: Opcoes | null; estat: EstatDesenho;
  onCancelar: () => void; obterGeometria: () => GeometriaArea | null; onSalvo: (a: Area) => void;
}) {
  const [nome, setNome] = useState("");
  const [camadaId, setCamadaId] = useState(camadas[0]?.id ?? SEM_CAMADA);
  const [descricao, setDescricao] = useState("");
  const [processoId, setProcessoId] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  async function salvar() {
    const g = obterGeometria();
    if (!g) { setErro("Desenhe o polígono no mapa (feche clicando no primeiro ponto)."); return; }
    if (!nome.trim()) { setErro("Dê um nome à área."); return; }
    setSalvando(true); setErro("");
    try {
      const r = await api<{ data: Area }>("/api/mapa/areas", jsonInit("POST", {
        nome: nome.trim(), camadaId: camadaId === SEM_CAMADA ? null : camadaId, descricao, processoId: processoId || null, geojson: g,
      }));
      onSalvo(r.data);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <PenLine className="w-4 h-4 text-info" />
        <div className="font-medium text-sm flex-1">Nova área</div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-sm">
        <div className="text-xs text-muted-foreground">Clique no mapa para marcar os vértices e feche no primeiro ponto. Depois, em <b>Ajustar</b>, arraste vértices; o botão direito num vértice o remove. Mais de um polígono vira multipolígono.</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-muted/60 px-2 py-1.5"><div className="text-[11px] text-muted-foreground">Área</div><div className="font-semibold tabular-nums">{fmtHa(estat.areaHa, 4)}</div></div>
          <div className="rounded-md bg-muted/60 px-2 py-1.5"><div className="text-[11px] text-muted-foreground">Perímetro</div><div className="font-semibold tabular-nums">{fmtDistancia(estat.perimetroM)}</div></div>
        </div>
        <div className="space-y-1"><Label className="text-xs">Nome</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Jazida norte — área medida" /></div>
        <div className="space-y-1"><Label className="text-xs">Camada</Label>
          <SelectMenu value={camadaId} onChange={setCamadaId} options={[...camadas.map((c) => ({ value: c.id, label: c.nome })), { value: SEM_CAMADA, label: "Sem camada" }]} /></div>
        <div className="space-y-1"><Label className="text-xs">Processo (opcional)</Label>
          <ComboboxWithCreate options={(opcoes?.processos ?? []).map((p) => ({ value: p.id, label: `${p.codigo} — ${p.titulo}` }))} value={processoId} onChange={setProcessoId} allowNone noneLabel="Sem processo" placeholder="Ligar a um processo…" /></div>
        <div className="space-y-1"><Label className="text-xs">Descrição</Label><Textarea rows={3} value={descricao} onChange={(e) => setDescricao(e.target.value)} /></div>
        {erro && <div className="text-xs rounded-md border border-danger/30 bg-danger/10 text-danger px-2 py-1.5">{erro}</div>}
        <div className="flex gap-2">
          <Button className="flex-1" disabled={salvando || estat.poligonos === 0} onClick={() => void salvar()}>{salvando && <Loader2 className="w-4 h-4 animate-spin mr-1" />}Salvar área</Button>
          <Button variant="outline" onClick={onCancelar}>Cancelar</Button>
        </div>
      </div>
    </div>
  );
}
