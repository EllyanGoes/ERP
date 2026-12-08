export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo, requireModuloAny } from "@/lib/permissions";
import { prisma, prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// Cargos do RH (docs/rh-ciclo-vida-prd.md 4.1). Excluir cargo em uso = inativar.

const CLASSIF = ["MOD", "MOI", "ADMIN"];
type Corpo = { nome?: string; cbo?: string; setorId?: string | null; descricao?: string; requisitos?: string; salarioMin?: string | number | null; salarioMax?: string | number | null; sstFuncaoId?: string | null; classificacaoCusto?: string | null; experienciaDias1?: number | string; experienciaDias2?: number | string; quadroPrevisto?: number | string | null; ativo?: boolean };

function dados(b: Corpo) {
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));
  const out: Record<string, unknown> = {};
  if (b.nome !== undefined) out.nome = String(b.nome).trim();
  if (b.cbo !== undefined) out.cbo = String(b.cbo ?? "").trim() || null;
  if (b.setorId !== undefined) out.setorId = b.setorId || null;
  if (b.descricao !== undefined) out.descricao = String(b.descricao ?? "").trim() || null;
  if (b.requisitos !== undefined) out.requisitos = String(b.requisitos ?? "").trim() || null;
  if (b.salarioMin !== undefined) out.salarioMin = num(b.salarioMin);
  if (b.salarioMax !== undefined) out.salarioMax = num(b.salarioMax);
  if (b.sstFuncaoId !== undefined) out.sstFuncaoId = b.sstFuncaoId || null;
  if (b.classificacaoCusto !== undefined) out.classificacaoCusto = b.classificacaoCusto && CLASSIF.includes(b.classificacaoCusto) ? b.classificacaoCusto : null;
  if (b.experienciaDias1 !== undefined) out.experienciaDias1 = Number(b.experienciaDias1) || 45;
  if (b.experienciaDias2 !== undefined) out.experienciaDias2 = Number(b.experienciaDias2) || 0;
  if (b.quadroPrevisto !== undefined) out.quadroPrevisto = num(b.quadroPrevisto);
  if (typeof b.ativo === "boolean") out.ativo = b.ativo;
  return out;
}

function validar(o: Record<string, unknown>): string | null {
  if (o.nome !== undefined && !o.nome) return "Informe o nome do cargo.";
  const d1 = (o.experienciaDias1 as number | undefined) ?? 0, d2 = (o.experienciaDias2 as number | undefined) ?? 0;
  if (d1 + d2 > 90) return "A experiência não pode passar de 90 dias no total (CLT art. 445).";
  if (o.salarioMin != null && o.salarioMax != null && Number(o.salarioMin) > Number(o.salarioMax)) return "Salário mínimo maior que o máximo.";
  return null;
}

// GET — cargos da empresa c/ quantos colaboradores ativos; ?ativos=1 só ativos. (Leitura também p/ SST/empresa.)
export async function GET(req: NextRequest) {
  const auth = await requireModuloAny(["rh", "empresa", "sst"]);
  if (!auth.ok) return auth.response;
  const ativos = new URL(req.url).searchParams.get("ativos");
  const cargos = await prisma.rhCargo.findMany({
    where: ativos ? { ativo: true } : {}, orderBy: [{ ativo: "desc" }, { nome: "asc" }],
    include: { _count: { select: { colaboradores: { where: { ativo: true } } } }, setor: { select: { nome: true } }, sstFuncao: { select: { nome: true } } },
  });
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const [semCargo, setores, funcoes] = await Promise.all([
    prismaSemEscopo.colaborador.count({ where: { ativo: true, cargoId: null, empresas: { some: { id: empresaId } } } }),
    prisma.setor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    prisma.sstFuncao.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, cbo: true } }),
  ]);
  return NextResponse.json({ data: cargos, semCargo, setores, funcoes });
}

// POST — cria; ?acao=importar cria os cargos a partir do texto "cargo" dos colaboradores e vincula.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  if (new URL(req.url).searchParams.get("acao") === "importar") {
    const colabs = await prismaSemEscopo.colaborador.findMany({
      where: { cargoId: null, cargo: { not: null }, empresas: { some: { id: empresaId } } },
      select: { id: true, cargo: true, setorId: true, classificacaoCusto: true },
    });
    const norm = (s: string) => s.trim().replace(/\s+/g, " ").toUpperCase();
    const existentes = await prisma.rhCargo.findMany({ select: { id: true, nome: true } });
    const porNome = new Map(existentes.map((c) => [norm(c.nome), c.id]));
    let criados = 0, vinculados = 0;
    for (const c of colabs) {
      const nome = norm(c.cargo ?? "");
      if (!nome) continue;
      let id = porNome.get(nome);
      if (!id) {
        const novo = await prisma.rhCargo.create({ data: { empresaId, nome, setorId: c.setorId, classificacaoCusto: c.classificacaoCusto, criadoPor: auth.session.nome } });
        id = novo.id; porNome.set(nome, id); criados++;
      }
      await prismaSemEscopo.colaborador.update({ where: { id: c.id }, data: { cargoId: id } });
      vinculados++;
    }
    return NextResponse.json({ ok: true, criados, vinculados });
  }
  const b: Corpo = await req.json().catch(() => ({}));
  const o = dados(b);
  const erro = validar({ experienciaDias1: 45, experienciaDias2: 45, ...o, nome: o.nome ?? "" });
  if (erro) return NextResponse.json({ error: erro }, { status: 400 });
  try {
    const c = await prisma.rhCargo.create({ data: { empresaId, ...(o as { nome: string }), criadoPor: auth.session.nome } });
    return NextResponse.json({ data: c }, { status: 201 });
  } catch { return NextResponse.json({ error: "Já existe um cargo com esse nome." }, { status: 400 }); }
}

// PATCH ?id=
export async function PATCH(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const atual = await prisma.rhCargo.findUnique({ where: { id } });
  if (!atual) return NextResponse.json({ error: "Cargo não encontrado" }, { status: 404 });
  const o = dados(await req.json().catch(() => ({})));
  const erro = validar({ experienciaDias1: atual.experienciaDias1, experienciaDias2: atual.experienciaDias2, salarioMin: atual.salarioMin, salarioMax: atual.salarioMax, ...o });
  if (erro) return NextResponse.json({ error: erro }, { status: 400 });
  try {
    const c = await prisma.rhCargo.update({ where: { id }, data: { ...o, atualizadoPor: auth.session.nome } });
    return NextResponse.json({ data: c });
  } catch { return NextResponse.json({ error: "Já existe um cargo com esse nome." }, { status: 400 }); }
}

// DELETE ?id= — sem colaboradores some; com colaboradores (mesmo inativos) é inativado.
export async function DELETE(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const c = await prisma.rhCargo.findUnique({ where: { id }, include: { _count: { select: { colaboradores: true } } } });
  if (!c) return NextResponse.json({ error: "Cargo não encontrado" }, { status: 404 });
  if (c._count.colaboradores > 0) {
    await prisma.rhCargo.update({ where: { id }, data: { ativo: false, atualizadoPor: auth.session.nome } });
    return NextResponse.json({ ok: true, inativado: true });
  }
  await prisma.rhCargo.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
