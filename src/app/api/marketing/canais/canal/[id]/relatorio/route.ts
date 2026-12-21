export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaAtiva } from "@/lib/marketing/canais-empresa";

// GET ?dias=30 — relatório de UM canal: funil, série diária, origens, aparelhos,
// leads e conversas recentes.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const empresaId = empresaAtiva(auth.session);
  const canal = await db.linkCanal.findUnique({ where: { id: params.id }, include: { pagina: { select: { id: true, empresaId: true } } } });
  if (!canal || canal.pagina.empresaId !== empresaId) return NextResponse.json({ error: "Canal não encontrado" }, { status: 404 });

  const dias = Math.min(365, Math.max(1, Number(req.nextUrl.searchParams.get("dias")) || 30));
  const desde = new Date(Date.now() - dias * 86_400_000);
  const paginaId = canal.pagina.id;
  const whats = (await db.linkCanal.findMany({ where: { paginaId, tipo: "WHATSAPP" }, select: { id: true } })).map((c) => c.id);
  const botoes = (await db.linkBotao.findMany({ where: { paginaId, tipo: "WHATSAPP" }, select: { id: true } })).map((b) => b.id);
  const alvos = [...whats, ...botoes, "-"];

  const [funil] = await db.$queryRaw<{ visitas: bigint; pessoas: bigint; whatsapp: bigint }[]>`
    select count(*) filter (where tipo='VISITA') visitas,
           count(distinct visitante) filter (where tipo='VISITA') pessoas,
           count(distinct visitante) filter (where tipo='CLIQUE' and (coalesce("destinoId",'') = any(${alvos}) or coalesce("botaoId",'') = any(${alvos}))) whatsapp
    from "LinkEvento" where "canalId"=${canal.id} and "createdAt">=${desde}`;
  const [serie, origens, aparelhos, conversas, leads, totLeads, ganhos] = await Promise.all([
    db.$queryRaw<{ dia: string; visitas: bigint; whatsapp: bigint }[]>`
      select to_char(("createdAt" at time zone 'UTC' at time zone 'America/Belem')::date,'YYYY-MM-DD') dia,
             count(distinct visitante) filter (where tipo='VISITA') visitas,
             count(distinct visitante) filter (where tipo='CLIQUE' and (coalesce("destinoId",'') = any(${alvos}) or coalesce("botaoId",'') = any(${alvos}))) whatsapp
      from "LinkEvento" where "canalId"=${canal.id} and "createdAt">=${desde} group by 1 order by 1`,
    db.linkEvento.groupBy({ by: ["origem"], where: { canalId: canal.id, tipo: "VISITA", createdAt: { gte: desde }, origem: { not: null } }, _count: true, orderBy: { _count: { origem: "desc" } }, take: 6 }),
    db.linkEvento.groupBy({ by: ["aparelho"], where: { canalId: canal.id, tipo: "VISITA", createdAt: { gte: desde } }, _count: true }),
    db.waConversa.count({ where: { empresaId, canalOrigemId: canal.id, createdAt: { gte: desde } } }),
    db.lead.findMany({ where: { empresaId, ativo: true, linkCanalId: canal.id, createdAt: { gte: desde } }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, nome: true, status: true, createdAt: true, valorEstimado: true } }),
    db.lead.count({ where: { empresaId, ativo: true, linkCanalId: canal.id, createdAt: { gte: desde } } }),
    db.lead.count({ where: { empresaId, ativo: true, linkCanalId: canal.id, status: "GANHO", createdAt: { gte: desde } } }),
  ]);
  return NextResponse.json({
    data: {
      dias,
      funil: { visitas: Number(funil?.visitas ?? 0), pessoas: Number(funil?.pessoas ?? 0), whatsapp: Number(funil?.whatsapp ?? 0), conversas, leads: totLeads, ganhos },
      serie: serie.map((s) => ({ dia: s.dia, visitas: Number(s.visitas), whatsapp: Number(s.whatsapp) })),
      origens: origens.map((o) => ({ origem: o.origem, n: o._count })),
      aparelhos: aparelhos.map((a) => ({ aparelho: a.aparelho, n: a._count })),
      leads,
    },
  });
}
