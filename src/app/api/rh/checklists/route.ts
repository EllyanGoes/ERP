export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { ACOES_POR_PROCESSO, AREAS_TAREFA, TIPOS_CHECKLIST, garantirModeloChecklist } from "@/lib/rh-desligamento";

// Modelos de checklist da empresa (?tipo=DESLIGAMENTO|ADMISSAO). Mudanças valem para os
// próximos desligamentos — os já abertos mantêm as tarefas geradas.

const tipoDe = (req: NextRequest) => { const t = new URL(req.url).searchParams.get("tipo") || "DESLIGAMENTO"; return TIPOS_CHECKLIST[t] ? t : null; };

export async function GET(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const tipo = tipoDe(req);
  if (!tipo) return NextResponse.json({ error: "Tipo inválido" }, { status: 400 });
  const modelo = await garantirModeloChecklist(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, tipo, auth.session.nome);
  return NextResponse.json({ data: modelo, areas: AREAS_TAREFA, acoes: ACOES_POR_PROCESSO[tipo], tipos: TIPOS_CHECKLIST });
}

type Item = { titulo?: string; area?: string; prazoDias?: number | string; obrigatorio?: boolean; somenteFuncionario?: boolean; acao?: string | null };

// PUT { itens: Item[] } — substitui os itens (ordem = posição na lista).
export async function PUT(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const tipo = tipoDe(req);
  if (!tipo) return NextResponse.json({ error: "Tipo inválido" }, { status: 400 });
  const ACOES = ACOES_POR_PROCESSO[tipo];
  const b = await req.json().catch(() => ({}));
  const itens: Item[] = Array.isArray(b.itens) ? b.itens : [];
  if (itens.length === 0) return NextResponse.json({ error: "O checklist precisa de ao menos um item." }, { status: 400 });
  for (const it of itens) {
    if (!String(it.titulo ?? "").trim()) return NextResponse.json({ error: "Todo item precisa de um título." }, { status: 400 });
    if (!AREAS_TAREFA[String(it.area)]) return NextResponse.json({ error: `Área inválida em "${it.titulo}".` }, { status: 400 });
    if (it.acao && !ACOES[it.acao]) return NextResponse.json({ error: `Ação inválida em "${it.titulo}".` }, { status: 400 });
  }
  const acoes = itens.map((i) => i.acao).filter(Boolean);
  if (new Set(acoes).size !== acoes.length) return NextResponse.json({ error: "Cada ação automática só pode aparecer em um item." }, { status: 400 });
  const modelo = await garantirModeloChecklist(auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID, tipo, auth.session.nome);
  await prismaSemEscopo.$transaction([
    prismaSemEscopo.rhChecklistModeloItem.deleteMany({ where: { modeloId: modelo.id } }),
    prismaSemEscopo.rhChecklistModeloItem.createMany({
      data: itens.map((it, i) => ({
        modeloId: modelo.id, ordem: i, titulo: String(it.titulo).trim(), area: String(it.area), prazoDias: Number(it.prazoDias) || 0,
        obrigatorio: it.obrigatorio !== false, somenteFuncionario: !!it.somenteFuncionario, acao: it.acao || null,
      })),
    }),
    prismaSemEscopo.rhChecklistModelo.update({ where: { id: modelo.id }, data: { atualizadoPor: auth.session.nome } }),
  ]);
  return NextResponse.json({ ok: true });
}
