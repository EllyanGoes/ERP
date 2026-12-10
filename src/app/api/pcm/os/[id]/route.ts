export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireModulo, temPermissao } from "@/lib/permissions";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { acoesPermitidas, pendenciasEncerramento, recomputarStatusAtivo, PRIORIDADES } from "@/lib/manutencao/ordem";
import { salvarNaLixeira } from "@/lib/lixeira";
import { registrarAtividade } from "@/lib/projetos";
import { avisarExecutantesOS, pessoasDaOS } from "@/lib/manutencao/aviso-executante";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/pcm/os/[id] — OS completa (atividades = serviços/checklist com seus
// itens, materiais (com servicoId), apontamentos, terceiros, requisições vinculadas
// (itens com itemId p/ o selo de reserva), linha do tempo) + ações possíveis.
export async function GET(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const o = await prisma.manutOrdem.findUnique({
    where: { id },
    include: {
      ativo: { select: { id: true, codApl: true, tag: true, nome: true, status: true, localizacao: true } },
      tipo: true,
      plano: { select: { id: true, codigo: true, nome: true } },
      equipe: { select: { id: true, nome: true } },
      responsavel: { select: { id: true, nome: true } },
      centroCusto: { select: { id: true, codigo: true, nome: true } },
      // Ativos além do principal e executantes além do responsável.
      ativosExtras: { orderBy: { createdAt: "asc" }, select: { ativo: { select: { id: true, codApl: true, tag: true, nome: true, status: true, localizacao: true } } } },
      executantes: { orderBy: { createdAt: "asc" }, select: { colaborador: { select: { id: true, nome: true } } } },
      relatos: { orderBy: { updatedAt: "asc" }, select: { id: true, colaboradorId: true, nome: true, texto: true, createdAt: true, updatedAt: true } },
      anexos: { orderBy: { createdAt: "asc" }, select: { id: true, nome: true, url: true, tipo: true, tamanho: true, criadoPor: true, createdAt: true } },
      servicos: {
        orderBy: { seq: "asc" },
        include: {
          servico: { select: { descricao: true } }, sintoma: { select: { descricao: true } }, causa: { select: { descricao: true } },
          // Itens (material previsto) da atividade — também aparecem em `materiais` com servicoId.
          materiais: {
            orderBy: { descricao: "asc" },
            select: { id: true, itemId: true, descricao: true, quantidade: true, unidade: true, origem: true, item: { select: { codigo: true } } },
          },
        },
      },
      materiais: { orderBy: { descricao: "asc" }, include: { item: { select: { codigo: true, descricao: true } } } },
      apontamentos: { orderBy: { inicio: "asc" } },
      terceiros: { include: { fornecedor: { select: { id: true, razaoSocial: true, nomeFantasia: true } } } },
      eventos: { orderBy: { createdAt: "asc" } },
      solicitacoes: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true, numero: true, solicitanteNome: true, createdAt: true, descricao: true, status: true, origem: true,
          ativoParado: true, paradoDesde: true, prioridade: true, localTexto: true, triadoPor: true, triadoEm: true,
          ativo: { select: { tag: true, nome: true } },
        },
      },
      // OS aberta a partir de uma tarefa do Projetos — link de volta no resumo.
      tarefa: { select: { id: true, titulo: true, projetoId: true, projeto: { select: { nome: true } } } },
      requisicoes: {
        select: { id: true, numero: true, tipo: true, status: true, data: true, itens: { select: { itemId: true, quantidade: true, item: { select: { codigo: true, descricao: true } } } } },
        orderBy: { data: "asc" },
      },
    },
  });
  if (!o) return NextResponse.json({ error: "OS não encontrada." }, { status: 404 });
  const podeValidar = await temPermissao(auth.session.sub, "pcm.validacao.editar");
  const pendencias = ["ABERTA", "PLANEJADA", "EM_EXECUCAO", "PAUSADA", "AGUARDANDO_MATERIAL", "AGUARDANDO_TERCEIRO", "ENCERRADA"].includes(o.status)
    ? await pendenciasEncerramento(o.id)
    : [];
  return NextResponse.json({ data: { ...o, acoes: acoesPermitidas(o.status), podeValidar, pendencias } });
}

const EDITAVEIS_DATA = ["programadaPara", "prazo", "paradaInicio", "paradaFim"] as const;

