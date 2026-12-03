// Mapa de Áreas — leitura de arquivos de polígono NO NAVEGADOR (também roda no
// Node se passar `parseXml`): KML, KMZ, GeoJSON/JSON, Shapefile (.zip com
// shp+dbf+prj) e planilha/CSV de vértices (lat/long ou E/N + zona UTM).
// Saída: feições Polygon/MultiPolygon em WGS84, já com área/perímetro.
import { kml as kmlParaGeoJson } from "@tmcw/togeojson";
import { strFromU8, unzipSync } from "fflate";
import { parseShp, parseDbf, combine } from "shpjs";
import proj4 from "proj4";
import * as XLSX from "xlsx";
import type { Feature, FeatureCollection, Geometry, Position } from "geojson";
import {
  type GeometriaArea, type ZonaUtm, epsgDoCrs, mapearCoordenadas, metricas, normalizarGeometria, pareceProjetada,
  parseGrau, reprojetarParaWgs84, utmParaLngLat,
} from "./geo";

export type FeicaoImportada = {
  nome: string;
  geometry: GeometriaArea;
  props: Record<string, unknown>;
  areaHa: number;
  perimetroM: number;
};

export type ResultadoImport = {
  formato: "KML" | "KMZ" | "GeoJSON" | "Shapefile" | "Planilha";
  feicoes: FeicaoImportada[];
  avisos: string[];
  /** Coordenadas em metros sem projeção declarada: pedir a zona UTM e reimportar. */
  precisaZona: boolean;
};

export type ArquivoEntrada = { name: string; bytes: Uint8Array };
export type OpcoesImport = {
  /** Zona UTM para coordenadas projetadas sem .prj/crs (ex.: "22S"). */
  zona?: ZonaUtm | null;
  /** Parser de XML (no navegador, DOMParser; no Node, @xmldom/xmldom). */
  parseXml?: (xml: string) => Document;
};

const ext = (nome: string) => nome.toLowerCase().split(".").pop() ?? "";

function parseXmlPadrao(xml: string): Document {
  if (typeof DOMParser === "undefined") throw new Error("DOMParser indisponível — passe opcoes.parseXml.");
  return new DOMParser().parseFromString(xml, "application/xml");
}

// ── Nome da feição a partir dos atributos ───────────────────────────────────
const CHAVES_NOME = /^(name|nome|nome_?area|denomina|denominacao|imovel|nome_?imovel|parcela|descri|descricao|label|titulo|id)$/i;
function nomeDaFeicao(props: Record<string, unknown> | null | undefined, i: number): string {
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (CHAVES_NOME.test(k) && v != null && String(v).trim() && typeof v !== "object") return String(v).trim().slice(0, 150);
    }
    for (const [k, v] of Object.entries(props)) {
      if (/nome|name|denomina|parcela|imovel/i.test(k) && v != null && String(v).trim() && typeof v !== "object") return String(v).trim().slice(0, 150);
    }
  }
  return `Feição ${i + 1}`;
}

// ── GeoJSON genérico → feições de área ──────────────────────────────────────

/** Linha fechada (ou quase) vira polígono — SIGEF/GPS às vezes exporta o perímetro como LineString. */
function linhaParaPoligono(coords: Position[]): Position[][] | null {
  if (coords.length < 4) return null;
  const a = coords[0], b = coords[coords.length - 1];
  const fechada = Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  return fechada ? [coords] : null;
}

function geometriasDeArea(g: Geometry | null, avisos: Set<string>): GeometriaArea[] {
  if (!g) return [];
  switch (g.type) {
    case "Polygon":
    case "MultiPolygon":
      return [g];
    case "LineString": {
      const p = linhaParaPoligono(g.coordinates);
      if (p) { avisos.add("Linhas fechadas foram convertidas em polígono."); return [{ type: "Polygon", coordinates: p }]; }
      avisos.add("Linhas abertas foram ignoradas (só polígonos viram área).");
      return [];
    }
    case "MultiLineString": {
      const out: GeometriaArea[] = [];
      for (const l of g.coordinates) {
        const p = linhaParaPoligono(l);
        if (p) out.push({ type: "Polygon", coordinates: p });
      }
      if (out.length) avisos.add("Linhas fechadas foram convertidas em polígono.");
      else avisos.add("Linhas abertas foram ignoradas (só polígonos viram área).");
      return out;
    }
    case "GeometryCollection":
      return g.geometries.flatMap((x) => geometriasDeArea(x, avisos));
    default:
      avisos.add("Pontos (marcadores) foram ignorados — só polígonos viram área.");
      return [];
  }
}

