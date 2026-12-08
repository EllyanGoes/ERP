export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { PERIODOS, STATUS_ABERTOS, precosParaClinica } from "@/lib/sst-agendamento";

// ASO admissional a partir da admissão: o RH agenda na clínica (cai na agenda do
// SST como qualquer outro); o SST registra o ASO do retorno, que libera a conclusão.

// GET — clínicas ativas, tipos de exame e os exames que a função SST do cargo exige.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await prisma.rhAdmissao.findUnique({ where: { id: params.id }, select: { sstFuncaoId: true } });
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  const [clinicas, tipos, funcao] = await Promise.all([
    prisma.sstClinica.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    prisma.sstExameTipo.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, clinico: true } }),
    a.sstFuncaoId ? prismaSemEscopo.sstFuncao.findUnique({ where: { id: a.sstFuncaoId }, select: { requisitosExame: { select: { exameTipoId: true } } } }) : null,
  ]);
  const sugeridos = Array.from(new Set([...tipos.filter((t) => t.clinico).map((t) => t.id), ...(funcao?.requisitosExame.map((r) => r.exameTipoId) ?? [])]));
  return NextResponse.json({ data: { clinicas, tipos, sugeridos } });
}

// POST { clinicaId, data: YYYY-MM-DD, periodo, exames: [exameTipoId], observacoes? }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await prisma.rhAdmissao.findUnique({ where: { id: params.id }, select: { id: true, empresaId: true, colaboradorId: true, status: true, numero: true } });
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  if (a.status !== "EM_ANDAMENTO") return NextResponse.json({ error: "Admissão já encerrada." }, { status: 409 });
  const b = await req.json().catch(() => ({}));
  if (!b.clinicaId) return NextResponse.json({ error: "Escolha a clínica." }, { status: 400 });
  if (!b.data || !/^\d{4}-\d{2}-\d{2}$/.test(b.data)) return NextResponse.json({ error: "Informe a data." }, { status: 400 });
  if (!PERIODOS.includes(b.periodo)) return NextResponse.json({ error: "Escolha manhã ou tarde." }, { status: 400 });
  const exames: string[] = Array.isArray(b.exames) ? Array.from(new Set(b.exames.map(String))) : [];
  if (exames.length === 0) return NextResponse.json({ error: "Escolha ao menos um exame." }, { status: 400 });
  const aberto = await prisma.sstAgendamento.findFirst({ where: { colaboradorId: a.colaboradorId, status: { in: STATUS_ABERTOS } }, select: { data: true } });
  if (aberto) return NextResponse.json({ error: `Já há ida à clínica agendada em ${aberto.data.toISOString().slice(0, 10).split("-").reverse().join("/")} — remarque no SST.` }, { status: 409 });
  await prisma.$transaction(async (tx) => {
    const ult = await tx.sstAgendamentoLote.findFirst({ orderBy: { numero: "desc" }, select: { numero: true } });
    const lote = await tx.sstAgendamentoLote.create({ data: { empresaId: a.empresaId, numero: (ult?.numero ?? 0) + 1, clinicaId: b.clinicaId, observacoes: `Admissão ${a.numero}` } });
    const precos = await precosParaClinica(tx, b.clinicaId, exames);
    await tx.sstAgendamento.create({
      data: {
        empresaId: a.empresaId, loteId: lote.id, clinicaId: b.clinicaId, colaboradorId: a.colaboradorId,
        data: new Date(`${b.data}T00:00:00Z`), periodo: b.periodo, tipoAso: "ADMISSIONAL", criadoPor: auth.session.nome,
        observacoes: [`Admissão ${a.numero}`, String(b.observacoes ?? "").trim()].filter(Boolean).join(" — "),
        exames: { create: exames.map((exameTipoId) => ({ exameTipoId, preco: precos.get(exameTipoId) ?? null })) },
      },
    });
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