// PATCH — edição dos campos de planejamento/execução. OS concluída/cancelada não edita
// (reabra primeiro).
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const atual = await prisma.manutOrdem.findUnique({ where: { id }, select: { id: true, status: true, ativoId: true, empresaId: true } });
  if (!atual) return NextResponse.json({ error: "OS não encontrada." }, { status: 404 });
  if (["CONCLUIDA", "CANCELADA"].includes(atual.status)) return NextResponse.json({ error: "OS concluída/cancelada — reabra para editar." }, { status: 422 });
  const b = await req.json().catch(() => ({}));
  const data: Prisma.ManutOrdemUncheckedUpdateInput = {};
  if (typeof b.descricao === "string" && b.descricao.trim()) data.descricao = b.descricao.trim();
  if (b.tipoId) data.tipoId = b.tipoId;
  if (b.prioridade && PRIORIDADES.includes(b.prioridade)) data.prioridade = b.prioridade;
  for (const k of ["equipeId", "responsavelId", "centroCustoId"] as const) if (k in b) data[k] = b[k] || null;
  for (const k of EDITAVEIS_DATA) if (k in b) data[k] = b[k] ? new Date(b[k]) : null;
  if ("horasEstimadas" in b) data.horasEstimadas = b.horasEstimadas === "" || b.horasEstimadas == null ? null : Number(b.horasEstimadas);
  if ("leituraMedidor" in b) data.leituraMedidor = b.leituraMedidor === "" || b.leituraMedidor == null ? null : Number(b.leituraMedidor);
  if ("exigeParada" in b) data.exigeParada = !!b.exigeParada;
  if ("observacaoTecnica" in b) data.observacaoTecnica = b.observacaoTecnica?.trim() || null;
  // Conjuntos (substituem o que havia): ativos além do principal e executantes além do responsável.
  const ativosExtras: string[] | null = Array.isArray(b.ativosExtrasIds) ? Array.from(new Set((b.ativosExtrasIds as unknown[]).map(String).filter(Boolean))) : null;
  const executantes: string[] | null = Array.isArray(b.executantesIds) ? Array.from(new Set((b.executantesIds as unknown[]).map(String).filter(Boolean))) : null;
  if (ativosExtras?.length) {
    const ok = await prismaSemEscopo.manutAtivo.count({ where: { id: { in: ativosExtras }, empresaId: atual.empresaId } });
    if (ok !== ativosExtras.length) return NextResponse.json({ error: "Há ativo de outra empresa ou inexistente." }, { status: 400 });
  }
  if (executantes?.length) {
    const ok = await prismaSemEscopo.colaborador.count({ where: { id: { in: executantes } } });
    if (ok !== executantes.length) return NextResponse.json({ error: "Executante não encontrado." }, { status: 400 });
  }
  if (b.ativoId && b.ativoId !== atual.ativoId) {
    const a = await prisma.manutAtivo.findUnique({ where: { id: b.ativoId }, select: { id: true, centroCustoId: true } });
    if (!a) return NextResponse.json({ error: "Ativo não encontrado." }, { status: 404 });
    data.ativoId = a.id;
    if (!("centroCustoId" in b)) data.centroCustoId = a.centroCustoId;
  }
  const p0 = "paradaInicio" in b ? data.paradaInicio : undefined;
  const p1 = "paradaFim" in b ? data.paradaFim : undefined;
  if (p0 instanceof Date && p1 instanceof Date && p1 < p0) return NextResponse.json({ error: "O fim da parada é anterior ao início." }, { status: 400 });
  const mexeuPessoas = "responsavelId" in b || !!executantes;
  const antes = mexeuPessoas ? await pessoasDaOS(id) : null;
  const o = await prisma.manutOrdem.update({ where: { id }, data });
  if (ativosExtras) {
    const lista = ativosExtras.filter((a) => a !== o.ativoId); // o principal não se repete
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.manutOrdemAtivo.deleteMany({ where: { ordemId: id, ativoId: { notIn: lista } } }),
      prismaSemEscopo.manutOrdemAtivo.createMany({ data: lista.map((ativoId) => ({ ordemId: id, ativoId })), skipDuplicates: true }),
    ]);
  } else if (data.ativoId) {
    // trocou o principal: se ele estava entre os adicionais, sai de lá
    await prismaSemEscopo.manutOrdemAtivo.deleteMany({ where: { ordemId: id, ativoId: o.ativoId ?? "" } });
  }
  if (executantes) {
    const lista = executantes.filter((c) => c !== o.responsavelId);
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.manutOrdemExecutante.deleteMany({ where: { ordemId: id, colaboradorId: { notIn: lista } } }),
      prismaSemEscopo.manutOrdemExecutante.createMany({ data: lista.map((colaboradorId) => ({ ordemId: id, colaboradorId })), skipDuplicates: true }),
    ]);
  } else if ("responsavelId" in b && o.responsavelId) {
    // virou responsável: não fica duplicado como executante
    await prismaSemEscopo.manutOrdemExecutante.deleteMany({ where: { ordemId: id, colaboradorId: o.responsavelId } });
  }
  if (antes) {
    const novos = Array.from(await pessoasDaOS(id)).filter((c) => !antes.has(c));
    await avisarExecutantesOS(id, novos);
  }
  if ("paradaInicio" in b || "paradaFim" in b || data.ativoId) {
    await recomputarStatusAtivo(o.ativoId, prismaSemEscopo);
    if (atual.ativoId && atual.ativoId !== o.ativoId) await recomputarStatusAtivo(atual.ativoId, prismaSemEscopo);
  }
  return NextResponse.json({ data: o });
}

