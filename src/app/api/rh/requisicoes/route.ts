export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { requireSession } from "@/lib/auth";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { TIPOS_CONTRATO } from "@/lib/rh-admissao-const";
import { MOTIVOS_VAGA } from "@/lib/rh-recrutamento-const";
import { aprovadorDoProcessoRh, avisarAprovadorRequisicao } from "@/lib/rh-recrutamento";

const SELECT = {
  id: true, numero: true, quantidade: true, motivo: true, salarioProposto: true, tipoContrato: true, justificativa: true, dataDesejada: true,
  status: true, aprovadoEm: true, aprovacaoObservacao: true, criadoPor: true, createdAt: true, setorId: true, substituiColaboradorId: true, aprovadorId: true,
  cargo: { select: { id: true, nome: true, salarioMin: true, salarioMax: true } },
  vagas: { select: { id: true, numero: true, status: true } },
} as const;

// GET ?aguardandoMinha=1 (aprovador, sem exigir o módulo) | ?status=
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  if (sp.get("aguardandoMinha")) {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const data = await prismaSemEscopo.rhRequisicaoVaga.findMany({ where: { status: "EM_APROVACAO", aprovadorId: auth.session.sub }, orderBy: { createdAt: "asc" }, select: SELECT });
    const setores = await prismaSemEscopo.setor.findMany({ where: { id: { in: data.map((r) => r.setorId).filter((x): x is string => !!x) } }, select: { id: true, nome: true } });
    return NextResponse.json({ data: data.map((r) => ({ ...r, setorNome: setores.find((s) => s.id === r.setorId)?.nome ?? null })), pendingCount: data.length });
  }
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const status = sp.get("status");
  const data = await prisma.rhRequisicaoVaga.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 500, select: SELECT });
  const ids = Array.from(new Set(data.flatMap((r) => [r.setorId, r.substituiColaboradorId]).filter((x): x is string => !!x)));
  const [setores, colabs, aprovadores] = await Promise.all([
    prismaSemEscopo.setor.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } }),
    prismaSemEscopo.colaborador.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } }),
    prismaSemEscopo.usuario.findMany({ where: { id: { in: data.map((r) => r.aprovadorId).filter((x): x is string => !!x) } }, select: { id: true, nome: true } }),
  ]);
  return NextResponse.json({
    data: data.map((r) => ({
      ...r, setorNome: setores.find((s) => s.id === r.setorId)?.nome ?? null,
      substituiNome: colabs.find((c) => c.id === r.substituiColaboradorId)?.nome ?? null,
      aprovadorNome: aprovadores.find((u) => u.id === r.aprovadorId)?.nome ?? null,
    })),
  });
}

// POST { cargoId, setorId?, quantidade, motivo, substituiColaboradorId?, desligamentoId?, salarioProposto?, tipoContrato, justificativa?, dataDesejada? }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const cargo = b.cargoId ? await prisma.rhCargo.findUnique({ where: { id: String(b.cargoId) } }) : null;
  if (!cargo) return NextResponse.json({ error: "Escolha o cargo." }, { status: 400 });
  if (!MOTIVOS_VAGA[b.motivo]) return NextResponse.json({ error: "Escolha o motivo." }, { status: 400 });
  if (!TIPOS_CONTRATO[b.tipoContrato]) return NextResponse.json({ error: "Escolha o tipo de contrato." }, { status: 400 });
  const quantidade = Math.max(1, Math.min(100, Number(b.quantidade) || 1));
  if (b.motivo === "SUBSTITUICAO" && !b.substituiColaboradorId) return NextResponse.json({ error: "Na substituição, escolha quem está saindo." }, { status: 400 });
  const salario = b.salarioProposto ? Number(b.salarioProposto) : null;
  const fora = salario != null && ((cargo.salarioMin != null && salario < Number(cargo.salarioMin)) || (cargo.salarioMax != null && salario > Number(cargo.salarioMax)));
  const justificativa = String(b.justificativa ?? "").trim() || null;
  if (fora && !justificativa) return NextResponse.json({ error: "Salário fora da faixa do cargo: escreva a justificativa." }, { status: 400 });

  const aprovadorId = await aprovadorDoProcessoRh("REQUISICAO_VAGA");
  const direto = !aprovadorId || aprovadorId === auth.session.sub;
  const numero = generateSimpleDocNumber("REQ", await proximaSequenciaDaEmpresa(empresaId, "REQ"));
  const r = await prisma.rhRequisicaoVaga.create({
    data: {
      empresaId, numero, cargoId: cargo.id, setorId: b.setorId || cargo.setorId || null, quantidade, motivo: b.motivo,
      substituiColaboradorId: b.motivo === "SUBSTITUICAO" ? b.substituiColaboradorId : null, desligamentoId: b.desligamentoId || null,
      salarioProposto: salario, tipoContrato: b.tipoContrato, justificativa, dataDesejada: b.dataDesejada ? new Date(b.dataDesejada) : null,
      solicitanteId: auth.session.sub, aprovadorId, status: direto ? "APROVADA" : "EM_APROVACAO", aprovadoEm: direto ? new Date() : null,
      aprovacaoObservacao: direto ? "Aprovada na criação (solicitante é o aprovador)" : null, criadoPor: auth.session.nome,
    },
    select: { id: true, numero: true, status: true, quantidade: true, motivo: true },
  });
  if (!direto && aprovadorId) await avisarAprovadorRequisicao(aprovadorId, r, cargo.nome, auth.session.nome ?? "—", fora).catch(() => {});
  return NextResponse.json({ data: r }, { status: 201 });
}
