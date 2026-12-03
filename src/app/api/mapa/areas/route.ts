export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getUserModulos, hasModulo, requireModulo, requireModuloAny } from "@/lib/permissions";
import { prisma, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { filtroVisibilidade } from "@/lib/processos";
import { AREA_SELECT, camposArea, erro400, podeMapa, semPermissao, serializarArea } from "@/lib/mapa/server";

// GET /api/mapa/areas?camadaId=&processoId=&contratoId=&busca=&semGeo=1
// Leitura cruzada: quem tem só "processos" (aba Mapa do processo) lê apenas as
// áreas de um processo que ele enxerga — sempre com processoId.
export async function GET(req: NextRequest) {
  const auth = await requireModuloAny(["mapa", "processos"]);
  if (!auth.ok) return auth.response;
  const sp = req.nextUrl.searchParams;
  const processoId = sp.get("processoId");
  const temMapa = auth.session.perfil === "ADMIN" || hasModulo(await getUserModulos(auth.session.sub), "mapa");
  if (!temMapa) {
    if (!processoId) return NextResponse.json({ error: "Sem permissão para o Mapa de Áreas." }, { status: 403 });
    const visivel = await prisma.processo.findFirst({ where: { AND: [{ id: processoId }, await filtroVisibilidade(auth.session)] }, select: { id: true } });
    if (!visivel) return NextResponse.json({ data: [] });
  }
  const where: Prisma.MapaAreaWhereInput = {};
  if (sp.get("camadaId")) where.camadaId = sp.get("camadaId") === "sem" ? null : sp.get("camadaId");
  if (processoId) where.processoId = processoId;
  if (sp.get("contratoId")) where.contratoId = sp.get("contratoId");
  const busca = sp.get("busca")?.trim();
  if (busca) where.OR = [{ nome: { contains: busca, mode: "insensitive" } }, { tags: { has: busca.toLowerCase() } }];
  const semGeo = sp.get("semGeo") === "1" || !temMapa;
  const areas = await prisma.mapaArea.findMany({ where, orderBy: [{ nome: "asc" }], select: { ...AREA_SELECT, geojson: !semGeo } });
  return NextResponse.json({ data: areas.map(serializarArea) });
}

// POST — nova área { nome, geojson, camadaId?, descricao?, cor?, tags?, processoId?, contratoId?, documentoOrigemId? }
// área/perímetro/centro são calculados aqui (turf/proj4), nunca aceitos do cliente.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  if (!(await podeMapa(auth.session, "areas", "inserir"))) return semPermissao();
  const b = await req.json().catch(() => ({}));
  const c = await camposArea(b, false);
  if (!c.ok) return erro400(c.erro);
  const area = await prisma.mapaArea.create({
    data: { ...(c.data as Prisma.MapaAreaUncheckedCreateInput), empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID },
    select: AREA_SELECT,
  });
  return NextResponse.json({ data: serializarArea(area) }, { status: 201 });
}
