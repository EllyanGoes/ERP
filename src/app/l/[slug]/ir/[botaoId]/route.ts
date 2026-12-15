// Clique num botão da página de links: grava o CLIQUE (com o canal) e redireciona.
export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { destinoBotao, normalizarCodigo, registrarEvento } from "@/lib/marketing/links";

export async function GET(req: NextRequest, { params }: { params: { slug: string; botaoId: string } }) {
  const b = await prismaSemEscopo.linkBotao.findUnique({
    where: { id: params.botaoId },
    include: { pagina: { select: { id: true, slug: true, ativo: true, whatsapp: true, mensagem: true } } },
  });
  const volta = new URL(`/l/${encodeURIComponent(params.slug)}`, req.url);
  if (!b || !b.ativo || !b.pagina.ativo || b.pagina.slug !== params.slug) return NextResponse.redirect(volta);
  const c = req.nextUrl.searchParams.get("c");
  const canal = c
    ? await prismaSemEscopo.linkCanal.findFirst({ where: { paginaId: b.pagina.id, codigo: normalizarCodigo(c), ativo: true }, select: { id: true, codigo: true } })
    : null;
  const destino = destinoBotao(b, b.pagina, canal?.codigo ?? null);
  if (!destino) return NextResponse.redirect(volta);
  await registrarEvento({ paginaId: b.pagina.id, canalId: canal?.id ?? null, botaoId: b.id, tipo: "CLIQUE" });
  return NextResponse.redirect(destino, 302);
}
