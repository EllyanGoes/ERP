export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { MOTIVOS_REPROVACAO, RECOMENDACOES } from "@/lib/rh-recrutamento-const";
import { avisarEntrevistador, retencaoNova, situacaoExColaborador } from "@/lib/rh-recrutamento";

async function carregar(id: string, empresaId: string) {
  const c = await prismaSemEscopo.rhCandidatura.findUnique({
    where: { id },
    include: {
      vaga: { select: { id: true, numero: true, titulo: true, etapas: true, empresaId: true, cargoId: true, setorId: true, tipoContrato: true, salarioProposto: true, status: true, empresa: { select: { razaoSocial: true, nomeFantasia: true } } } },
      candidato: true,
      eventos: { orderBy: { data: "desc" } },
      admissao: { select: { id: true, numero: true, status: true } },
    },
  });
  return c && c.vaga.empresaId === empresaId ? c : null;
}

// GET — candidatura completa (cartão do kanban).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const c = await carregar(params.id, auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
  if (!c) return NextResponse.json({ error: "Candidatura não encontrada." }, { status: 404 });
  const [ex, outras, usuarios, indicadoPor] = await Promise.all([
    situacaoExColaborador(c.candidato),
    prismaSemEscopo.rhCandidatura.findMany({ where: { candidatoId: c.candidatoId, id: { not: c.id } }, orderBy: { createdAt: "desc" }, select: { id: true, etapa: true, situacao: true, motivoReprovacao: true, createdAt: true, vaga: { select: { id: true, numero: true, titulo: true } } } }),
    prismaSemEscopo.usuario.findMany({ where: { ativo: true, convidado: false }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    c.candidato.indicadoPorId ? prismaSemEscopo.colaborador.findUnique({ where: { id: c.candidato.indicadoPorId }, select: { nome: true } }) : null,
  ]);
  return NextResponse.json({ data: { ...c, exColaborador: ex, outras, usuarios, indicadoPorNome: indicadoPor?.nome ?? null } });
}

// POST { acao }
//   mover { etapa, ordem? } | evento { tipo: ENTREVISTA|PARECER|CONTATO|NOTA|PROPOSTA, texto?, agendadoPara?, entrevistadorId?, recomendacao?, proposta? }
//   reprovar { motivo, texto? } | desistiu { texto? } | reabrir
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const c = await carregar(params.id, auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID);
  if (!c) return NextResponse.json({ error: "Candidatura não encontrada." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const acao = String(b.acao ?? "");
  const autor = auth.session.nome;
  const texto = String(b.texto ?? "").trim() || null;
  const tocar = () => prismaSemEscopo.rhCandidato.update({ where: { id: c.candidatoId }, data: { retencaoAte: retencaoNova() } });
  const aberta = c.situacao === "EM_ANDAMENTO";

  if (acao === "mover") {
    const etapa = String(b.etapa ?? "");
    if (!c.vaga.etapas.includes(etapa)) return NextResponse.json({ error: "Etapa inválida." }, { status: 400 });
    if (!aberta) return NextResponse.json({ error: "Candidatura fora do funil — reabra antes." }, { status: 409 });
    const ordem = Number.isFinite(Number(b.ordem)) ? Number(b.ordem) : ((await prismaSemEscopo.rhCandidatura.aggregate({ where: { vagaId: c.vagaId, etapa }, _max: { ordem: true } }))._max.ordem ?? 0) + 1;
    await prismaSemEscopo.rhCandidatura.update({
      where: { id: c.id },
      data: { etapa, ordem, ...(etapa !== c.etapa ? { eventos: { create: { tipo: "MUDOU_ETAPA", texto: `${c.etapa} → ${etapa}`, autor } } } : {}) },
    });
    return NextResponse.json({ ok: true });
  }

  if (acao === "evento") {
    const tipo = String(b.tipo ?? "");
    if (!["ENTREVISTA", "PARECER", "CONTATO", "NOTA", "PROPOSTA"].includes(tipo)) return NextResponse.json({ error: "Tipo inválido." }, { status: 400 });
    const data: Record<string, unknown> = { candidaturaId: c.id, tipo, texto, autor };
    if (tipo === "ENTREVISTA") {
      if (!b.agendadoPara) return NextResponse.json({ error: "Informe data e hora." }, { status: 400 });
      data.agendadoPara = new Date(b.agendadoPara);
      data.entrevistadorId = b.entrevistadorId || null;
    }
    if (tipo === "PARECER") {
      if (!RECOMENDACOES[b.recomendacao]) return NextResponse.json({ error: "Escolha a recomendação." }, { status: 400 });
      data.recomendacao = b.recomendacao;
      data.entrevistadorId = auth.session.sub;
    }
    if (tipo === "PROPOSTA") {
      const p = b.proposta ?? {};
      if (!p.salario && !p.inicio) return NextResponse.json({ error: "Informe o salário e/ou a data de início." }, { status: 400 });
      data.proposta = { salario: p.salario ? Number(p.salario) : null, inicio: p.inicio || null, beneficios: String(p.beneficios ?? "").trim() || null };
    }
    if ((tipo === "NOTA" || tipo === "CONTATO") && !texto) return NextResponse.json({ error: "Escreva o texto." }, { status: 400 });
    await prismaSemEscopo.rhCandidaturaEvento.create({ data: data as never });
    await tocar();
    if (tipo === "ENTREVISTA" && b.entrevistadorId && b.entrevistadorId !== auth.session.sub) {
      await avisarEntrevistador(String(b.entrevistadorId), c.candidato.nome, c.vaga.titulo, new Date(b.agendadoPara), `/rh/vagas/${c.vagaId}?c=${c.id}`).catch(() => {});
    }
    return NextResponse.json({ ok: true });
  }

  if (acao === "reprovar" || acao === "desistiu") {
    if (!aberta) return NextResponse.json({ error: "Candidatura já fora do funil." }, { status: 409 });
    if (acao === "reprovar" && !MOTIVOS_REPROVACAO[b.motivo]) return NextResponse.json({ error: "Escolha o motivo." }, { status: 400 });
    await prismaSemEscopo.rhCandidatura.update({
      where: { id: c.id },
      data: {
        situacao: acao === "reprovar" ? "REPROVADO" : "DESISTIU", motivoReprovacao: acao === "reprovar" ? b.motivo : null,
        eventos: { create: { tipo: acao === "reprovar" ? "REPROVADO" : "DESISTIU", texto: acao === "reprovar" ? [MOTIVOS_REPROVACAO[b.motivo], texto].filter(Boolean).join(" — ") : texto, autor } },
      },
    });
    await tocar();
    return NextResponse.json({ ok: true });
  }

  if (acao === "reabrir") {
    if (aberta || c.situacao === "CONTRATADO") return NextResponse.json({ error: "Só candidatura reprovada/desistente volta ao funil." }, { status: 409 });
    if (c.vaga.status !== "ABERTA" && c.vaga.status !== "PAUSADA") return NextResponse.json({ error: "A vaga está encerrada." }, { status: 409 });
    await prismaSemEscopo.rhCandidatura.update({ where: { id: c.id }, data: { situacao: "EM_ANDAMENTO", motivoReprovacao: null, eventos: { create: { tipo: "REABERTA", texto, autor } } } });
    await tocar();
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
}
