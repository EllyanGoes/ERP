export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { requireSession } from "@/lib/auth";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import {
  TIPOS_DESLIGAMENTO, AVISO_PREVIO, PRAZO_RESCISAO_DIAS, PROCESSO_DESLIGAMENTO, somaDias, ehFuncionario,
  aprovadorDesligamento, avisarAprovadorDesligamento, iniciarDesligamento, efetivarDesligamentosVencidos,
} from "@/lib/rh-desligamento";

const LISTA_SELECT = {
  id: true, numero: true, tipo: true, iniciativa: true, status: true, dataComunicacao: true, dataDesligamento: true, prazoRescisao: true,
  rescisaoPagaEm: true, efetivadoEm: true, concluidoEm: true, aprovadorId: true, elegivelRecontratacao: true, createdAt: true,
  colaborador: { select: { id: true, nome: true, cargo: true, tipoColaborador: true, setor: { select: { nome: true } }, cargoCadastro: { select: { nome: true } } } },
  entrevista: { select: { id: true, recusou: true } },
} as const;

// GET /api/rh/desligamentos?status=&aguardandoMinha=1
// aguardandoMinha: só os que esperam a decisão do usuário (vale p/ aprovador sem o módulo rh).
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  if (sp.get("aguardandoMinha")) {
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const data = await prismaSemEscopo.rhDesligamento.findMany({
      where: { status: "SOLICITADO", aprovadorId: auth.session.sub }, orderBy: { createdAt: "asc" }, select: { ...LISTA_SELECT, motivoResumo: true, criadoPor: true },
    });
    return NextResponse.json({ data, pendingCount: data.length });
  }
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  await efetivarDesligamentosVencidos(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID).catch(() => {});
  const status = sp.get("status");
  const lista = await prisma.rhDesligamento.findMany({
    where: status ? { status } : {}, orderBy: [{ dataDesligamento: "desc" }, { numero: "desc" }], take: 500, select: LISTA_SELECT,
  });
  // Progresso do checklist (obrigatórias concluídas/total) e atrasadas.
  const ids = lista.map((d) => d.id);
  const tarefas = ids.length ? await prismaSemEscopo.rhTarefa.findMany({ where: { processoTipo: PROCESSO_DESLIGAMENTO, processoId: { in: ids } }, select: { processoId: true, concluidaEm: true, prazo: true, obrigatorio: true } }) : [];
  const agora = new Date();
  const data = lista.map((d) => {
    const ts = tarefas.filter((t) => t.processoId === d.id);
    return { ...d, checklist: { total: ts.length, feitas: ts.filter((t) => t.concluidaEm).length, atrasadas: ts.filter((t) => !t.concluidaEm && t.prazo < agora).length } };
  });
  return NextResponse.json({ data });
}

// POST { colaboradorId, tipo, iniciativa?, avisoPrevio?, avisoDias?, dataComunicacao, ultimoDiaTrabalhado?, dataDesligamento,
//        motivoResumo?, elegivelRecontratacao?, motivoNaoElegivel?, cartaDocumentoId?, observacoes? }
// Iniciativa da empresa pede aprovação (fluxo DESLIGAMENTO), exceto se quem pede é o aprovador.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const tipo = String(b.tipo ?? "");
  const def = TIPOS_DESLIGAMENTO[tipo];
  if (!def) return NextResponse.json({ error: "Escolha o tipo de desligamento." }, { status: 400 });
  if (!b.colaboradorId) return NextResponse.json({ error: "Escolha o colaborador." }, { status: 400 });
  if (!b.dataComunicacao || !b.dataDesligamento) return NextResponse.json({ error: "Informe a data da comunicação e a do desligamento." }, { status: 400 });
  const dataComunicacao = new Date(b.dataComunicacao), dataDesligamento = new Date(b.dataDesligamento);
  if (dataDesligamento < dataComunicacao) return NextResponse.json({ error: "O desligamento não pode ser antes da comunicação." }, { status: 400 });
  if (b.avisoPrevio && !AVISO_PREVIO[b.avisoPrevio]) return NextResponse.json({ error: "Aviso prévio inválido." }, { status: 400 });
  if (b.elegivelRecontratacao === false && !String(b.motivoNaoElegivel ?? "").trim()) return NextResponse.json({ error: "Informe por que não é elegível à recontratação." }, { status: 400 });

  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const colab = await prismaSemEscopo.colaborador.findFirst({
    where: { id: b.colaboradorId, empresas: { some: { id: empresaId } } },
    select: { id: true, nome: true, tipoColaborador: true, rhDesligamentos: { where: { status: { in: ["SOLICITADO", "EM_ANDAMENTO"] } }, select: { numero: true } } },
  });
  if (!colab) return NextResponse.json({ error: "Colaborador não encontrado nesta empresa." }, { status: 404 });
  if (colab.rhDesligamentos.length) return NextResponse.json({ error: `Já existe o desligamento ${colab.rhDesligamentos[0].numero} em aberto para ${colab.nome}.` }, { status: 409 });
  const funcionario = ehFuncionario(colab);
  if (!funcionario && tipo !== "FIM_PRESTACAO" && tipo !== "FALECIMENTO") return NextResponse.json({ error: "Para diarista/prestador use \"Fim da prestação\"." }, { status: 400 });

  const aprovadorId = def.aprovacao ? await aprovadorDesligamento() : null;
  const precisaAprovar = def.aprovacao && !!aprovadorId && aprovadorId !== auth.session.sub;
  const numero = generateSimpleDocNumber("DES", await proximaSequenciaDaEmpresa(empresaId, "DES"));
  const d = await prisma.rhDesligamento.create({
    data: {
      empresaId, numero, colaboradorId: colab.id, tipo, iniciativa: b.iniciativa || def.iniciativa,
      avisoPrevio: def.aviso && funcionario ? (b.avisoPrevio || null) : "NAO_SE_APLICA", avisoDias: b.avisoDias ? Number(b.avisoDias) : null,
      dataComunicacao, ultimoDiaTrabalhado: b.ultimoDiaTrabalhado ? new Date(b.ultimoDiaTrabalhado) : null, dataDesligamento,
      prazoRescisao: funcionario ? somaDias(dataDesligamento, PRAZO_RESCISAO_DIAS) : null,
      motivoResumo: String(b.motivoResumo ?? "").trim() || null,
      elegivelRecontratacao: b.elegivelRecontratacao !== false, motivoNaoElegivel: b.elegivelRecontratacao === false ? String(b.motivoNaoElegivel).trim() : null,
      cartaDocumentoId: b.cartaDocumentoId || null, observacoes: String(b.observacoes ?? "").trim() || null,
      status: precisaAprovar ? "SOLICITADO" : "EM_ANDAMENTO", solicitadoPorId: auth.session.sub,
      aprovadorId: def.aprovacao ? aprovadorId : null, aprovadoEm: precisaAprovar ? null : (def.aprovacao ? new Date() : null),
    },
    select: { id: true, numero: true },
  });
  if (precisaAprovar) await avisarAprovadorDesligamento(aprovadorId!, d, colab.nome, auth.session.nome, tipo);
  else await iniciarDesligamento(d.id, auth.session.nome);
  return NextResponse.json({ data: { ...d, status: precisaAprovar ? "SOLICITADO" : "EM_ANDAMENTO" } }, { status: 201 });
}
