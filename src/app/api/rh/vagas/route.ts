export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { ETAPAS_PADRAO } from "@/lib/rh-recrutamento-const";
import { slugVaga } from "@/lib/rh-recrutamento";

// GET — vagas da empresa com contagem do funil.
export async function GET() {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const vagas = await prisma.rhVaga.findMany({
    orderBy: [{ status: "asc" }, { abertaEm: "desc" }], take: 500,
    select: {
      id: true, numero: true, titulo: true, quantidade: true, status: true, publicada: true, slug: true, abertaEm: true, fechadaEm: true, cidade: true, etapas: true,
      cargo: { select: { nome: true } }, requisicao: { select: { numero: true } },
      candidaturas: { select: { situacao: true, etapa: true } },
    },
  });
  const data = vagas.map(({ candidaturas, ...v }) => ({
    ...v,
    funil: { total: candidaturas.length, andamento: candidaturas.filter((c) => c.situacao === "EM_ANDAMENTO").length, contratados: candidaturas.filter((c) => c.situacao === "CONTRATADO").length },
  }));
  return NextResponse.json({ data });
}

// POST { titulo, cargoId?, quantidade?, cidade? } — vaga SEM requisição (banco de talentos contínuo): só ADMIN.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  if (auth.session.perfil !== "ADMIN") return NextResponse.json({ error: "Vaga sem requisição aprovada só pelo administrador. Abra uma requisição de vaga." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const titulo = String(b.titulo ?? "").trim();
  if (!titulo) return NextResponse.json({ error: "Informe o título." }, { status: 400 });
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const cargo = b.cargoId ? await prisma.rhCargo.findUnique({ where: { id: String(b.cargoId) } }) : null;
  const numero = generateSimpleDocNumber("VAG", await proximaSequenciaDaEmpresa(empresaId, "VAG"));
  const v = await prisma.rhVaga.create({
    data: {
      empresaId, numero, titulo, cargoId: cargo?.id ?? null, setorId: cargo?.setorId ?? null, quantidade: Math.max(1, Number(b.quantidade) || 1),
      cidade: String(b.cidade ?? "").trim() || null, slug: slugVaga(titulo), responsavelId: auth.session.sub, etapas: ETAPAS_PADRAO, criadoPor: auth.session.nome,
      descricaoPublica: [cargo?.descricao && `Atividades\n${cargo.descricao}`, cargo?.requisitos && `Requisitos\n${cargo.requisitos}`].filter(Boolean).join("\n\n") || null,
    },
    select: { id: true },
  });
  return NextResponse.json({ data: v }, { status: 201 });
}
