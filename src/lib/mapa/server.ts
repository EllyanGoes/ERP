// Mapa de Áreas — helpers das rotas (permissão granular, leitura do corpo,
// serialização). Geometria sempre revalidada e medida AQUI (o cliente só sugere).
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { temPermissao } from "@/lib/permissions";
import { metricas, normalizarGeometria } from "@/lib/mapa/geo";

type Sessao = { sub: string; perfil: string };

/** Ação granular do módulo mapa ("areas"/"camadas" × inserir/editar/excluir). */
export async function podeMapa(session: Sessao, recurso: "areas" | "camadas", acao: "ver" | "inserir" | "editar" | "excluir") {
  return session.perfil === "ADMIN" || temPermissao(session.sub, `mapa.${recurso}.${acao}`);
}

export const semPermissao = (msg = "Sem permissão para esta ação no Mapa de Áreas.") => NextResponse.json({ error: msg }, { status: 403 });
export const erro400 = (msg: string) => NextResponse.json({ error: msg }, { status: 400 });

export const COR_HEX = /^#[0-9a-f]{6}$/i;

export const AREA_SELECT = {
  id: true, nome: true, descricao: true, geojson: true, areaHa: true, perimetroM: true, centroLat: true, centroLng: true,
  cor: true, tags: true, camadaId: true, processoId: true, contratoId: true, documentoOrigemId: true,
  criadoPor: true, atualizadoPor: true, createdAt: true, updatedAt: true,
  camada: { select: { id: true, nome: true, cor: true } },
  processo: { select: { id: true, codigo: true, titulo: true } },
  contrato: { select: { id: true, numero: true, titulo: true } },
  documentoOrigem: { select: { id: true, titulo: true, versaoVigente: { select: { nome: true } } } },
} satisfies Prisma.MapaAreaSelect;

export function serializarArea<T extends { areaHa: Prisma.Decimal; perimetroM: Prisma.Decimal }>(a: T) {
  return { ...a, areaHa: Number(a.areaHa), perimetroM: Number(a.perimetroM) };
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);
const tags = (v: unknown) =>
  Array.isArray(v) ? Array.from(new Set(v.map((t) => String(t).trim().toLowerCase()).filter(Boolean))).slice(0, 30)
    : typeof v === "string" ? Array.from(new Set(v.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))).slice(0, 30) : [];

/**
 * Campos de área a partir do corpo (POST: todos; PATCH: só os presentes).
 * Vínculos (camada/processo/contrato/documento) são conferidos na empresa ativa
 * (prisma escopado). Geometria: valida + mede no servidor.
 */
export async function camposArea(b: Record<string, unknown>, parcial: boolean): Promise<{ ok: true; data: Prisma.MapaAreaUncheckedUpdateInput } | { ok: false; erro: string }> {
  const data: Prisma.MapaAreaUncheckedUpdateInput = {};
  if (!parcial || "nome" in b) {
    const nome = str(b.nome, 150);
    if (!nome) return { ok: false, erro: "Informe o nome da área." };
    data.nome = nome;
  }
  if ("descricao" in b) data.descricao = str(b.descricao, 4000);
  if ("cor" in b) {
    const cor = str(b.cor, 7);
    if (cor && !COR_HEX.test(cor)) return { ok: false, erro: "Cor inválida (use #rrggbb)." };
    data.cor = cor;
  }
  if ("tags" in b) data.tags = tags(b.tags);
  if ("camadaId" in b) {
    const id = str(b.camadaId, 50);
    if (id && !(await prisma.mapaCamada.findFirst({ where: { id }, select: { id: true } }))) return { ok: false, erro: "Camada não encontrada." };
    data.camadaId = id;
  }
  if ("processoId" in b) {
    const id = str(b.processoId, 50);
    if (id && !(await prisma.processo.findFirst({ where: { id }, select: { id: true } }))) return { ok: false, erro: "Processo não encontrado nesta empresa." };
    data.processoId = id;
  }
  if ("contratoId" in b) {
    const id = str(b.contratoId, 50);
    if (id && !(await prisma.contrato.findFirst({ where: { id }, select: { id: true } }))) return { ok: false, erro: "Contrato não encontrado nesta empresa." };
    data.contratoId = id;
  }
  if ("documentoOrigemId" in b) {
    const id = str(b.documentoOrigemId, 50);
    if (id && !(await prisma.documento.findFirst({ where: { id }, select: { id: true } }))) return { ok: false, erro: "Documento de origem não encontrado no GED." };
    data.documentoOrigemId = id;
  }
  if (!parcial || "geojson" in b) {
    if (JSON.stringify(b.geojson ?? null).length > 5_000_000) return { ok: false, erro: "Geometria grande demais (máx. ~5 MB)." };
    const n = normalizarGeometria(b.geojson);
    if (!n.ok) return { ok: false, erro: n.erro };
    const m = metricas(n.geometry);
    if (!(m.areaHa > 0)) return { ok: false, erro: "A área do polígono é zero." };
    data.geojson = { type: "Feature", properties: {}, geometry: n.geometry } as unknown as Prisma.InputJsonValue;
    data.areaHa = Number(m.areaHa.toFixed(4));
    data.perimetroM = Number(m.perimetroM.toFixed(2));
    data.centroLat = m.centroLat;
    data.centroLng = m.centroLng;
  }
  return { ok: true, data };
}
