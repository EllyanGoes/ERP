export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { COR_HEX, erro400, podeMapa, semPermissao } from "@/lib/mapa/server";

// GET /api/mapa/camadas — camadas da empresa ativa (ordem) com nº de áreas.
export async function GET() {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  const camadas = await prisma.mapaCamada.findMany({
    orderBy: [{ ordem: "asc" }, { nome: "asc" }],
    include: { _count: { select: { areas: true } } },
  });
  return NextResponse.json({ data: camadas });
}

// POST — nova camada { nome, cor?, ordem?, visivelPadrao? }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("mapa");
  if (!auth.ok) return auth.response;
  if (!(await podeMapa(auth.session, "camadas", "inserir"))) return semPermissao();
  const b = await req.json().catch(() => ({}));
  const nome = String(b.nome ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!nome) return erro400("Informe o nome da camada.");
  const cor = String(b.cor ?? "#f97316");
  if (!COR_HEX.test(cor)) return erro400("Cor inválida (use #rrggbb).");
  if (await prisma.mapaCamada.findFirst({ where: { nome: { equals: nome, mode: "insensitive" } }, select: { id: true } })) {
    return erro400(`Já existe a camada "${nome}".`);
  }
  const ultima = await prisma.mapaCamada.findFirst({ orderBy: { ordem: "desc" }, select: { ordem: true } });
  const camada = await prisma.mapaCamada.create({
    data: {
      empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID,
      nome, cor,
      ordem: Number.isFinite(Number(b.ordem)) && b.ordem != null ? Number(b.ordem) : (ultima?.ordem ?? -1) + 1,
      visivelPadrao: b.visivelPadrao !== false,
    },
  });
  return NextResponse.json({ data: camada }, { status: 201 });
}
