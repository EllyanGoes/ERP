// shpjs 6 não publica tipos — só o que o Mapa de Áreas usa.
declare module "shpjs" {
  import type { FeatureCollection, Geometry } from "geojson";
  export function parseShp(shp: ArrayBuffer | Uint8Array, prj?: string | ArrayBuffer | Uint8Array | false): Geometry[];
  export function parseDbf(dbf: ArrayBuffer | Uint8Array, cpg?: string | ArrayBuffer | Uint8Array): Record<string, unknown>[];
  export function combine(partes: [Geometry[], Record<string, unknown>[] | undefined]): FeatureCollection;
  const getShapefile: (base: string | ArrayBuffer, whiteList?: string[]) => Promise<FeatureCollection | FeatureCollection[]>;
  export default getShapefile;
}
