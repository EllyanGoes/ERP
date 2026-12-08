export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { salvarNaLixeira } from "@/lib/lixeira";

// DDS — Diálogo Diário de Segurança (DDS-0001 por empresa): tema, ministrante,
// participantes; comprovação = lista assinada + fotos (rota /fotos).

const INCLUDE = {
  temaCadastro: { select: { id: true, titulo: true } },
  participantes: { select: { colaboradorId: true, colaborador: { select: { id: true, nome: true, ativo: true } } } },
  fotos: { orderBy: { createdAt: "asc" as const }, select: { id: true, documentoId: true, legenda: true } },
};

type Corpo = {
  data?: string; horaInicio?: string | null; duracaoMin?: number | string | null; temaId?: string | null; tema?: string | null;
  conteudo?: string | null; instrutorId?: string | null; ministrante?: string | null; local?: string | null;
  listaPresencaDocumentoId?: string | null; observacoes?: string | null; participantes?: unknown;
};

/** Tema: o do cadastro (retrato do título) ou texto livre. */
async function resolverTema(b: Corpo): Promise<{ temaId: string | null; tema: string } | null> {
  if (b.temaId) {
    const t = await prisma.sstDdsTema.findUnique({ where: { id: b.temaId }, select: { id: true, titulo: true } });
    if (t) return { temaId: t.id, tema: t.titulo };
  }
  const livre = String(b.tema ?? "").trim();
  return livre ? { temaId: null, tema: livre } : null;
}

const idsParticipantes = (v: unknown): string[] | null =>
  Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === "string" && !!x))) : null;

// GET /api/sst/dds?colaboradorId=&de=&ate=
export async function GET(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const sp = new URL(req.url).searchParams;
  const colaboradorId = sp.get("colaboradorId");
  const de = sp.get("de"), ate = sp.get("ate");
  const data = await prisma.sstDds.findMany({
    where: {
      ...(colaboradorId ? { participantes: { some: { colaboradorId } } } : {}),
      ...(de || ate ? { data: { ...(de ? { gte: new Date(de) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59`) } : {}) } } : {}),
    },
    orderBy: [{ data: "desc" }, { numero: "desc" }], take: 500, include: INCLUDE,
  });
  return NextResponse.json({ data });
}

// POST { data, horaInicio?, duracaoMin?, temaId? | tema, conteudo?, instrutorId?, ministrante?, local?, listaPresencaDocumentoId?, observacoes?, participantes: [colaboradorId] }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const b: Corpo = await req.json().catch(() => ({}));
  const tema = await resolverTema(b);
  if (!tema) return NextResponse.json({ error: "Informe o tema do DDS." }, { status: 400 });
  const ids = idsParticipantes(b.participantes) ?? [];
  if (ids.length === 0) return NextResponse.json({ error: "Marque ao menos um participante." }, { status: 400 });
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const numero = generateSimpleDocNumber("DDS", await proximaSequenciaDaEmpresa(empresaId, "DDS"));
  const d = await prisma.sstDds.create({
    data: {
      empresaId, numero, data: b.data ? new Date(b.data) : new Date(), ...tema,
      horaInicio: b.horaInicio?.trim() || null, duracaoMin: b.duracaoMin ? Number(b.duracaoMin) : null,
      conteudo: b.conteudo?.trim() || null, instrutorId: b.instrutorId || null, ministrante: b.ministrante?.trim() || null,
      local: b.local?.trim() || null, listaPresencaDocumentoId: b.listaPresencaDocumentoId || null, observacoes: b.observacoes?.trim() || null,
      participantes: { create: ids.map((colaboradorId) => ({ colaboradorId })) },
    },
    include: INCLUDE,
  });
  return NextResponse.json({ data: d }, { status: 201 });
}

// PATCH ?id= { ...campos, participantes?: [colaboradorId] } — só altera o que vier.
export async function PATCH(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const b: Corpo = await req.json().catch(() => ({}));
  const atual = await prisma.sstDds.findUnique({ where: { id }, select: { id: true } });
  if (!atual) return NextResponse.json({ error: "DDS não encontrado" }, { status: 404 });
  let tema: { temaId: string | null; tema: string } | null = null;
  if (b.temaId !== undefined || b.tema !== undefined) {
    tema = await resolverTema(b);
    if (!tema) return NextResponse.json({ error: "Informe o tema do DDS." }, { status: 400 });
  }
  const ids = idsParticipantes(b.participantes);
  if (ids && ids.length === 0) return NextResponse.json({ error: "Marque ao menos um participante." }, { status: 400 });
  const txt = (v: string | null | undefined) => v?.trim() || null;
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.sstDds.update({
      where: { id },
      data: {
        ...(tema ?? {}),
        ...(b.data ? { data: new Date(b.data) } : {}),
        ...(b.horaInicio !== undefined ? { horaInicio: txt(b.horaInicio) } : {}),
        ...(b.duracaoMin !== undefined ? { duracaoMin: b.duracaoMin ? Number(b.duracaoMin) : null } : {}),
        ...(b.conteudo !== undefined ? { conteudo: txt(b.conteudo) } : {}),
        ...(b.instrutorId !== undefined ? { instrutorId: b.instrutorId || null } : {}),
        ...(b.ministrante !== undefined ? { ministrante: txt(b.ministrante) } : {}),
        ...(b.local !== undefined ? { local: txt(b.local) } : {}),
        ...(b.listaPresencaDocumentoId !== undefined ? { listaPresencaDocumentoId: b.listaPresencaDocumentoId || null } : {}),
        ...(b.observacoes !== undefined ? { observacoes: txt(b.observacoes) } : {}),
      },
    });
    if (ids) {
      await tx.sstDdsParticipante.deleteMany({ where: { ddsId: id, colaboradorId: { notIn: ids } } });
      await tx.sstDdsParticipante.createMany({ data: ids.map((colaboradorId) => ({ ddsId: id, colaboradorId })), skipDuplicates: true });
    }
  });
  return NextResponse.json({ ok: true });
}

// DELETE ?id= — vai para a lixeira (snapshot). Fotos/lista continuam no GED.
export async function DELETE(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const d = await prisma.sstDds.findUnique({ where: { id }, include: INCLUDE });
  if (!d) return NextResponse.json({ error: "DDS não encontrado" }, { status: 404 });
  await prismaSemEscopo.$transaction(async (tx) => {
    await salvarNaLixeira(tx, { empresaId: d.empresaId, tipo: "SST_REGISTRO", origemId: d.id, numero: d.numero, descricao: `DDS ${d.numero} — ${d.tema}`, snapshot: d, apagadoPor: auth.session.nome });
    await tx.sstDds.delete({ where: { id } });
  });
  return NextResponse.json({ ok: true });
}
