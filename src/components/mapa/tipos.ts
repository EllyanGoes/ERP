// Tipos do Mapa de Áreas (cliente).
import type { GeometriaArea } from "@/lib/mapa/geo";

export type Camada = {
  id: string;
  nome: string;
  cor: string;
  ordem: number;
  visivelPadrao: boolean;
  _count?: { areas: number };
};

export type Area = {
  id: string;
  nome: string;
  descricao: string | null;
  geojson: { type: "Feature"; properties: Record<string, unknown>; geometry: GeometriaArea };
  areaHa: number;
  perimetroM: number;
  centroLat: number;
  centroLng: number;
  cor: string | null;
  tags: string[];
  camadaId: string | null;
  processoId: string | null;
  contratoId: string | null;
  documentoOrigemId: string | null;
  criadoPor: string | null;
  atualizadoPor: string | null;
  createdAt: string;
  updatedAt: string;
  camada: { id: string; nome: string; cor: string } | null;
  processo: { id: string; codigo: string; titulo: string } | null;
  contrato: { id: string; numero: string; titulo: string } | null;
  documentoOrigem: { id: string; titulo: string; versaoVigente: { nome: string } | null } | null;
};

export type Opcoes = {
  processos: { id: string; codigo: string; titulo: string; imovel: string | null }[];
  contratos: { id: string; numero: string; titulo: string }[];
  pastas: { id: string; slug: string; nome: string; caminho: string }[];
  podeDocumentos: boolean;
  pode: { inserir: boolean; editar: boolean; excluir: boolean; camadaInserir: boolean; camadaEditar: boolean; camadaExcluir: boolean };
};

export const COR_PADRAO = "#f97316";
export const SEM_CAMADA = "sem";

/** Cores distintas para a comparação (área do título × área medida…). */
export const CORES_COMPARACAO = ["#22d3ee", "#f43f5e", "#a3e635", "#facc15", "#c084fc", "#fb923c"];

/** Camadas sugeridas quando a empresa ainda não tem nenhuma (criadas só no clique). */
export const CAMADAS_SUGERIDAS: { nome: string; cor: string }[] = [
  { nome: "Jazidas / Licença de operação", cor: "#f97316" },
  { nome: "Imóveis", cor: "#facc15" },
  { nome: "APP/Reserva legal", cor: "#22c55e" },
  { nome: "Fábrica", cor: "#3b82f6" },
];

export const corDaArea = (a: Pick<Area, "cor" | "camada">) => a.cor ?? a.camada?.cor ?? COR_PADRAO;

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j as T;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Dispara o download de um texto no navegador. */
export function baixarArquivo(nome: string, conteudo: string, mime: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const nomeArquivoSeguro = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(0, 80) || "area";
