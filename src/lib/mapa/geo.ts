// Mapa de Áreas — utilitários geográficos ISOMÓRFICOS (servidor e navegador):
// normalização/validação de GeoJSON (Polygon/MultiPolygon WGS84), métricas
// (área em ha, perímetro em m, centro) com turf, conversão UTM SIRGAS 2000 →
// WGS84 (proj4), leitura de coordenada digitada (decimal ou graus/min/seg) e
// exportação KML/GeoJSON. Sem DOM aqui — o parser de arquivos fica em importar.ts.
import turfArea from "@turf/area";
import turfLength from "@turf/length";
import turfBbox from "@turf/bbox";
import turfCentroid from "@turf/centroid";
import proj4 from "proj4";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";

export type GeometriaArea = Polygon | MultiPolygon;
export type FeatureArea = Feature<GeometriaArea, Record<string, unknown>>;

// ── Projeções (SIRGAS 2000 ≈ WGS84 no nível de precisão de cadastro rural) ──
proj4.defs("EPSG:4674", "+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +no_defs");
proj4.defs("EPSG:31982", "+proj=utm +zone=22 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");
proj4.defs("EPSG:31976", "+proj=utm +zone=22 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");
proj4.defs("EPSG:31981", "+proj=utm +zone=21 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");
proj4.defs("EPSG:31975", "+proj=utm +zone=21 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");
proj4.defs("EPSG:31983", "+proj=utm +zone=23 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");

/** Zona UTM no formato "22S" / "22N". */
export type ZonaUtm = string;
export const ZONAS_UTM: { value: ZonaUtm; label: string }[] = [
  { value: "22S", label: "UTM 22S — SIRGAS 2000 (EPSG:31982) · Amapá ao sul do Equador" },
  { value: "22N", label: "UTM 22N — SIRGAS 2000 (EPSG:31976) · Amapá ao norte do Equador" },
  { value: "21S", label: "UTM 21S — SIRGAS 2000 (EPSG:31981)" },
  { value: "21N", label: "UTM 21N — SIRGAS 2000 (EPSG:31975)" },
  { value: "23S", label: "UTM 23S — SIRGAS 2000 (EPSG:31983)" },
];

