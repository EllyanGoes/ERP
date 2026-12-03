"use client";

// Motor do Mapa de Áreas: MapLibre GL (satélite/ruas/topo, relevo 3D com
// inclinação e rotação) + terra-draw (desenhar/editar polígono, retângulo,
// régua). Só roda no cliente — a página importa via dynamic(ssr:false).
// O componente pai controla o que aparece (props) e manda ações pelo ref.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import maplibregl, { type GeoJSONSource, type LngLatBoundsLike, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  TerraDraw, TerraDrawLineStringMode, TerraDrawPolygonMode, TerraDrawRectangleMode, TerraDrawSelectMode,
  type GeoJSONStoreFeatures,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { Feature, FeatureCollection, Polygon, Position } from "geojson";
import { areaM2, comprimentoM, combinarGeometrias, fmtHa, metricas, type GeometriaArea } from "@/lib/mapa/geo";

export type MapaBase = "satelite" | "satelite-rotulos" | "ruas" | "topo";
export type ModoDesenho = "polygon" | "rectangle" | "linestring" | "select" | "static";
export type EstatDesenho = { poligonos: number; areaHa: number; perimetroM: number; distanciaM: number; areaMedidaM2: number };

export type AreaNoMapa = { id: string; nome: string; cor: string; areaHa: number; centro: [number, number]; geometry: GeometriaArea; destaque?: boolean };

export type MapaCanvasHandle = {
  enquadrar: (bbox: [number, number, number, number], maxZoom?: number) => void;
  voarPara: (lng: number, lat: number, zoom?: number) => void;
  marcarPonto: (lng: number, lat: number | null) => void;
  desenho: {
    modo: (m: ModoDesenho) => void;
    carregar: (g: GeometriaArea) => void;
    limpar: () => void;
    poligonos: () => GeometriaArea | null;
    excluirSelecionado: () => void;
  };
};

type Props = {
  areas: AreaNoMapa[];
  base: MapaBase;
  relevo: boolean;
  preview: GeometriaArea[];
  centroInicial: [number, number];
  onClickArea: (id: string) => void;
  onEstatDesenho: (e: EstatDesenho) => void;
  onFimDesenho?: (modo: string) => void;
  /** Régua: cada medição nova (linha ou polígono) substitui a anterior. */
  medindo?: boolean;
  /** Data/fonte da imagem de satélite no centro do mapa (só nas bases de satélite). */
  onInfoImagem?: (i: InfoImagem | null) => void;
};

/** Posição do mapa guardada entre saídas e voltas à tela (memória + sessionStorage). */
export type VistaMapa = { center: [number, number]; zoom: number; pitch: number; bearing: number };
const VISTA_KEY = "mapa:vista";
let vistaMemoria: VistaMapa | null = null;
export function vistaSalva(): VistaMapa | null {
  if (vistaMemoria) return vistaMemoria;
  try { const v = sessionStorage.getItem(VISTA_KEY); return v ? (JSON.parse(v) as VistaMapa) : null; } catch { return null; }
}
function salvarVista(v: VistaMapa) {
  vistaMemoria = v;
  try { sessionStorage.setItem(VISTA_KEY, JSON.stringify(v)); } catch { /* sem storage */ }
}

/** Nomes das áreas só a partir deste zoom (afastado, os rótulos se encavalam). */
const ZOOM_ROTULOS = 14;

