export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { salvarNaLixeira } from "@/lib/lixeira";
import { AREA_SELECT, camposArea, erro400, podeMapa, semPermissao, serializarArea } from "@/lib/mapa/server";

type Ctx = { params: { id: string } };
const naoAchou = () => NextResponse.json({ error: "Área não encontrada." }, { status: 404 });

export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  const area = await prisma.mapaArea.findFirst({ where: { id: params.id }, select: AREA_SELECT });
  if (!area) return naoAchou();
  return NextResponse.json({ data: serializarArea(area) });
}

// PATCH — qualquer subconjunto dos campos; geojson presente → revalida e remede.
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  if (!(await podeMapa(auth.session, "areas", "editar"))) return semPermissao();
  if (!(await prisma.mapaArea.findFirst({ where: { id: params.id }, select: { id: true } }))) return naoAchou();
  const b = await req.json().catch(() => ({}));
  const c = await camposArea(b, true);
  if (!c.ok) return erro400(c.erro);
  const area = await prisma.mapaArea.update({ where: { id: params.id }, data: c.data, select: AREA_SELECT });
  return NextResponse.json({ data: serializarArea(area) });
}

// DELETE — snapshot na lixeira (GeoJSON incluso) e exclui. O arquivo de origem no GED fica.
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  if (!(await podeMapa(auth.session, "areas", "excluir"))) return semPermissao();
  const area = await prisma.mapaArea.findFirst({ where: { id: params.id } });
  if (!area) return naoAchou();
  await prismaSemEscopo.$transaction(async (tx) => {
    await salvarNaLixeira(tx, {
      empresaId: area.empresaId ?? auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID,
      tipo: "MAPA_AREA",
      origemId: area.id,
      numero: null,
      descricao: `${area.nome} — ${Number(area.areaHa).toLocaleString("pt-BR", { maximumFractionDigits: 4 })} ha`,
      snapshot: area,
      apagadoPor: auth.session.nome,
    });
    await tx.mapaArea.delete({ where: { id: area.id } });
  });
  return NextResponse.json({ ok: true });
}