function feicoesDeColecao(
  fc: FeatureCollection | Feature | Geometry,
  avisos: Set<string>,
  reprojetar: ((g: Geometry) => Geometry) | null,
): { feicoes: FeicaoImportada[]; projetada: boolean } {
  const features: Feature[] =
    fc.type === "FeatureCollection" ? fc.features : fc.type === "Feature" ? [fc] : [{ type: "Feature", properties: {}, geometry: fc }];
  const feicoes: FeicaoImportada[] = [];
  let projetada = false;
  features.forEach((f, i) => {
    let geoms = geometriasDeArea(f.geometry, avisos);
    if (geoms.length === 0) return;
    if (reprojetar) geoms = geoms.map((g) => reprojetar(g) as GeometriaArea);
    if (geoms.some((g) => pareceProjetada(g))) { projetada = true; return; }
    const n = normalizarGeometria({ type: "GeometryCollection", geometries: geoms });
    if (!n.ok) { avisos.add(`"${nomeDaFeicao(f.properties, i)}": ${n.erro}`); return; }
    const m = metricas(n.geometry);
    feicoes.push({ nome: nomeDaFeicao(f.properties, i), geometry: n.geometry, props: (f.properties ?? {}) as Record<string, unknown>, areaHa: m.areaHa, perimetroM: m.perimetroM });
  });
  return { feicoes, projetada };
}

// ── Formatos ────────────────────────────────────────────────────────────────

function lerKml(xml: string, op: OpcoesImport, avisos: Set<string>) {
  const doc = (op.parseXml ?? parseXmlPadrao)(xml);
  const fc = kmlParaGeoJson(doc) as FeatureCollection;
  return feicoesDeColecao(fc, avisos, null);
}

function lerGeoJson(txt: string, op: OpcoesImport, avisos: Set<string>) {
  let obj: unknown;
  try { obj = JSON.parse(txt); } catch { throw new Error("JSON inválido."); }
  const epsg = epsgDoCrs(obj);
  let reproj: ((g: Geometry) => Geometry) | null = null;
  if (epsg && epsg !== 4326 && epsg !== 4674 && proj4.defs(`EPSG:${epsg}`)) {
    reproj = (g) => reprojetarParaWgs84(g, { epsg });
    avisos.add(`Reprojetado de EPSG:${epsg} para WGS84.`);
  } else if (op.zona) {
    reproj = (g) => (pareceProjetada(g) ? reprojetarParaWgs84(g, { zona: op.zona }) : g);
  }
  return feicoesDeColecao(obj as FeatureCollection, avisos, reproj);
}

