export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { COR_HEX, erro400, podeMapa, semPermissao } from "@/lib/mapa/server";

type Ctx = { params: { id: string } };

// PATCH — { nome?, cor?, ordem?, visivelPadrao? }
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  if (!(await podeMapa(auth.session, "camadas", "editar"))) return semPermissao();
  const atual = await prisma.mapaCamada.findFirst({ where: { id: params.id }, select: { id: true } });
  if (!atual) return NextResponse.json({ error: "Camada não encontrada." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const data: { nome?: string; cor?: string; ordem?: number; visivelPadrao?: boolean } = {};
  if ("nome" in b) {
    const nome = String(b.nome ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!nome) return erro400("Informe o nome da camada.");
    if (await prisma.mapaCamada.findFirst({ where: { nome: { equals: nome, mode: "insensitive" }, id: { not: params.id } }, select: { id: true } })) {
      return erro400(`Já existe a camada "${nome}".`);
    }
    data.nome = nome;
  }
  if ("cor" in b) {
    if (!COR_HEX.test(String(b.cor))) return erro400("Cor inválida (use #rrggbb).");
    data.cor = String(b.cor);
  }
  if ("ordem" in b && Number.isFinite(Number(b.ordem))) data.ordem = Number(b.ordem);
  if ("visivelPadrao" in b) data.visivelPadrao = !!b.visivelPadrao;
  const camada = await prisma.mapaCamada.update({ where: { id: params.id }, data });
  return NextResponse.json({ data: camada });
}

// DELETE — exclui a camada; as áreas dela ficam "sem camada" (FK SET NULL), nada se perde.
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  if (!(await podeMapa(auth.session, "camadas", "excluir"))) return semPermissao();
  const atual = await prisma.mapaCamada.findFirst({ where: { id: params.id }, select: { id: true, _count: { select: { areas: true } } } });
  if (!atual) return NextResponse.json({ error: "Camada não encontrada." }, { status: 404 });
  await prisma.mapaCamada.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true, areasSemCamada: atual._count.areas });
}