// ── Data da imagem de satélite (Esri World Imagery) ───────────────────────────
// O serviço publica, por região, a data/fonte/resolução de cada imagem nas
// camadas "<res>m Resolution Metadata" (res = metros por pixel do nível de zoom).
export type InfoImagem = { data: string | null; fonte: string | null; resolucaoM: number | null };
const RES_METADADOS = [1.2, 2.4, 4.8, 9.6, 19, 38, 75, 150];
const cacheImagem = new Map<string, InfoImagem>();
async function buscarInfoImagem(lng: number, lat: number, zoom: number): Promise<InfoImagem | null> {
  const z = Math.min(17, Math.max(10, Math.round(zoom)));
  const chave = `${lng.toFixed(3)},${lat.toFixed(3)},${z}`;
  if (cacheImagem.has(chave)) return cacheImagem.get(chave)!;
  const mpp = 156543.03 * Math.cos((lat * Math.PI) / 180) / 2 ** z;
  const alvo = RES_METADADOS.reduce((m, r) => (Math.abs(r - mpp) < Math.abs(m - mpp) ? r : m), RES_METADADOS[0]);
  const d = 0.01;
  const url = `${ESRI}/World_Imagery/MapServer/identify?geometry=${lng},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=2`
    + `&mapExtent=${lng - d},${lat - d},${lng + d},${lat + d}&imageDisplay=800,600,96&returnGeometry=false&f=json`;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const j = (await r.json()) as { results?: { layerName: string; attributes: Record<string, string> }[] };
    const res = j.results ?? [];
    const meta = res.find((x) => x.layerName === `${alvo}m Resolution Metadata` && x.attributes.SRC_DATE && x.attributes.SRC_DATE !== "Null")
      ?? res.find((x) => /Resolution Metadata/.test(x.layerName) && x.attributes.SRC_DATE && x.attributes.SRC_DATE !== "Null");
    let info: InfoImagem = { data: null, fonte: null, resolucaoM: null };
    if (meta) {
      const sd = meta.attributes.SRC_DATE; // AAAAMMDD
      info = {
        data: /^\d{8}$/.test(sd) ? `${sd.slice(6, 8)}/${sd.slice(4, 6)}/${sd.slice(0, 4)}` : null,
        fonte: [meta.attributes.NICE_DESC, meta.attributes.NICE_NAME].filter((x) => x && x !== "Null").join(" · ") || null,
        resolucaoM: Number(meta.attributes.SRC_RES) || null,
      };
    }
    cacheImagem.set(chave, info);
    return info;
  } catch { return null; }
}

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

const CAMADAS_BASE: Record<MapaBase, string[]> = {
  satelite: ["base-esri-imagery"],
  "satelite-rotulos": ["base-esri-imagery", "base-esri-ref"],
  ruas: ["base-osm"],
  topo: ["base-esri-topo"],
};
const TODAS_BASES = ["base-esri-imagery", "base-esri-ref", "base-osm", "base-esri-topo"];

