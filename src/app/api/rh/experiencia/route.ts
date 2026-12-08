export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getUserModulos, hasModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { decidirExperiencia } from "@/lib/rh-admissao";

// Marcos da experiência. Quem decide: RH (módulo rh) ou o gestor da admissão.

async function contexto() {
  const auth = await requireSession();
  if (!auth.ok) return { erro: auth.response } as const;
  const rh = hasModulo(await getUserModulos(auth.session.sub), "rh");
  return { auth, rh, empresaId: auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID } as const;
}

// GET ?dias=60&decididos=1 — pendentes (vencidos + próximos N dias); decididos=1 inclui os últimos 90 dias decididos.
export async function GET(req: NextRequest) {
  const c = await contexto();
  if ("erro" in c) return c.erro;
  const sp = new URL(req.url).searchParams;
  const dias = Math.min(365, Math.max(1, Number(sp.get("dias")) || 60));
  const ate = new Date(Date.now() + dias * 86_400_000);
  const where = {
    empresaId: c.empresaId,
    ...(c.rh ? {} : { admissao: { gestorId: c.auth.session.sub } }),
    OR: [
      { decisao: null, venceEm: { lte: ate } },
      ...(sp.get("decididos") ? [{ decisao: { not: null }, decididoEm: { gte: new Date(Date.now() - 90 * 86_400_000) } }] : []),
    ],
  };
  const data = await prismaSemEscopo.rhExperienciaDecisao.findMany({
    where, orderBy: [{ decisao: { sort: "asc", nulls: "first" } }, { venceEm: "asc" }], take: 500,
    include: {
      colaborador: { select: { id: true, nome: true, ativo: true, setor: { select: { nome: true } }, cargoCadastro: { select: { nome: true } }, cargo: true } },
      admissao: { select: { id: true, numero: true, dataInicio: true, experienciaDias1: true, experienciaDias2: true, gestorId: true } },
    },
  });
  if (!c.rh && data.length === 0 && !(await prismaSemEscopo.rhAdmissao.count({ where: { gestorId: c.auth.session.sub } }))) {
    return NextResponse.json({ error: "Sem permissão para este módulo" }, { status: 403 });
  }
  return NextResponse.json({ data, podeTudo: c.rh });
}

// POST { id, decisao: EFETIVAR|PRORROGAR|ENCERRAR, observacao?, diasProrrogacao?, dataTermino? }
export async function POST(req: NextRequest) {
  const c = await contexto();
  if ("erro" in c) return c.erro;
  const b = await req.json().catch(() => ({}));
  if (!["EFETIVAR", "PRORROGAR", "ENCERRAR"].includes(b.decisao)) return NextResponse.json({ error: "Decisão inválida" }, { status: 400 });
  const m = await prismaSemEscopo.rhExperienciaDecisao.findUnique({ where: { id: String(b.id ?? "") }, select: { empresaId: true, admissao: { select: { gestorId: true } } } });
  if (!m) return NextResponse.json({ error: "Marco não encontrado" }, { status: 404 });
  const pode = (c.rh && m.empresaId === c.empresaId) || (!!m.admissao?.gestorId && m.admissao.gestorId === c.auth.session.sub);
  if (!pode) return NextResponse.json({ error: "Só o RH ou o gestor do colaborador decide a experiência." }, { status: 403 });
  const r = await decidirExperiencia({
    id: b.id, decisao: b.decisao, observacao: b.observacao, diasProrrogacao: b.diasProrrogacao,
    dataTermino: b.dataTermino ? new Date(b.dataTermino) : null, usuarioId: c.auth.session.sub, usuarioNome: c.auth.session.nome,
  });
  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: 409 });
  return NextResponse.json(r);
}
