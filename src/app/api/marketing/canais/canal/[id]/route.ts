export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { canalSchema } from "@/lib/marketing/links-schema";
import { codigoLivre, empresaAtiva, sincronizarWhatsapp } from "@/lib/marketing/canais-empresa";
import { normalizarCodigo } from "@/lib/marketing/links";

type Ctx = { params: { id: string } };

async function doCanal(id: string, empresaId: string) {
  const c = await prismaSemEscopo.linkCanal.findUnique({ where: { id }, include: { pagina: { select: { empresaId: true } } } });
  return c && c.pagina.empresaId === empresaId ? c : null;
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const atual = await doCanal(params.id, empresaAtiva(auth.session));
  if (!atual) return NextResponse.json({ error: "Canal não encontrado" }, { status: 404 });
  const parsed = canalSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  // Código: só muda se pediram outro (muda o link já publicado).
  let codigo = atual.codigo;
  if (d.codigo && normalizarCodigo(d.codigo) !== atual.codigo) {
    codigo = normalizarCodigo(d.codigo);
    if (!codigo || codigo === "ir") return NextResponse.json({ error: "Código inválido." }, { status: 400 });
    if ((await codigoLivre(atual.paginaId, codigo, atual.id)) !== codigo) return NextResponse.json({ error: `O código "${codigo}" já é de outro canal.` }, { status: 409 });
  }
  const c = await prismaSemEscopo.linkCanal.update({
    where: { id: atual.id },
    data: { tipo: d.tipo, nome: d.nome, codigo, valor: d.valor || null, rotulo: d.rotulo || null, naPagina: d.naPagina ?? atual.naPagina, ordem: d.ordem ?? atual.ordem, ativo: d.ativo ?? atual.ativo },
  });
  if (d.tipo === "WHATSAPP" || atual.tipo === "WHATSAPP") await sincronizarWhatsapp(atual.paginaId);
  return NextResponse.json({ data: c });
}

// DELETE — sem histórico apaga; com visitas/cliques só desativa (o link para de valer).
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const atual = await doCanal(params.id, empresaAtiva(auth.session));
  if (!atual) return NextResponse.json({ error: "Canal não encontrado" }, { status: 404 });
  const usado = await prismaSemEscopo.linkEvento.count({ where: { OR: [{ canalId: atual.id }, { destinoId: atual.id }] } });
  if (usado) await prismaSemEscopo.linkCanal.update({ where: { id: atual.id }, data: { ativo: false, naPagina: false } });
  else await prismaSemEscopo.linkCanal.delete({ where: { id: atual.id } });
  if (atual.tipo === "WHATSAPP") await sincronizarWhatsapp(atual.paginaId);
  return NextResponse.json({ ok: true, desativado: usado > 0 });
}