/** Zona UTM a partir do WKT do .prj ("SIRGAS_2000_UTM_Zone_22S", "UTM zone 22S", "fuso 22 sul"). */
export function zonaDoPrj(prj: string): ZonaUtm | null {
  if (!/UTM|Transverse_Mercator/i.test(prj)) return null;
  const m = /zone[_\s]*(\d{1,2})\s*([NS])?/i.exec(prj) ?? /fuso[_\s]*(\d{1,2})\s*([NS])?/i.exec(prj);
  if (m) {
    const sul = m[2] ? m[2].toUpperCase() === "S" : /south|sul|false_northing["',\s]+10000000/i.test(prj);
    return `${m[1]}${sul ? "S" : "N"}`;
  }
  const cm = /central_meridian["',\s]+(-?\d+(?:\.\d+)?)/i.exec(prj);
  if (cm) {
    const zona = Math.floor((Number(cm[1]) + 180) / 6) + 1;
    const sul = /false_northing["',\s]+10000000/i.test(prj);
    return `${zona}${sul ? "S" : "N"}`;
  }
  return null;
}

function lerShapefile(arquivos: Record<string, Uint8Array>, op: OpcoesImport, avisos: Set<string>) {
  const chaves = Object.keys(arquivos).filter((k) => !k.includes("__MACOSX"));
  const shps = chaves.filter((k) => k.toLowerCase().endsWith(".shp"));
  const feicoes: FeicaoImportada[] = [];
  let projetada = false;
  for (const shp of shps) {
    const base = shp.slice(0, -4);
    const achar = (e: string) => chaves.find((k) => k.toLowerCase() === `${base}.${e}`.toLowerCase());
    const dbfK = achar("dbf"), prjK = achar("prj"), cpgK = achar("cpg");
    const geoms = parseShp(arquivos[shp]);
    const attrs = dbfK ? parseDbf(arquivos[dbfK], cpgK ? arquivos[cpgK] : undefined) : undefined;
    const fc = combine([geoms, attrs]);
    let reproj: ((g: Geometry) => Geometry) | null = null;
    const prj = prjK ? strFromU8(arquivos[prjK]) : null;
    if (prj) {
      const zona = zonaDoPrj(prj);
      if (zona) {
        reproj = (g) => reprojetarParaWgs84(g, { zona });
        avisos.add(`Reprojetado de UTM ${zona} (SIRGAS 2000) para WGS84.`);
      } else if (!/^\s*GEOGCS/i.test(prj)) {
        try {
          const conv = proj4(prj, "EPSG:4326");
          reproj = (g) => mapearCoordenadas(g, (p) => conv.forward([p[0], p[1]]));
          avisos.add("Reprojetado pelo .prj para WGS84.");
        } catch {
          avisos.add("Não entendi o .prj — confira a posição no mapa.");
        }
      }
    } else if (op.zona) {
      reproj = (g) => (pareceProjetada(g) ? reprojetarParaWgs84(g, { zona: op.zona }) : g);
    }
    const r = feicoesDeColecao(fc, avisos, reproj);
    feicoes.push(...r.feicoes);
    projetada ||= r.projetada;
  }
  return { feicoes, projetada };
}

// Planilha / CSV de vértices
const COL = {
  lat: /^(lat|latitude|y_?lat)$/i,
  lng: /^(lon|long|lng|longitude|x_?lon)$/i,
  e: /^(e|este|easting|x|coord_?e|utm_?e|e_?utm|coordenada_?e)$/i,
  n: /^(n|norte|northing|y|coord_?n|utm_?n|n_?utm|coordenada_?n)$/i,
  zona: /^(zona|fuso|zone|zona_?utm)$/i,
  grupo: /^(poligono|pol[ií]gono|nome|area|[áa]rea|parcela|feicao|feição|id_?poligono|grupo)$/i,
};

function numeroBR(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/[°'"NSEWLO]/i.test(s)) return parseGrau(s);
  let t = s.replace(/\s/g, "");
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function lerPlanilha(bytes: Uint8Array, nomeArquivo: string, op: OpcoesImport, avisos: Set<string>) {
  const csv = /\.(csv|txt)$/i.test(nomeArquivo);
  const wb = csv
    ? XLSX.read(new TextDecoder().decode(bytes), { type: "string", raw: true })
    : XLSX.read(bytes, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const linhas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, blankrows: false });
  if (linhas.length < 2) throw new Error("Planilha vazia.");
  // cabeçalho: primeira linha com alguma coluna reconhecida
  const hIdx = linhas.findIndex((l) => l.some((c) => typeof c === "string" && Object.values(COL).some((re) => re.test(c.trim()))));
  if (hIdx < 0) throw new Error("A planilha precisa de cabeçalho: lat/long (graus) ou E/N (UTM) — opcionalmente zona e polígono/nome.");
  const head = linhas[hIdx].map((c) => String(c ?? "").trim());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const iLat = col(COL.lat), iLng = col(COL.lng), iE = col(COL.e), iN = col(COL.n), iZ = col(COL.zona), iG = col(COL.grupo);
  const geografica = iLat >= 0 && iLng >= 0;
  if (!geografica && !(iE >= 0 && iN >= 0)) throw new Error("Não achei as colunas de coordenada (lat/long ou E/N).");
  if (!geografica && iZ < 0 && !op.zona) return { feicoes: [], projetada: true };

  const grupos = new Map<string, Position[]>();
  for (const l of linhas.slice(hIdx + 1)) {
    const g = iG >= 0 ? String(l[iG] ?? "").trim() || "Área" : "Área";
    let p: Position | null = null;
    if (geografica) {
      const lat = numeroBR(l[iLat]), lng = numeroBR(l[iLng]);
      if (lat != null && lng != null) p = [lng, lat];
    } else {
      const e = numeroBR(l[iE]), n = numeroBR(l[iN]);
      let zona = op.zona ?? null;
      if (iZ >= 0 && l[iZ] != null && String(l[iZ]).trim()) {
        const z = String(l[iZ]).trim().toUpperCase().replace(/\s+/g, "");
        zona = /^\d{1,2}[NS]$/.test(z) ? z : /^\d{1,2}$/.test(z) ? `${z}${(op.zona ?? "22S").slice(-1)}` : zona;
      }
      if (e != null && n != null && zona) p = utmParaLngLat(e, n, zona);
    }
    if (!p) continue;
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g)!.push(p);
  }
  const fc: FeatureCollection = {
    type: "FeatureCollection",
    features: Array.from(grupos.entries())
      .filter(([, pts]) => pts.length >= 3)
      .map(([nome, pts]) => ({ type: "Feature", properties: { nome }, geometry: { type: "Polygon", coordinates: [pts] } })),
  };
  Array.from(grupos.entries()).filter(([, pts]) => pts.length < 3).forEach(([nome]) => avisos.add(`"${nome}" tem menos de 3 vértices — ignorado.`));
  if (!geografica) avisos.add("Vértices convertidos de UTM (SIRGAS 2000) para WGS84.");
  return feicoesDeColecao(fc, avisos, null);
}

/** Lê o arquivo e devolve as feições de área. Lança Error com mensagem para o usuário. */
export async function importarArquivo(arq: ArquivoEntrada, op: OpcoesImport = {}): Promise<ResultadoImport> {
  const avisos = new Set<string>();
  const e = ext(arq.name);
  let formato: ResultadoImport["formato"];
  let r: { feicoes: FeicaoImportada[]; projetada: boolean };

  if (e === "kml") {
    formato = "KML";
    r = lerKml(strFromU8(arq.bytes), op, avisos);
  } else if (e === "kmz" || e === "zip") {
    let arquivos: Record<string, Uint8Array>;
    try { arquivos = unzipSync(arq.bytes); } catch { throw new Error("Não consegui abrir o arquivo compactado."); }
    const nomes = Object.keys(arquivos).filter((k) => !k.includes("__MACOSX"));
    const shp = nomes.some((k) => k.toLowerCase().endsWith(".shp"));
    const kmlK = nomes.find((k) => k.toLowerCase() === "doc.kml") ?? nomes.find((k) => k.toLowerCase().endsWith(".kml"));
    const jsonK = nomes.find((k) => /\.(geo)?json$/i.test(k));
    if (shp) { formato = "Shapefile"; r = lerShapefile(arquivos, op, avisos); }
    else if (kmlK) { formato = e === "kmz" ? "KMZ" : "KML"; r = lerKml(strFromU8(arquivos[kmlK]), op, avisos); }
    else if (jsonK) { formato = "GeoJSON"; r = lerGeoJson(strFromU8(arquivos[jsonK]), op, avisos); }
    else throw new Error("O .zip não tem shapefile (.shp), KML nem GeoJSON.");
  } else if (e === "geojson" || e === "json") {
    formato = "GeoJSON";
    r = lerGeoJson(strFromU8(arq.bytes), op, avisos);
  } else if (["csv", "txt", "xlsx", "xls", "ods"].includes(e)) {
    formato = "Planilha";
    r = lerPlanilha(arq.bytes, arq.name, op, avisos);
  } else {
    throw new Error("Formato não suportado. Use KML, KMZ, GeoJSON, Shapefile (.zip) ou planilha/CSV de vértices.");
  }

  if (r.projetada && !op.zona) return { formato, feicoes: [], avisos: Array.from(avisos), precisaZona: true };
  if (r.feicoes.length === 0 && !r.projetada) throw new Error(avisos.size ? Array.from(avisos).join(" ") : "Nenhum polígono encontrado no arquivo.");
  return { formato, feicoes: r.feicoes, avisos: Array.from(avisos), precisaZona: false };
}
