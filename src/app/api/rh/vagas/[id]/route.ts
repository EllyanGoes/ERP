export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { STATUS_VAGA } from "@/lib/rh-recrutamento-const";

// GET — vaga + candidaturas (kanban) + usuários (entrevistadores).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const v = await prisma.rhVaga.findUnique({
    where: { id: params.id },
    include: {
      cargo: { select: { id: true, nome: true, salarioMin: true, salarioMax: true } }, requisicao: { select: { id: true, numero: true, motivo: true } },
      empresa: { select: { razaoSocial: true, nomeFantasia: true } },
      candidaturas: {
        orderBy: [{ ordem: "asc" }, { createdAt: "asc" }],
        select: {
          id: true, etapa: true, situacao: true, motivoReprovacao: true, ordem: true, origem: true, createdAt: true, updatedAt: true, admissaoId: true,
          candidato: { select: { id: true, nome: true, cidade: true, telefone: true, curriculoDocumentoId: true, colaboradorId: true, anonimizadoEm: true } },
          eventos: { orderBy: { data: "desc" }, take: 1, select: { tipo: true, data: true, agendadoPara: true, recomendacao: true } },
        },
      },
    },
  });
  if (!v) return NextResponse.json({ error: "Vaga não encontrada." }, { status: 404 });
  const usuarios = await prismaSemEscopo.usuario.findMany({ where: { ativo: true, convidado: false }, orderBy: { nome: "asc" }, select: { id: true, nome: true } });
  return NextResponse.json({ data: { ...v, usuarios, responsavelNome: usuarios.find((u) => u.id === v.responsavelId)?.nome ?? null } });
}

// PATCH { titulo?, descricaoPublica?, cidade?, quantidade?, publicada?, mostrarSalario?, salarioProposto?, etapas?, status?, responsavelId? }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const v = await prisma.rhVaga.findUnique({ where: { id: params.id }, select: { id: true, status: true, etapas: true, candidaturas: { where: { situacao: "EM_ANDAMENTO" }, select: { etapa: true } } } });
  if (!v) return NextResponse.json({ error: "Vaga não encontrada." }, { status: 404 });
  const data: Record<string, unknown> = { atualizadoPor: auth.session.nome };
  if (b.titulo !== undefined) { const t = String(b.titulo).trim(); if (!t) return NextResponse.json({ error: "Título obrigatório." }, { status: 400 }); data.titulo = t; }
  if (b.descricaoPublica !== undefined) data.descricaoPublica = String(b.descricaoPublica).trim() || null;
  if (b.cidade !== undefined) data.cidade = String(b.cidade).trim() || null;
  if (b.quantidade !== undefined) data.quantidade = Math.max(1, Number(b.quantidade) || 1);
  if (b.mostrarSalario !== undefined) data.mostrarSalario = !!b.mostrarSalario;
  if (b.salarioProposto !== undefined) data.salarioProposto = b.salarioProposto ? Number(b.salarioProposto) : null;
  if (b.responsavelId !== undefined) data.responsavelId = b.responsavelId || null;
  if (b.etapas !== undefined) {
    const etapas = Array.from(new Set((Array.isArray(b.etapas) ? b.etapas : []).map((e: unknown) => String(e).trim()).filter(Boolean))) as string[];
    if (etapas.length === 0) return NextResponse.json({ error: "A vaga precisa de ao menos uma etapa." }, { status: 400 });
    const orfas = Array.from(new Set(v.candidaturas.map((c) => c.etapa).filter((e) => !etapas.includes(e))));
    if (orfas.length) return NextResponse.json({ error: `Há candidatos em "${orfas.join('", "')}" — mova-os antes de remover a etapa.` }, { status: 409 });
    data.etapas = etapas;
  }
  if (b.status !== undefined) {
    if (!STATUS_VAGA[b.status]) return NextResponse.json({ error: "Situação inválida." }, { status: 400 });
    data.status = b.status;
    if (b.status === "ABERTA") data.fechadaEm = null;
    else { data.publicada = false; if (b.status !== "PAUSADA") data.fechadaEm = new Date(); }
  }
  if (b.publicada !== undefined) {
    const st = (data.status as string | undefined) ?? v.status;
    if (b.publicada && st !== "ABERTA") return NextResponse.json({ error: "Só vaga aberta pode ser publicada." }, { status: 409 });
    data.publicada = !!b.publicada;
  }
  await prisma.rhVaga.update({ where: { id: v.id }, data });
  return NextResponse.json({ ok: true });
}
