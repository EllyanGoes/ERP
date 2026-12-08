export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getUserModulos, hasModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { notificarUsuario, marcarNotificacoesLidasPorLink } from "@/lib/notificacoes";
import { reverterEvento } from "@/lib/colaborador-eventos";
import {
  PROCESSO_DESLIGAMENTO, desativarUsuarioDoColaborador, efetivarDesligamento, iniciarDesligamento, sincronizarTarefasAutomaticas,
} from "@/lib/rh-desligamento";

// POST /api/rh/desligamentos/[id]/acoes { acao, observacao? }
//   aprovar | reprovar   → só o aprovador do pedido (SOLICITADO)
//   efetivar             → lança o DEMISSAO já (antes da data, ex.: aviso indenizado)
//   desativarUsuario     → desativa o usuário do ERP e encerra as sessões
//   concluir             → exige efetivado + tarefas obrigatórias feitas/dispensadas
//   cancelar             → desfaz a efetivação (reativa o colaborador) e encerra o processo
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const { acao, observacao } = await req.json().catch(() => ({}));
  const obs = typeof observacao === "string" && observacao.trim() ? observacao.trim() : null;
  const d = await prismaSemEscopo.rhDesligamento.findUnique({ where: { id: params.id }, include: { colaborador: { select: { id: true, nome: true } } } });
  if (!d) return NextResponse.json({ error: "Desligamento não encontrado" }, { status: 404 });
  const link = `/rh/desligamentos/${d.id}`;

  if (acao === "aprovar" || acao === "reprovar") {
    if (d.aprovadorId !== auth.session.sub) return NextResponse.json({ error: "Você não é o aprovador deste desligamento." }, { status: 403 });
    if (d.status !== "SOLICITADO") return NextResponse.json({ error: "Este desligamento já foi decidido." }, { status: 409 });
    if (acao === "reprovar" && !obs) return NextResponse.json({ error: "Informe o motivo da reprovação." }, { status: 400 });
    await prismaSemEscopo.rhDesligamento.update({
      where: { id: d.id },
      data: { status: acao === "aprovar" ? "EM_ANDAMENTO" : "REPROVADO", aprovadoEm: new Date(), aprovacaoObservacao: obs, atualizadoPor: auth.session.nome },
    });
    if (acao === "aprovar") await iniciarDesligamento(d.id, auth.session.nome);
    await marcarNotificacoesLidasPorLink(auth.session.sub, link, "DESLIGAMENTO_SOLICITADO");
    if (d.solicitadoPorId) {
      await notificarUsuario({
        usuarioId: d.solicitadoPorId, tipo: acao === "aprovar" ? "DESLIGAMENTO_APROVADO" : "DESLIGAMENTO_REPROVADO",
        titulo: acao === "aprovar" ? "Desligamento aprovado" : "Desligamento reprovado",
        mensagem: `${d.numero} — ${d.colaborador.nome}${obs ? `: ${obs}` : ""}.`, link,
      });
    }
    return NextResponse.json({ ok: true });
  }

  // Demais ações: módulo rh na empresa do desligamento.
  const modulos = await getUserModulos(auth.session.sub);
  if (!hasModulo(modulos, "rh") || d.empresaId !== (auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID)) {
    return NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 });
  }

  if (acao === "efetivar") {
    if (d.status !== "EM_ANDAMENTO") return NextResponse.json({ error: "Só desligamento em andamento pode ser efetivado." }, { status: 409 });
    await efetivarDesligamento(d.id, auth.session.nome);
    await sincronizarTarefasAutomaticas(d.id);
    return NextResponse.json({ ok: true });
  }

  if (acao === "desativarUsuario") {
    const r = await desativarUsuarioDoColaborador(d.colaboradorId);
    await sincronizarTarefasAutomaticas(d.id);
    return NextResponse.json({ ok: true, data: r });
  }

  if (acao === "concluir") {
    if (d.status !== "EM_ANDAMENTO") return NextResponse.json({ error: "Só desligamento em andamento pode ser concluído." }, { status: 409 });
    if (!d.efetivadoEm) return NextResponse.json({ error: "Efetive o desligamento antes (lança a demissão no histórico)." }, { status: 409 });
    await sincronizarTarefasAutomaticas(d.id);
    const faltam = await prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id, obrigatorio: true, concluidaEm: null }, select: { titulo: true } });
    if (faltam.length) return NextResponse.json({ error: `Faltam tarefas obrigatórias: ${faltam.map((t) => t.titulo).join("; ")}.` }, { status: 409 });
    await prismaSemEscopo.rhDesligamento.update({ where: { id: d.id }, data: { status: "CONCLUIDO", concluidoEm: new Date(), atualizadoPor: auth.session.nome } });
    return NextResponse.json({ ok: true });
  }

  if (acao === "cancelar") {
    if (!["SOLICITADO", "EM_ANDAMENTO"].includes(d.status)) return NextResponse.json({ error: "Este desligamento não pode mais ser cancelado." }, { status: 409 });
    if (!obs) return NextResponse.json({ error: "Informe o motivo do cancelamento." }, { status: 400 });
    await prismaSemEscopo.$transaction(async (tx) => {
      if (d.efetivadoEm && d.colaboradorEventoId) {
        const ev = await tx.colaboradorEvento.findUnique({ where: { id: d.colaboradorEventoId } });
        if (ev) {
          await reverterEvento(tx, ev);
          await tx.colaboradorEvento.delete({ where: { id: ev.id } });
          // Função SST encerrada pela efetivação volta a valer.
          await tx.sstColaboradorFuncao.updateMany({ where: { colaboradorId: d.colaboradorId, fim: ev.data }, data: { fim: null } });
        }
      }
      await tx.rhTarefa.deleteMany({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: d.id } });
      await tx.rhDesligamento.update({
        where: { id: d.id },
        data: { status: "CANCELADO", efetivadoEm: null, colaboradorEventoId: null, observacoes: [d.observacoes, `Cancelado: ${obs}`].filter(Boolean).join("\n"), atualizadoPor: auth.session.nome },
      });
    });
    if (d.status === "SOLICITADO" && d.aprovadorId) await marcarNotificacoesLidasPorLink(d.aprovadorId, link, "DESLIGAMENTO_SOLICITADO");
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
}
