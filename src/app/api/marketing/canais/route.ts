export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { garantirPagina, normalizarSlug } from "@/lib/marketing/links";
import { paginaSchema } from "@/lib/marketing/links-schema";
import { empresaAtiva } from "@/lib/marketing/canais-empresa";

const db = prismaSemEscopo;

// GET ?dias=30 — canais da EMPRESA ATIVA + página de links + métricas.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const empresaId = empresaAtiva(auth.session);
  const pagina = await garantirPagina(empresaId, auth.session.nome);
  const [empresa, canais] = await Promise.all([
    db.empresa.findUnique({ where: { id: empresaId }, select: { nomeFantasia: true, razaoSocial: true } }),
    db.linkCanal.findMany({ where: { paginaId: pagina.id }, orderBy: [{ ativo: "desc" }, { ordem: "asc" }, { createdAt: "asc" }] }),
  ]);

  const dias = Math.min(365, Math.max(1, Number(req.nextUrl.searchParams.get("dias")) || 30));
  const desde = new Date(Date.now() - dias * 86_400_000);
  const where = { paginaId: pagina.id, createdAt: { gte: desde } };
  const whatsIds = canais.filter((c) => c.tipo === "WHATSAPP").map((c) => c.id);
  const botoesWhats = (await db.linkBotao.findMany({ where: { paginaId: pagina.id, tipo: "WHATSAPP" }, select: { id: true } })).map((b) => b.id);
  const idsCanais = canais.map((c) => c.id);
  // "Foram ao WhatsApp" = PESSOAS distintas (clicar 2× não infla a conversão).
  const alvosWhats = [...whatsIds, ...botoesWhats];
  const pessoasWhats = alvosWhats.length
    ? await db.$queryRaw<{ canalId: string | null; n: bigint }[]>`select "canalId", count(distinct visitante) n from "LinkEvento"
        where "paginaId"=${pagina.id} and tipo='CLIQUE' and "createdAt">=${desde} and (coalesce("destinoId",'') = any(${alvosWhats}) or coalesce("botaoId",'') = any(${alvosWhats})) group by 1`
    : [];
  const [visitas, pessoas, cliques, destinos, origens, serie, leads, conversas, ganhos] = await Promise.all([
    db.linkEvento.groupBy({ by: ["canalId"], where: { ...where, tipo: "VISITA" }, _count: true }),
    db.$queryRaw<{ canalId: string | null; n: bigint }[]>`select "canalId", count(distinct visitante) n from "LinkEvento" where "paginaId"=${pagina.id} and tipo='VISITA' and "createdAt">=${desde} group by 1`,
    db.linkEvento.groupBy({
      by: ["canalId"], _count: true,
      where: { ...where, tipo: "CLIQUE", OR: [{ destinoId: { in: whatsIds.length ? whatsIds : ["-"] } }, { botaoId: { in: botoesWhats.length ? botoesWhats : ["-"] } }] },
    }),
    db.linkEvento.groupBy({ by: ["destinoId"], where: { ...where, tipo: "CLIQUE", destinoId: { not: null } }, _count: true }),
    db.linkEvento.groupBy({ by: ["origem"], where: { ...where, tipo: "VISITA", origem: { not: null } }, _count: true, orderBy: { _count: { origem: "desc" } }, take: 8 }),
    db.$queryRaw<{ dia: string; tipo: string; n: bigint }[]>`select to_char(("createdAt" at time zone 'UTC' at time zone 'America/Belem')::date,'YYYY-MM-DD') dia, tipo, count(*) n from "LinkEvento" where "paginaId"=${pagina.id} and "createdAt">=${desde} group by 1,2 order by 1`,
    db.lead.groupBy({ by: ["linkCanalId"], where: { ativo: true, empresaId, linkCanalId: { in: idsCanais.length ? idsCanais : ["-"] }, createdAt: { gte: desde } }, _count: true }),
    db.waConversa.groupBy({ by: ["canalOrigemId"], where: { empresaId, canalOrigemId: { in: idsCanais.length ? idsCanais : ["-"] }, createdAt: { gte: desde } }, _count: true }),
    db.lead.groupBy({ by: ["linkCanalId"], where: { ativo: true, empresaId, status: "GANHO", linkCanalId: { in: idsCanais.length ? idsCanais : ["-"] }, createdAt: { gte: desde } }, _count: true }),
  ]);
  const met = (cid: string | null) => ({
    conversas: cid ? conversas.find((v) => v.canalOrigemId === cid)?._count ?? 0 : 0,
    leads: cid ? leads.find((v) => v.linkCanalId === cid)?._count ?? 0 : 0,
    ganhos: cid ? ganhos.find((v) => v.linkCanalId === cid)?._count ?? 0 : 0,
    visitas: visitas.find((v) => v.canalId === cid)?._count ?? 0,
    pessoas: Number(pessoas.find((v) => v.canalId === cid)?.n ?? 0),
    whatsapp: Number(pessoasWhats.find((v) => v.canalId === cid)?.n ?? 0),
    // Link direto do WhatsApp grava CLIQUE com origem = destino = o próprio canal; não é clique na página.
    cliquesNaPagina: cid
      ? (destinos.find((v) => v.destinoId === cid)?._count ?? 0) - (whatsIds.includes(cid) ? cliques.find((v) => v.canalId === cid)?._count ?? 0 : 0)
      : 0,
  });
  return NextResponse.json({
    data: {
      empresa: empresa?.nomeFantasia || empresa?.razaoSocial || "",
      pagina,
      canais: canais.map((c) => ({ ...c, metricas: met(c.id) })),
      semCanal: met(null),
      dias,
      origens: origens.map((o) => ({ origem: o.origem, visitas: o._count })),
      serie: serie.map((s) => ({ dia: s.dia, tipo: s.tipo, n: Number(s.n) })),
    },
  });
}

// PUT — dados da página de links da empresa ativa.
export async function PUT(req: NextRequest) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const parsed = paginaSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  const pagina = await garantirPagina(empresaAtiva(auth.session), auth.session.nome);
  const slug = normalizarSlug(d.slug);
  if (slug.length < 2) return NextResponse.json({ error: "Endereço inválido." }, { status: 400 });
  if (slug !== pagina.slug && (await db.linkPagina.findUnique({ where: { slug } }))) return NextResponse.json({ error: `O endereço /l/${slug} já está em uso.` }, { status: 409 });
  const dominio = d.dominio ? d.dominio.replace(/^https?:\/\//, "") : null;
  if (dominio && dominio !== pagina.dominio && (await db.linkPagina.findUnique({ where: { dominio } }))) return NextResponse.json({ error: `O domínio ${dominio} já está em outra página.` }, { status: 409 });
  await db.linkPagina.update({
    where: { id: pagina.id },
    data: { slug, dominio, titulo: d.titulo, descricao: d.descricao || null, mensagem: d.mensagem || null, cor: d.cor || null, ativo: d.ativo ?? pagina.ativo, atualizadoPor: auth.session.nome },
  });
  return NextResponse.json({ ok: true });
}
