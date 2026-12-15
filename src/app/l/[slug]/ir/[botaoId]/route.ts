// Clique num botão da página de links: grava o CLIQUE (canal de origem + canal
// clicado) e redireciona. O id é de um canal (atual) ou de um LinkBotao (legado).
export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { destinoBotao, destinoCanal, normalizarCodigo, registrarEvento } from "@/lib/marketing/links";

const PAG = { select: { id: true, slug: true, ativo: true, whatsapp: true, mensagem: true } } as const;

export async function GET(req: NextRequest, { params }: { params: { slug: string; botaoId: string } }) {
  const volta = new URL(`/l/${encodeURIComponent(params.slug)}`, req.url);
  const alvo = await prismaSemEscopo.linkCanal.findUnique({ where: { id: params.botaoId }, include: { pagina: PAG } });
  const legado = alvo ? null : await prismaSemEscopo.linkBotao.findUnique({ where: { id: params.botaoId }, include: { pagina: PAG } });
  const pagina = alvo?.pagina ?? legado?.pagina;
  if (!pagina || !pagina.ativo || pagina.slug !== params.slug || (alvo && !alvo.ativo) || (legado && !legado.ativo)) return NextResponse.redirect(volta);

  const c = req.nextUrl.searchParams.get("c");
  const origem = c
    ? await prismaSemEscopo.linkCanal.findFirst({ where: { paginaId: pagina.id, codigo: normalizarCodigo(c), ativo: true }, select: { id: true, codigo: true } })
    : null;
  const destino = alvo ? destinoCanal(alvo, pagina, origem?.codigo ?? null) : destinoBotao(legado!, pagina, origem?.codigo ?? null);
  if (!destino) return NextResponse.redirect(volta);
  await registrarEvento({ paginaId: pagina.id, canalId: origem?.id ?? null, destinoId: alvo?.id ?? null, botaoId: legado?.id ?? null, tipo: "CLIQUE" });
  return NextResponse.redirect(destino, 302);
}
