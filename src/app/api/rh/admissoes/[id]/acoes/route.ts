export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { sincronizarContasColaborador } from "@/lib/conta-contabil";
import { concluirAdmissao, situacaoAdmissao, sincronizarTarefasAdmissao, PROCESSO_ADMISSAO } from "@/lib/rh-admissao";

// POST /api/rh/admissoes/[id]/acoes
//   { acao: "concluir", dataInicio }            → exige documentos obrigatórios + ASO apto (NR-07)
//   { acao: "excecaoAso", motivo }              → só ADMIN: libera concluir sem ASO (fica registrado)
//   { acao: "cancelar", motivo }                → encerra; o cadastro da pré-admissão fica inativo (histórico)
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const a = await prisma.rhAdmissao.findUnique({ where: { id: params.id } });
  if (!a) return NextResponse.json({ error: "Admissão não encontrada" }, { status: 404 });
  if (a.status !== "EM_ANDAMENTO") return NextResponse.json({ error: "Admissão já encerrada." }, { status: 409 });
  const b = await req.json().catch(() => ({}));
  const motivo = String(b.motivo ?? "").trim();

  if (b.acao === "excecaoAso") {
    if (auth.session.perfil !== "ADMIN") return NextResponse.json({ error: "Só um administrador pode liberar a admissão sem ASO." }, { status: 403 });
    if (!motivo) return NextResponse.json({ error: "Informe o motivo." }, { status: 400 });
    await prisma.rhAdmissao.update({ where: { id: a.id }, data: { asoExcecaoMotivo: motivo, asoExcecaoPor: auth.session.nome, atualizadoPor: auth.session.nome } });
    return NextResponse.json({ ok: true });
  }

  if (b.acao === "concluir") {
    if (!b.dataInicio) return NextResponse.json({ error: "Informe a data de início." }, { status: 400 });
    const s = await situacaoAdmissao(a.id);
    if (!s?.podeConcluir) return NextResponse.json({ error: s?.bloqueios.join(" · ") || "Admissão com pendências." }, { status: 409 });
    try {
      await concluirAdmissao(a.id, new Date(b.dataInicio), auth.session.nome);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao concluir" }, { status: 409 });
    }
    await sincronizarContasColaborador(a.colaboradorId, [a.empresaId]).catch(() => {});
    await sincronizarTarefasAdmissao(a.id);
    return NextResponse.json({ ok: true });
  }

  if (b.acao === "cancelar") {
    if (!motivo) return NextResponse.json({ error: "Informe o motivo do cancelamento." }, { status: 400 });
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.rhTarefa.deleteMany({ where: { processoTipo: PROCESSO_ADMISSAO, processoId: a.id } }),
      prismaSemEscopo.rhAdmissao.update({ where: { id: a.id }, data: { status: "CANCELADA", canceladaMotivo: motivo, atualizadoPor: auth.session.nome } }),
    ]);
    // Veio do recrutamento: a candidatura deixa de ser "contratado" (sai do funil como desistência).
    const cands = await prismaSemEscopo.rhCandidatura.findMany({ where: { admissaoId: a.id }, select: { id: true } });
    for (const c of cands) {
      await prismaSemEscopo.rhCandidatura.update({
        where: { id: c.id },
        data: { situacao: "DESISTIU", admissaoId: null, eventos: { create: { tipo: "DESISTIU", texto: `Admissão ${a.numero} cancelada: ${motivo}`, autor: auth.session.nome } } },
      });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
}
