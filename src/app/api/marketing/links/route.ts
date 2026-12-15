export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { paginaSchema } from "@/lib/marketing/links-schema";
import { normalizarSlug, soDigitos } from "@/lib/marketing/links";

// Páginas de links (Marketing): uma por empresa, sempre a da EMPRESA ATIVA
// do seletor do topo (CT → página da Cerâmica).
export async function GET() {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const desde = new Date(Date.now() - 30 * 86_400_000);
  const empresa = await prismaSemEscopo.empresa.findUnique({ where: { id: empresaId }, select: { id: true, nomeFantasia: true, razaoSocial: true, slug: true, telefone: true } });
  const paginas = await prismaSemEscopo.linkPagina.findMany({
    where: { empresaId },
    orderBy: [{ ativo: "desc" }, { titulo: "asc" }],
    include: { empresa: { select: { nomeFantasia: true, razaoSocial: true } }, _count: { select: { canais: { where: { ativo: true } } } } },
  });
  const ev = await prismaSemEscopo.linkEvento.groupBy({ by: ["paginaId", "tipo"], where: { createdAt: { gte: desde } }, _count: true });
  const data = paginas.map((p) => ({
    id: p.id, slug: p.slug, titulo: p.titulo, ativo: p.ativo, empresa: p.empresa.nomeFantasia || p.empresa.razaoSocial, canais: p._count.canais,
    visitas30: ev.find((e) => e.paginaId === p.id && e.tipo === "VISITA")?._count ?? 0,
    cliques30: ev.find((e) => e.paginaId === p.id && e.tipo === "CLIQUE")?._count ?? 0,
  }));
  return NextResponse.json({ data, empresa: empresa && { id: empresa.id, nome: empresa.nomeFantasia || empresa.razaoSocial, slug: empresa.slug } });
}

const CANAIS_PADRAO = [
  { codigo: "ig-bio", nome: "Instagram — bio" },
  { codigo: "ig-stories", nome: "Instagram — stories" },
  { codigo: "anuncio", nome: "Anúncio (Meta)" },
  { codigo: "google", nome: "Google (perfil da empresa)" },
  { codigo: "qr", nome: "QR code (impresso / caminhão)" },
];

export async function POST(req: NextRequest) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const parsed = paginaSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  if (await prismaSemEscopo.linkPagina.findFirst({ where: { empresaId }, select: { id: true } })) {
    return NextResponse.json({ error: "Esta empresa já tem página de links." }, { status: 409 });
  }
  const slug = normalizarSlug(d.slug);
  if (slug.length < 2) return NextResponse.json({ error: "Endereço inválido." }, { status: 400 });
  if (await prismaSemEscopo.linkPagina.findUnique({ where: { slug } })) return NextResponse.json({ error: `O endereço /l/${slug} já está em uso.` }, { status: 409 });
  const p = await prismaSemEscopo.linkPagina.create({
    data: {
      empresaId, slug, titulo: d.titulo, descricao: d.descricao || null,
      whatsapp: soDigitos(d.whatsapp) || null, mensagem: d.mensagem || "Olá! Vim pela página de vocês e quero fazer um orçamento.",
      cor: d.cor || null, criadoPor: auth.session.nome,
      botoes: { create: [
        { tipo: "WHATSAPP", rotulo: "Fazer orçamento no WhatsApp", ordem: 0 },
        { tipo: "INSTAGRAM", rotulo: "Instagram", ordem: 1, ativo: false },
        { tipo: "MAPA", rotulo: "Como chegar", ordem: 2, ativo: false },
      ] },
      canais: { create: CANAIS_PADRAO },
    },
  });
  return NextResponse.json({ data: { id: p.id } }, { status: 201 });
}