// DELETE { motivo } — exclui a OS (lançada em duplicidade, aberta por engano…).
// Só o PCM (pcm.validacao.editar) e com motivo. Snapshot completo vai para a
// lixeira (o motivo fica na descrição). A SS volta para a fila (ABERTA); a tarefa
// do Projetos registra a exclusão. Com requisição de material ativa é recusada —
// o material saiu do estoque por essa OS: cancele a requisição ou cancele a OS.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  if (!(await temPermissao(auth.session.sub, "pcm.validacao.editar"))) {
    return NextResponse.json({ error: "Só o PCM pode excluir uma OS." }, { status: 403 });
  }
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const motivo = String(b.motivo ?? "").trim();
  if (motivo.length < 5) return NextResponse.json({ error: "Informe o motivo da exclusão." }, { status: 400 });
  const o = await prisma.manutOrdem.findUnique({
    where: { id },
    include: {
      servicos: true, materiais: true, apontamentos: true, terceiros: true, eventos: true,
      solicitacoes: { select: { id: true, numero: true } },
      requisicoes: { select: { id: true, numero: true, status: true } },
      tarefa: { select: { id: true, projetoId: true } },
      ativo: { select: { tag: true, nome: true } },
    },
  });
  if (!o) return NextResponse.json({ error: "OS não encontrada." }, { status: 404 });
  const reqAtivas = o.requisicoes.filter((r) => r.status !== "CANCELADA");
  if (reqAtivas.length) {
    return NextResponse.json({
      error: `${o.numero} tem requisição de material (${reqAtivas.map((r) => r.numero).join(", ")}). Cancele a requisição antes, ou cancele a OS em vez de excluir.`,
    }, { status: 409 });
  }
  await prismaSemEscopo.$transaction(async (tx) => {
    await salvarNaLixeira(tx, {
      empresaId: o.empresaId, tipo: "ORDEM_MANUTENCAO", origemId: o.id, numero: o.numero,
      descricao: `${o.ativo ? `${o.ativo.tag} ${o.ativo.nome} · ` : ""}${o.descricao.slice(0, 200)} — motivo: ${motivo}`,
      snapshot: { ...o, motivoExclusao: motivo }, apagadoPor: auth.session.nome,
    });
    if (o.solicitacoes.length) {
      await tx.manutSolicitacao.updateMany({ where: { ordemId: o.id }, data: { status: "ABERTA", ordemId: null } });
    }
    await tx.manutOrdem.delete({ where: { id: o.id } });
  });
  await recomputarStatusAtivo(o.ativoId);
  if (o.tarefa) {
    await registrarAtividade({ projetoId: o.tarefa.projetoId, tarefaId: o.tarefa.id, autorId: auth.session.sub, tipo: "OS_EXCLUIDA", detalhe: { numero: o.numero, motivo } })
      .catch((e) => console.error("[DELETE /api/pcm/os] atividade da tarefa falhou:", e));
  }
  return NextResponse.json({ ok: true });
}