function estiloBase(base: MapaBase): StyleSpecification {
  const vis = (id: string) => (CAMADAS_BASE[base].includes(id) ? "visible" : "none") as "visible" | "none";
  return {
    version: 8,
    sources: {
      // Satélite limitado a z17: acima disso o interior do AP vem "Map data not yet
      // available" — o mapa amplia o z17 em vez de mostrar o aviso.
      "esri-imagery": { type: "raster", tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 17, attribution: "Esri, Maxar, Earthstar Geographics" },
      "esri-ref": { type: "raster", tiles: [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, attribution: "Esri" },
      osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: "© <a href=\"https://www.openstreetmap.org/copyright\" target=\"_blank\" rel=\"noreferrer\">OpenStreetMap</a>" },
      "esri-topo": { type: "raster", tiles: [`${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, attribution: "Esri, HERE, Garmin, USGS, FAO, NOAA" },
      "terreno-dem": { type: "raster-dem", tiles: [TERRARIUM], tileSize: 256, maxzoom: 15, encoding: "terrarium", attribution: "Relevo: Mapzen/AWS Terrain Tiles" },
      "sombra-dem": { type: "raster-dem", tiles: [TERRARIUM], tileSize: 256, maxzoom: 15, encoding: "terrarium" },
    },
    layers: [
      { id: "fundo", type: "background", paint: { "background-color": "#0b1220" } },
      { id: "base-esri-imagery", type: "raster", source: "esri-imagery", layout: { visibility: vis("base-esri-imagery") } },
      { id: "base-osm", type: "raster", source: "osm", layout: { visibility: vis("base-osm") } },
      { id: "base-esri-topo", type: "raster", source: "esri-topo", layout: { visibility: vis("base-esri-topo") } },
      { id: "relevo-sombra", type: "hillshade", source: "sombra-dem", layout: { visibility: "none" }, paint: { "hillshade-exaggeration": 0.35 } },
      { id: "base-esri-ref", type: "raster", source: "esri-ref", layout: { visibility: vis("base-esri-ref") } },
    ],
  };
}

const VAZIO: FeatureCollection = { type: "FeatureCollection", features: [] };
const arred9 = (p: Position): Position => [Math.round(p[0] * 1e9) / 1e9, Math.round(p[1] * 1e9) / 1e9];
const uuid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

const MapaCanvas = forwardRef<MapaCanvasHandle, Props>(function MapaCanvas(
  { areas, base, relevo, preview, centroInicial, onClickArea, onEstatDesenho, onFimDesenho, medindo, onInfoImagem },
  ref,
) {
  const contRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const prontoRef = useRef(false);
  const marcadoresRef = useRef<maplibregl.Marker[]>([]);
  const pontoRef = useRef<maplibregl.Marker | null>(null);
  const ultimoIdRef = useRef<string | number | null>(null);
  const modoRef = useRef<ModoDesenho>("static");
  const atualizarInfoRef = useRef<() => void>(() => {});
  // callbacks sempre atuais sem recriar o mapa
  const cbRef = useRef({ onClickArea, onEstatDesenho, onFimDesenho, onInfoImagem });
  cbRef.current = { onClickArea, onEstatDesenho, onFimDesenho, onInfoImagem };
  const dadosRef = useRef({ areas, base, relevo, preview, medindo });
  dadosRef.current = { areas, base, relevo, preview, medindo };

  // ── criação do mapa (uma vez) ──
  useEffect(() => {
    if (!contRef.current) return;
    // Volta para onde estava (sair e voltar à tela não recomeça do zero).
    const v0 = vistaSalva();
    const map = new maplibregl.Map({
      container: contRef.current,
      style: estiloBase(dadosRef.current.base),
      center: v0?.center ?? centroInicial,
      zoom: v0?.zoom ?? 12,
      pitch: v0?.pitch ?? 0,
      bearing: v0?.bearing ?? 0,
      maxZoom: 21,
      maxPitch: 85,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), "top-right");
    map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 140 }), "bottom-left");

    // O contêiner muda de tamanho depois de montar (painel, abas, tela cheia):
    // sem isso o canvas fica no tamanho antigo e sobra área cinza.
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(contRef.current);
    map.once("load", () => map.resize());

    // Rótulos só com zoom suficiente; posição guardada; data da imagem.
    const aplicarRotulos = () => {
      const mostrar = map.getZoom() >= ZOOM_ROTULOS;
      marcadoresRef.current.forEach((m) => { m.getElement().style.visibility = mostrar ? "visible" : "hidden"; });
    };
    map.on("zoom", aplicarRotulos);
    let tInfo: ReturnType<typeof setTimeout> | undefined;
    const atualizarInfo = () => {
      clearTimeout(tInfo);
      const b = dadosRef.current.base;
      if (b !== "satelite" && b !== "satelite-rotulos") { cbRef.current.onInfoImagem?.(null); return; }
      tInfo = setTimeout(() => {
        const c = map.getCenter();
        void buscarInfoImagem(c.lng, c.lat, map.getZoom()).then((i) => cbRef.current.onInfoImagem?.(i));
      }, 400);
    };
    atualizarInfoRef.current = atualizarInfo;
    map.on("moveend", () => {
      const c = map.getCenter();
      salvarVista({ center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() });
      atualizarInfo();
    });
    map.once("load", atualizarInfo);

    map.on("load", () => {
      map.addSource("areas", { type: "geojson", data: VAZIO });
      map.addSource("preview", { type: "geojson", data: VAZIO });
      map.addLayer({ id: "areas-fill", type: "fill", source: "areas", paint: { "fill-color": ["get", "cor"], "fill-opacity": ["case", ["get", "destaque"], 0.38, 0.22] } });
      map.addLayer({ id: "areas-line", type: "line", source: "areas", paint: { "line-color": ["get", "cor"], "line-width": ["case", ["get", "destaque"], 4, 2] } });
      map.addLayer({ id: "preview-fill", type: "fill", source: "preview", paint: { "fill-color": "#22d3ee", "fill-opacity": 0.25 } });
      map.addLayer({ id: "preview-line", type: "line", source: "preview", paint: { "line-color": "#22d3ee", "line-width": 3, "line-dasharray": [2, 1] } });

      map.on("click", "areas-fill", (e) => {
        if (modoRef.current !== "static") return;
        const id = e.features?.[0]?.properties?.id;
        if (id) cbRef.current.onClickArea(String(id));
      });
      map.on("mouseenter", "areas-fill", () => { if (modoRef.current === "static") map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "areas-fill", () => { if (modoRef.current === "static") map.getCanvas().style.cursor = ""; });

      // terra-draw
      const corDesenho = "#22d3ee" as const;
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawPolygonMode({ styles: { fillColor: corDesenho, fillOpacity: 0.25, outlineColor: corDesenho, outlineWidth: 2, closingPointColor: "#ffffff", closingPointOutlineColor: corDesenho } }),
          new TerraDrawRectangleMode({ styles: { fillColor: corDesenho, fillOpacity: 0.25, outlineColor: corDesenho, outlineWidth: 2 } }),
          new TerraDrawLineStringMode({ styles: { lineStringColor: "#facc15", lineStringWidth: 3, closingPointColor: "#facc15" } }),
          new TerraDrawSelectMode({
            flags: {
              polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } },
              linestring: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } },
            },
            styles: { selectedPolygonColor: "#facc15", selectedPolygonOutlineColor: "#facc15", selectedPolygonFillOpacity: 0.25, selectionPointColor: "#ffffff", selectionPointOutlineColor: "#0f172a", midPointColor: "#facc15" },
          }),
        ],
      });
      draw.start();
      draw.setMode("static");
      drawRef.current = draw;

      let raf = 0;
      draw.on("change", (ids, tipo) => {
        if (tipo === "create" || tipo === "update") ultimoIdRef.current = ids[ids.length - 1] ?? ultimoIdRef.current;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => cbRef.current.onEstatDesenho(estatisticas()));
      });
      draw.on("finish", (id, ctx) => {
        // retângulo vira polígono comum (vértices editáveis depois)
        if (ctx.mode === "rectangle") {
          const f = draw.getSnapshotFeature(id);
          if (f && f.geometry.type === "Polygon") {
            draw.removeFeatures([id]);
            const novo = uuid();
            draw.addFeatures([{ id: novo, type: "Feature", geometry: { type: "Polygon", coordinates: [f.geometry.coordinates[0].map(arred9)] }, properties: { mode: "polygon" } }]);
            ultimoIdRef.current = novo;
          }
        }
        // na régua, cada medição nova substitui a anterior
        if (dadosRef.current.medindo && (ctx.mode === "linestring" || ctx.mode === "polygon")) {
          const tipo = ctx.mode === "linestring" ? "LineString" : "Polygon";
          const outros = draw.getSnapshot().filter((f) => f.id !== id && f.geometry.type === tipo).map((f) => f.id!);
          if (outros.length) draw.removeFeatures(outros);
        }
        cbRef.current.onEstatDesenho(estatisticas());
        cbRef.current.onFimDesenho?.(String(ctx.mode));
      });

      prontoRef.current = true;
      sincronizarAreas();
      sincronizarPreview();
      aplicarRelevo(dadosRef.current.relevo, true);
    });

    function estatisticas(): EstatDesenho {
      const snap = drawRef.current?.getSnapshot() ?? [];
      const polys = snap.filter((f) => f.geometry.type === "Polygon") as GeoJSONStoreFeatures<Polygon>[];
      const g = combinarGeometrias(polys.map((f) => f.geometry));
      const m = g ? metricasSeguras(g) : null;
      const linhas = snap.filter((f) => f.geometry.type === "LineString");
      const ultimaLinha = linhas.find((f) => f.id === ultimoIdRef.current) ?? linhas[linhas.length - 1];
      const ultimoPoly = polys.find((f) => f.id === ultimoIdRef.current) ?? polys[polys.length - 1];
      return {
        poligonos: polys.length,
        areaHa: m?.areaHa ?? 0,
        perimetroM: m?.perimetroM ?? 0,
        distanciaM: ultimaLinha ? comprimentoM(ultimaLinha.geometry.coordinates as Position[]) : 0,
        areaMedidaM2: ultimoPoly ? areaM2(ultimoPoly.geometry.coordinates) : 0,
      };
    }

    return () => {
      prontoRef.current = false;
      try { drawRef.current?.stop(); } catch { /* mapa já desmontado */ }
      drawRef.current = null;
      marcadoresRef.current.forEach((m) => m.remove());
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function metricasSeguras(g: GeometriaArea) {
    try { return metricas(g); } catch { return null; }
  }

  // ── áreas salvas + rótulos ──
  function sincronizarAreas() {
    const map = mapRef.current;
    if (!map || !prontoRef.current) return;
    const lista = dadosRef.current.areas;
    (map.getSource("areas") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: lista.map((a): Feature => ({ type: "Feature", geometry: a.geometry, properties: { id: a.id, cor: a.cor, destaque: !!a.destaque } })),
    });
    marcadoresRef.current.forEach((m) => m.remove());
    marcadoresRef.current = lista.map((a) => {
      const el = document.createElement("div");
      el.className = "mapa-rotulo";
      el.style.cssText = "pointer-events:none;text-align:center;font:600 11px/1.2 system-ui,sans-serif;color:#fff;text-shadow:0 0 3px #000,0 0 2px #000;white-space:nowrap";
      const nome = document.createElement("div");
      nome.textContent = a.nome;
      const ha = document.createElement("div");
      ha.textContent = fmtHa(a.areaHa);
      ha.style.cssText = "font-weight:500;opacity:.9";
      el.append(nome, ha);
      if (map.getZoom() < ZOOM_ROTULOS) el.style.visibility = "hidden";
      return new maplibregl.Marker({ element: el }).setLngLat(a.centro).addTo(map);
    });
  }
  useEffect(sincronizarAreas, [areas]);

  function sincronizarPreview() {
    const map = mapRef.current;
    if (!map || !prontoRef.current) return;
    (map.getSource("preview") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: dadosRef.current.preview.map((geometry): Feature => ({ type: "Feature", geometry, properties: {} })),
    });
  }
  useEffect(sincronizarPreview, [preview]);

  // ── mapa base ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !prontoRef.current) return;
    for (const id of TODAS_BASES) map.setLayoutProperty(id, "visibility", CAMADAS_BASE[base].includes(id) ? "visible" : "none");
    atualizarInfoRef.current();
  }, [base]);

  // ── relevo 3D ──
  function aplicarRelevo(ligado: boolean, animar = true) {
    const map = mapRef.current;
    if (!map || !prontoRef.current) return;
    if (ligado) {
      map.setTerrain({ source: "terreno-dem", exaggeration: 1.5 });
      map.setLayoutProperty("relevo-sombra", "visibility", "visible");
      if (animar) map.easeTo({ pitch: 60, duration: 900 });
    } else {
      map.setTerrain(null);
      map.setLayoutProperty("relevo-sombra", "visibility", "none");
      if (animar) map.easeTo({ pitch: 0, bearing: 0, duration: 700 });
    }
  }
  useEffect(() => aplicarRelevo(relevo), [relevo]);

  useImperativeHandle(ref, () => ({
    enquadrar(bbox, maxZoom = 17) {
      const map = mapRef.current;
      if (!map) return;
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]] as LngLatBoundsLike, { padding: 70, maxZoom, duration: 900 });
    },
    voarPara(lng, lat, zoom = 16) {
      mapRef.current?.flyTo({ center: [lng, lat], zoom, duration: 1200 });
    },
    marcarPonto(lng, lat) {
      pontoRef.current?.remove();
      pontoRef.current = null;
      if (lat == null || !mapRef.current) return;
      pontoRef.current = new maplibregl.Marker({ color: "#ef4444" }).setLngLat([lng, lat]).addTo(mapRef.current);
    },
    desenho: {
      modo(m) {
        const draw = drawRef.current;
        if (!draw) return;
        modoRef.current = m;
        draw.setMode(m);
        if (mapRef.current && m === "static") mapRef.current.getCanvas().style.cursor = "";
      },
      carregar(g) {
        const draw = drawRef.current;
        if (!draw) return;
        const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
        const res = draw.addFeatures(polys.map((coords) => ({
          id: uuid(), type: "Feature", properties: { mode: "polygon" },
          geometry: { type: "Polygon", coordinates: coords.map((anel) => anel.map(arred9)) },
        })));
        const falhas = res.filter((r) => !r.valid);
        if (falhas.length) console.warn("[mapa] polígonos recusados pelo editor:", falhas.map((f) => f.reason));
        cbRef.current.onEstatDesenho(estatisticasExternas());
      },
      limpar() {
        drawRef.current?.clear();
        ultimoIdRef.current = null;
        cbRef.current.onEstatDesenho({ poligonos: 0, areaHa: 0, perimetroM: 0, distanciaM: 0, areaMedidaM2: 0 });
      },
      poligonos() {
        const snap = drawRef.current?.getSnapshot() ?? [];
        const polys = snap.filter((f) => f.geometry.type === "Polygon" && !f.properties?.currentlyDrawing) as GeoJSONStoreFeatures<Polygon>[];
        return combinarGeometrias(polys.map((f) => f.geometry));
      },
      excluirSelecionado() {
        const draw = drawRef.current;
        if (!draw) return;
        const sel = draw.getSnapshot().filter((f) => f.properties?.selected).map((f) => f.id!);
        if (sel.length) draw.removeFeatures(sel);
        cbRef.current.onEstatDesenho(estatisticasExternas());
      },
    },
  }));

  function estatisticasExternas(): EstatDesenho {
    const snap = drawRef.current?.getSnapshot() ?? [];
    const polys = snap.filter((f) => f.geometry.type === "Polygon") as GeoJSONStoreFeatures<Polygon>[];
    const g = combinarGeometrias(polys.map((f) => f.geometry));
    const m = g ? metricasSeguras(g) : null;
    return { poligonos: polys.length, areaHa: m?.areaHa ?? 0, perimetroM: m?.perimetroM ?? 0, distanciaM: 0, areaMedidaM2: 0 };
  }

  return <div ref={contRef} className="absolute inset-0" style={{ position: "absolute", inset: 0 }} />;
});

export default MapaCanvas;