function defUtm(zona: ZonaUtm): string {
  const m = /^(\d{1,2})\s*([NS])$/i.exec(zona.trim());
  if (!m) throw new Error(`Zona UTM inválida: ${zona}`);
  const n = Number(m[1]);
  if (n < 1 || n > 60) throw new Error(`Zona UTM inválida: ${zona}`);
  return `+proj=utm +zone=${n}${m[2].toUpperCase() === "S" ? " +south" : ""} +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
}

/** UTM (E, N em metros) → [lng, lat] WGS84. */
export function utmParaLngLat(e: number, n: number, zona: ZonaUtm): [number, number] {
  const [lng, lat] = proj4(defUtm(zona), "EPSG:4326", [e, n]);
  return [lng, lat];
}

/** [lng, lat] WGS84 → UTM [E, N]. */
export function lngLatParaUtm(lng: number, lat: number, zona: ZonaUtm): [number, number] {
  const [e, n] = proj4("EPSG:4326", defUtm(zona), [lng, lat]);
  return [e, n];
}

/** Converte TODAS as coordenadas de uma geometria com uma função (descarta Z). */
export function mapearCoordenadas<G extends Geometry>(g: G, fn: (p: Position) => Position): G {
  const r = (c: unknown): unknown => (typeof (c as unknown[])[0] === "number" ? fn(c as Position) : (c as unknown[]).map(r));
  if (g.type === "GeometryCollection") return { ...g, geometries: g.geometries.map((x) => mapearCoordenadas(x, fn)) } as G;
  return { ...g, coordinates: r((g as Exclude<Geometry, { type: "GeometryCollection" }>).coordinates) } as G;
}

/** Coordenadas parecem projetadas (metros) em vez de graus? */
export function pareceProjetada(g: Geometry): boolean {
  let projetada = false;
  mapearCoordenadas(g, (p) => {
    if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) projetada = true;
    return p;
  });
  return projetada;
}

/** EPSG declarado no "crs" de um GeoJSON antigo (ex.: urn:ogc:def:crs:EPSG::31982). */
export function epsgDoCrs(obj: unknown): number | null {
  const nome = (obj as { crs?: { properties?: { name?: string } } })?.crs?.properties?.name;
  if (!nome) return null;
  const m = /EPSG:*(\d{4,5})/i.exec(nome);
  return m ? Number(m[1]) : null;
}

/** Reprojeta de um EPSG conhecido (4674/31982/31976/…) ou zona UTM para WGS84. */
export function reprojetarParaWgs84<G extends Geometry>(g: G, origem: { epsg?: number | null; zona?: ZonaUtm | null }): G {
  let def: string | null = null;
  if (origem.epsg && origem.epsg !== 4326 && origem.epsg !== 4674) def = proj4.defs(`EPSG:${origem.epsg}`) ? `EPSG:${origem.epsg}` : null;
  if (!def && origem.zona) def = defUtm(origem.zona);
  if (!def) return g;
  return mapearCoordenadas(g, (p) => proj4(def!, "EPSG:4326", [p[0], p[1]]));
}

// ── Normalização / validação ────────────────────────────────────────────────

const arred = (n: number, casas = 9) => Math.round(n * 10 ** casas) / 10 ** casas;

function anelValido(anel: unknown): Position[] | string {
  if (!Array.isArray(anel)) return "anel do polígono inválido";
  const pts: Position[] = [];
  for (const p of anel) {
    if (!Array.isArray(p) || p.length < 2) return "coordenada inválida";
    const lng = Number(p[0]), lat = Number(p[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return "coordenada não numérica";
    if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return "coordenada fora de WGS84 (lat/long em graus) — o arquivo parece estar em UTM";
    const q: Position = [arred(lng), arred(lat)];
    const ult = pts[pts.length - 1];
    if (!ult || ult[0] !== q[0] || ult[1] !== q[1]) pts.push(q); // remove repetidos consecutivos
  }
  if (pts.length >= 1) {
    const a = pts[0], b = pts[pts.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) pts.push([a[0], a[1]]); // fecha o anel
  }
  if (pts.length < 4) return "polígono com menos de 3 vértices";
  return pts;
}

function poligonoValido(coords: unknown): Position[][] | string {
  if (!Array.isArray(coords) || coords.length === 0) return "polígono vazio";
  const aneis: Position[][] = [];
  for (const anel of coords) {
    const r = anelValido(anel);
    if (typeof r === "string") return r;
    aneis.push(r);
  }
  return aneis;
}

/** Junta polígonos (Polygon/MultiPolygon) em UMA geometria. */
export function combinarGeometrias(geoms: GeometriaArea[]): GeometriaArea | null {
  const polys: Position[][][] = [];
  for (const g of geoms) {
    if (g.type === "Polygon") polys.push(g.coordinates);
    else polys.push(...g.coordinates);
  }
  if (polys.length === 0) return null;
  if (polys.length === 1) return { type: "Polygon", coordinates: polys[0] };
  return { type: "MultiPolygon", coordinates: polys };
}

/** Extrai todas as geometrias de área de qualquer GeoJSON (Feature, FC, Geometry, GeometryCollection). */
export function extrairGeometrias(obj: unknown): GeometriaArea[] {
  const out: GeometriaArea[] = [];
  const visitar = (o: unknown) => {
    if (!o || typeof o !== "object") return;
    const t = (o as { type?: string }).type;
    if (t === "FeatureCollection") (o as FeatureCollection).features?.forEach(visitar);
    else if (t === "Feature") visitar((o as Feature).geometry);
    else if (t === "GeometryCollection") (o as { geometries?: unknown[] }).geometries?.forEach(visitar);
    else if (t === "Polygon" || t === "MultiPolygon") out.push(o as GeometriaArea);
  };
  visitar(obj);
  return out;
}

/**
 * Valida e normaliza o GeoJSON recebido (Feature, FeatureCollection ou
 * geometria) para UMA geometria Polygon/MultiPolygon em WGS84 — anéis fechados,
 * sem Z, sem vértices repetidos, 9 casas decimais. Erro em texto se inválido.
 */
export function normalizarGeometria(entrada: unknown): { ok: true; geometry: GeometriaArea } | { ok: false; erro: string } {
  const geoms = extrairGeometrias(entrada);
  if (geoms.length === 0) return { ok: false, erro: "O GeoJSON não tem polígono (Polygon/MultiPolygon)." };
  const polys: Position[][][] = [];
  for (const g of geoms) {
    const lista = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    if (!Array.isArray(lista)) return { ok: false, erro: "Geometria inválida." };
    for (const c of lista) {
      const r = poligonoValido(c);
      if (typeof r === "string") return { ok: false, erro: `Geometria inválida: ${r}.` };
      polys.push(r);
    }
  }
  const geometry = combinarGeometrias(polys.map((coordinates) => ({ type: "Polygon", coordinates }) as Polygon))!;
  return { ok: true, geometry };
}

// ── Métricas ────────────────────────────────────────────────────────────────

export type Metricas = { areaHa: number; perimetroM: number; centroLat: number; centroLng: number; bbox: [number, number, number, number] };

// Área e perímetro no ELIPSOIDE (GRS80/SIRGAS 2000), não na esfera do turf: as
// coordenadas vão para uma Transversa de Mercator LOCAL (meridiano central no
// centro da área, k=1) e a conta é plana. Para áreas de até dezenas de km a
// distorção é < 0,001% — o mesmo princípio das áreas do SIGEF/memoriais. O turf
// (esfera) erra ~0,3% no perímetro perto do Equador; fica só como reserva para
// geometrias continentais (> ~300 km de largura).
function tmLocal(lng0: number, lat0: number) {
  return `+proj=tmerc +lat_0=${lat0} +lon_0=${lng0} +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs`;
}

function aneisDe(g: GeometriaArea): Position[][][] {
  return g.type === "Polygon" ? [g.coordinates] : g.coordinates;
}

function areaPerimetroPlano(g: GeometriaArea, def: string) {
  const conv = proj4("EPSG:4326", def);
  let area = 0, perim = 0;
  for (const poly of aneisDe(g)) {
    poly.forEach((anel, i) => {
      const pts = anel.map((p) => conv.forward([p[0], p[1]]));
      let a = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        a += pts[k][0] * pts[k + 1][1] - pts[k + 1][0] * pts[k][1];
        perim += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
      }
      area += (i === 0 ? 1 : -1) * Math.abs(a / 2); // furos subtraem
    });
  }
  return { area, perim };
}

export function metricas(g: GeometriaArea): Metricas {
  const f: Feature<GeometriaArea> = { type: "Feature", properties: {}, geometry: g };
  const c = turfCentroid(f).geometry.coordinates;
  const b = turfBbox(f) as [number, number, number, number];
  let m2: number, perimetroM: number;
  if (b[2] - b[0] < 3 && b[3] - b[1] < 3) {
    const r = areaPerimetroPlano(g, tmLocal(c[0], c[1]));
    m2 = r.area; perimetroM = r.perim;
  } else {
    m2 = turfArea(f);
    perimetroM = turfLength(f, { units: "kilometers" }) * 1000;
  }
  return { areaHa: m2 / 10_000, perimetroM, centroLat: c[1], centroLng: c[0], bbox: b };
}

/** Comprimento (m) de uma linha — régua (elipsoidal para trechos locais). */
export function comprimentoM(coords: Position[]): number {
  if (coords.length < 2) return 0;
  const lngs = coords.map((p) => p[0]), lats = coords.map((p) => p[1]);
  const largura = Math.max(...lngs) - Math.min(...lngs), altura = Math.max(...lats) - Math.min(...lats);
  if (largura < 3 && altura < 3) {
    const conv = proj4("EPSG:4326", tmLocal((Math.max(...lngs) + Math.min(...lngs)) / 2, (Math.max(...lats) + Math.min(...lats)) / 2));
    const pts = coords.map((p) => conv.forward([p[0], p[1]]));
    let d = 0;
    for (let k = 0; k < pts.length - 1; k++) d += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    return d;
  }
  return turfLength({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }, { units: "kilometers" }) * 1000;
}

/** Área (m²) de um anel desenhado — régua de área. */
export function areaM2(coords: Position[][]): number {
  const n = normalizarGeometria({ type: "Polygon", coordinates: coords });
  return n.ok ? metricas(n.geometry).areaHa * 10_000 : 0;
}

/** Bbox de várias geometrias. */
export function bboxDe(geoms: Geometry[]): [number, number, number, number] | null {
  if (geoms.length === 0) return null;
  return turfBbox({ type: "FeatureCollection", features: geoms.map((geometry) => ({ type: "Feature", properties: {}, geometry })) }) as [number, number, number, number];
}

// ── Formatação ──────────────────────────────────────────────────────────────

export const fmtHa = (ha: number, casas = 2) => `${ha.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })} ha`;
export function fmtDistancia(m: number) {
  return m >= 1000 ? `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} km` : `${m.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m`;
}
export function fmtAreaM2(m2: number) {
  return m2 >= 10_000 ? fmtHa(m2 / 10_000, 4) : `${m2.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m²`;
}

// ── Coordenada digitada ─────────────────────────────────────────────────────

/** "0°03'29.5\"S" / "-0.058" / "51 10 48 W" → graus decimais (com sinal). */
export function parseGrau(txt: string): number | null {
  const s = txt.trim().toUpperCase().replace(/,(?=\d)/g, ".");
  if (!s) return null;
  const hemi = /[NSEWLO]/.exec(s)?.[0] ?? null;
  const nums = s.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length === 0 || nums.length > 3) return null;
  const [g, m = 0, sec = 0] = nums;
  if (m < 0 || m >= 60 || sec < 0 || sec >= 60) return null;
  let v = Math.abs(g) + m / 60 + sec / 3600;
  const negativo = g < 0 || s.trim().startsWith("-") || hemi === "S" || hemi === "W" || hemi === "O";
  if (negativo) v = -v;
  return v;
}

/**
 * Lê "lat, long" em decimal ("-0.058, -51.18", "-0,058; -51,18") ou em
 * graus/min/seg ("0°03'29\"S 51°10'48\"W"). Devolve null se não entender.
 */
export function parseCoordenada(txt: string): { lat: number; lng: number } | null {
  const s = txt.trim();
  if (!s) return null;
  let partes: string[] = [];
  if (/[°'"NSEWLO]/i.test(s) && /\d\s*[NSEWLO]/i.test(s)) {
    // DMS: separa no hemisfério do primeiro valor
    const m = /^(.*?[NS])\s*[,;\s]\s*(.*[EWLO])$/i.exec(s) ?? /^(.*?[EWLO])\s*[,;\s]\s*(.*[NS])$/i.exec(s);
    if (!m) return null;
    partes = /[NS]$/i.test(m[1].trim()) ? [m[1], m[2]] : [m[2], m[1]];
  } else if (s.includes(";")) partes = s.split(";");
  else if (/^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(s)) partes = s.split(",");
  else if (/^\s*-?\d+,\d+\s*[\s,]\s*-?\d+,\d+\s*$/.test(s)) partes = s.split(/\s+|,\s+/).filter(Boolean);
  else partes = s.split(/[\s,]+/).filter(Boolean);
  if (partes.length !== 2) return null;
  const lat = parseGrau(partes[0]), lng = parseGrau(partes[1]);
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** -0.058 → 0°03'28,8"S */
export function fmtDms(v: number, eixo: "lat" | "lng") {
  const h = eixo === "lat" ? (v < 0 ? "S" : "N") : v < 0 ? "W" : "E";
  const a = Math.abs(v);
  const g = Math.floor(a), mf = (a - g) * 60, m = Math.floor(mf), s = (mf - m) * 60;
  return `${g}°${String(m).padStart(2, "0")}'${s.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}"${h}`;
}

// ── Exportação ──────────────────────────────────────────────────────────────

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** #rrggbb + opacidade → aabbggrr (cor KML). */
function corKml(hex: string, alpha: number) {
  const h = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? "f97316";
  const a = Math.round(alpha * 255).toString(16).padStart(2, "0");
  return `${a}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
}

export type AreaExport = { nome: string; descricao?: string | null; cor?: string | null; geojson: unknown; areaHa?: number; camada?: string | null };

function poligonoKml(coords: Position[][]) {
  const anel = (a: Position[]) => `<LinearRing><coordinates>${a.map((p) => `${p[0]},${p[1]},0`).join(" ")}</coordinates></LinearRing>`;
  const [ext, ...furos] = coords;
  return `<Polygon><outerBoundaryIs>${anel(ext)}</outerBoundaryIs>${furos.map((f) => `<innerBoundaryIs>${anel(f)}</innerBoundaryIs>`).join("")}</Polygon>`;
}

export function gerarKml(titulo: string, areas: AreaExport[]): string {
  const marcas = areas.map((a, i) => {
    const n = normalizarGeometria(a.geojson);
    if (!n.ok) return "";
    const g = n.geometry;
    const geom = g.type === "Polygon" ? poligonoKml(g.coordinates) : `<MultiGeometry>${g.coordinates.map(poligonoKml).join("")}</MultiGeometry>`;
    const ha = a.areaHa ?? metricas(g).areaHa;
    const cor = a.cor ?? "#f97316";
    return `<Style id="s${i}"><LineStyle><color>${corKml(cor, 1)}</color><width>2</width></LineStyle><PolyStyle><color>${corKml(cor, 0.35)}</color></PolyStyle></Style>
<Placemark><name>${xmlEsc(a.nome)}</name><description>${xmlEsc([a.descricao, `${fmtHa(ha, 4)}`, a.camada ? `Camada: ${a.camada}` : ""].filter(Boolean).join(" — "))}</description><styleUrl>#s${i}</styleUrl>
<ExtendedData><Data name="area_ha"><value>${ha.toFixed(4)}</value></Data></ExtendedData>${geom}</Placemark>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xmlEsc(titulo)}</name>
${marcas.join("\n")}
</Document></kml>
`;
}

export function gerarGeoJson(areas: AreaExport[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: areas.flatMap((a) => {
      const n = normalizarGeometria(a.geojson);
      if (!n.ok) return [];
      return [{ type: "Feature", geometry: n.geometry, properties: { nome: a.nome, descricao: a.descricao ?? null, camada: a.camada ?? null, cor: a.cor ?? null, area_ha: Number((a.areaHa ?? metricas(n.geometry).areaHa).toFixed(4)) } }];
    }),
  };
}
