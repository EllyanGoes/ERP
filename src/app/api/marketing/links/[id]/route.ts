export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { paginaSchema } from "@/lib/marketing/links-schema";
import { normalizarCodigo, normalizarSlug, soDigitos } from "@/lib/marketing/links";

type Ctx = { params: { id: string } };
const db = prismaSemEscopo;

// GET ?dias=30 — página + botões + canais + métricas do período.
export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const p = await db.linkPagina.findUnique({
    where: { id: params.id },
    include: { botoes: { orderBy: { ordem: "asc" } }, canais: { orderBy: [{ ativo: "desc" }, { createdAt: "asc" }] }, empresa: { select: { nomeFantasia: true, razaoSocial: true } } },
  });
  if (!p || p.empresaId !== (auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID)) return NextResponse.json({ error: "Página não encontrada" }, { status: 404 });

  const dias = Math.min(365, Math.max(1, Number(req.nextUrl.searchParams.get("dias")) || 30));
  const desde = new Date(Date.now() - dias * 86_400_000);
  const where = { paginaId: p.id, createdAt: { gte: desde } };
  const [porCanal, unicosCanal, porBotao, origens, serie] = await Promise.all([
    db.linkEvento.groupBy({ by: ["canalId", "tipo"], where, _count: true }),
    db.$queryRaw<{ canalId: string | null; n: bigint }[]>`select "canalId", count(distinct visitante) n from "LinkEvento" where "paginaId"=${p.id} and tipo='VISITA' and "createdAt">=${desde} group by 1`,
    db.linkEvento.groupBy({ by: ["botaoId", "canalId"], where: { ...where, tipo: "CLIQUE" }, _count: true }),
    db.linkEvento.groupBy({ by: ["origem"], where: { ...where, tipo: "VISITA", origem: { not: null } }, _count: true, orderBy: { _count: { origem: "desc" } }, take: 8 }),
    db.$queryRaw<{ dia: string; tipo: string; n: bigint }[]>`select to_char(("createdAt" at time zone 'UTC' at time zone 'America/Belem')::date,'YYYY-MM-DD') dia, tipo, count(*) n from "LinkEvento" where "paginaId"=${p.id} and "createdAt">=${desde} group by 1,2 order by 1`,
  ]);
  const whats = new Set(p.botoes.filter((b) => b.tipo === "WHATSAPP").map((b) => b.id));
  const canaisIds: (string | null)[] = [...p.canais.map((c) => c.id), null];
  const metricas = {
    dias,
    canais: canaisIds.map((cid) => {
      const visitas = porCanal.find((e) => e.canalId === cid && e.tipo === "VISITA")?._count ?? 0;
      const cliques = porCanal.find((e) => e.canalId === cid && e.tipo === "CLIQUE")?._count ?? 0;
      const whatsapp = porBotao.filter((e) => e.canalId === cid && e.botaoId && whats.has(e.botaoId)).reduce((s, e) => s + e._count, 0);
      const pessoas = Number(unicosCanal.find((u) => u.canalId === cid)?.n ?? 0);
      return { canalId: cid, visitas, pessoas, cliques, whatsapp };
    }).filter((m) => m.canalId !== null || m.visitas + m.cliques > 0),
    botoes: p.botoes.map((b) => ({ botaoId: b.id, cliques: porBotao.filter((e) => e.botaoId === b.id).reduce((s, e) => s + e._count, 0) })),
    origens: origens.map((o) => ({ origem: o.origem, visitas: o._count })),
    serie: serie.map((s) => ({ dia: s.dia, tipo: s.tipo, n: Number(s.n) })),
  };
  return NextResponse.json({ data: { ...p, empresaNome: p.empresa.nomeFantasia || p.empresa.razaoSocial, metricas } });
}

// PUT — salva a página inteira. Botão/canal que sai da lista é desativado
// (mantém o histórico de cliques), nunca apagado.
export async function PUT(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const parsed = paginaSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  const atual = await db.linkPagina.findUnique({ where: { id: params.id }, include: { botoes: true, canais: true } });
  if (!atual || atual.empresaId !== (auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID)) return NextResponse.json({ error: "Página não encontrada" }, { status: 404 });
  const slug = normalizarSlug(d.slug);
  if (slug !== atual.slug && (await db.linkPagina.findUnique({ where: { slug } }))) {
    return NextResponse.json({ error: `O endereço /l/${slug} já está em uso.` }, { status: 409 });
  }
  const canais = (d.canais ?? []).map((c) => ({ ...c, codigo: normalizarCodigo(c.codigo) }));
  const cods = canais.map((c) => c.codigo);
  if (cods.some((c) => !c || c === "ir")) return NextResponse.json({ error: "Código de canal inválido (\"ir\" é reservado)." }, { status: 400 });
  if (new Set(cods).size !== cods.length) return NextResponse.json({ error: "Há dois canais com o mesmo código." }, { status: 400 });

  await db.$transaction(async (tx) => {
    await tx.linkPagina.update({
      where: { id: atual.id },
      data: {
        slug, titulo: d.titulo, descricao: d.descricao || null, whatsapp: soDigitos(d.whatsapp) || null,
        mensagem: d.mensagem || null, cor: d.cor || null, ativo: d.ativo ?? atual.ativo, atualizadoPor: auth.session.nome,
      },
    });
    const botoes = d.botoes ?? [];
    const idsB = new Set(botoes.map((b) => b.id).filter(Boolean));
    await tx.linkBotao.updateMany({ where: { paginaId: atual.id, id: { notIn: Array.from(idsB) as string[] } }, data: { ativo: false } });
    for (let ordem = 0; ordem < botoes.length; ordem++) {
      const b = botoes[ordem];
      const dados = { tipo: b.tipo, rotulo: b.rotulo, url: b.url || null, mensagem: b.mensagem || null, ordem, ativo: b.ativo ?? true };
      if (b.id && atual.botoes.some((x) => x.id === b.id)) await tx.linkBotao.update({ where: { id: b.id }, data: dados });
      else await tx.linkBotao.create({ data: { ...dados, paginaId: atual.id } });
    }
    // Canais: código antigo que sumiu vira inativo; código que voltou reativa o mesmo registro.
    for (const c of atual.canais) if (!cods.includes(c.codigo)) await tx.linkCanal.update({ where: { id: c.id }, data: { ativo: false } });
    for (const c of canais) {
      const existente = atual.canais.find((x) => x.id === c.id) ?? atual.canais.find((x) => x.codigo === c.codigo);
      const dados = { codigo: c.codigo, nome: c.nome, campanhaId: c.campanhaId || null, ativo: c.ativo ?? true };
      if (existente) await tx.linkCanal.update({ where: { id: existente.id }, data: dados });
      else await tx.linkCanal.create({ data: { ...dados, paginaId: atual.id } });
    }
  });
  return NextResponse.json({ ok: true });
}
