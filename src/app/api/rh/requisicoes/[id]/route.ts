export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { notificarUsuario } from "@/lib/notificacoes";
import { ETAPAS_PADRAO } from "@/lib/rh-recrutamento-const";
import { slugVaga } from "@/lib/rh-recrutamento";

// POST { acao }
//   aprovar | reprovar { observacao } → só o aprovador (EM_APROVACAO)
//   cancelar { observacao }           → RH, enquanto não houver vaga aberta
//   abrirVaga                         → RH, requisição APROVADA → cria a vaga (não publicada)
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const b = await req.json().catch(() => ({}));
  const acao = String(b.acao ?? "");
  const obs = String(b.observacao ?? "").trim();

  if (acao === "aprovar" || acao === "reprovar") {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const r = await prismaSemEscopo.rhRequisicaoVaga.findUnique({ where: { id: params.id }, select: { id: true, numero: true, status: true, aprovadorId: true, solicitanteId: true } });
    if (!r) return NextResponse.json({ error: "Requisição não encontrada." }, { status: 404 });
    if (r.status !== "EM_APROVACAO") return NextResponse.json({ error: "Esta requisição já foi decidida." }, { status: 409 });
    if (r.aprovadorId !== auth.session.sub) return NextResponse.json({ error: "Só o aprovador decide esta requisição." }, { status: 403 });
    if (acao === "reprovar" && !obs) return NextResponse.json({ error: "Informe o motivo da reprovação." }, { status: 400 });
    await prismaSemEscopo.rhRequisicaoVaga.update({ where: { id: r.id }, data: { status: acao === "aprovar" ? "APROVADA" : "REPROVADA", aprovadoEm: new Date(), aprovacaoObservacao: obs || null, atualizadoPor: auth.session.nome } });
    await notificarUsuario({
      usuarioId: r.solicitanteId, tipo: acao === "aprovar" ? "REQUISICAO_VAGA_APROVADA" : "REQUISICAO_VAGA_REPROVADA",
      titulo: acao === "aprovar" ? "Requisição de vaga aprovada" : "Requisição de vaga reprovada",
      mensagem: `${r.numero}${obs ? ` — ${obs}` : ""}`, link: "/rh/requisicoes",
    }).catch(() => {});
    return NextResponse.json({ ok: true });
  }

  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const r = await prisma.rhRequisicaoVaga.findUnique({
    where: { id: params.id },
    include: { cargo: { select: { id: true, nome: true, descricao: true, requisitos: true } }, vagas: { select: { id: true, status: true } } },
  });
  if (!r) return NextResponse.json({ error: "Requisição não encontrada." }, { status: 404 });

  if (acao === "cancelar") {
    if (r.vagas.some((v) => v.status === "ABERTA" || v.status === "PAUSADA")) return NextResponse.json({ error: "Há vaga aberta desta requisição — cancele a vaga." }, { status: 409 });
    if (r.status === "REPROVADA" || r.status === "CANCELADA") return NextResponse.json({ error: "Requisição já encerrada." }, { status: 409 });
    await prisma.rhRequisicaoVaga.update({ where: { id: r.id }, data: { status: "CANCELADA", aprovacaoObservacao: obs || r.aprovacaoObservacao, atualizadoPor: auth.session.nome } });
    return NextResponse.json({ ok: true });
  }

  if (acao === "abrirVaga") {
    if (r.status !== "APROVADA") return NextResponse.json({ error: "A requisição precisa estar aprovada." }, { status: 409 });
    if (r.vagas.length) return NextResponse.json({ error: "Esta requisição já tem vaga." }, { status: 409 });
    const descricao = [r.cargo.descricao && `Atividades\n${r.cargo.descricao}`, r.cargo.requisitos && `Requisitos\n${r.cargo.requisitos}`].filter(Boolean).join("\n\n") || null;
    const numero = generateSimpleDocNumber("VAG", await proximaSequenciaDaEmpresa(r.empresaId, "VAG"));
    const v = await prisma.rhVaga.create({
      data: {
        empresaId: r.empresaId, numero, requisicaoId: r.id, cargoId: r.cargoId, setorId: r.setorId, quantidade: r.quantidade, titulo: r.cargo.nome,
        descricaoPublica: descricao, tipoContrato: r.tipoContrato, salarioProposto: r.salarioProposto, slug: slugVaga(r.cargo.nome),
        responsavelId: auth.session.sub, etapas: ETAPAS_PADRAO, criadoPor: auth.session.nome,
      },
      select: { id: true },
    });
    return NextResponse.json({ data: v }, { status: 201 });
  }
  return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
}
