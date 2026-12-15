export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo } from "@/lib/prisma";
import { garantirPagina } from "@/lib/marketing/links";
import { canalSchema } from "@/lib/marketing/links-schema";
import { codigoLivre, empresaAtiva, sincronizarWhatsapp } from "@/lib/marketing/canais-empresa";

// POST — novo canal da empresa ativa.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("marketing");
  if (!auth.ok) return auth.response;
  const parsed = canalSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  const pagina = await garantirPagina(empresaAtiva(auth.session), auth.session.nome);
  const codigo = await codigoLivre(pagina.id, d.codigo || d.nome);
  const c = await prismaSemEscopo.linkCanal.create({
    data: {
      paginaId: pagina.id, tipo: d.tipo, nome: d.nome, codigo, valor: d.valor || null, rotulo: d.rotulo || null,
      naPagina: d.naPagina ?? false, ordem: d.ordem ?? (d.tipo === "WHATSAPP" ? 0 : 10), ativo: d.ativo ?? true,
    },
  });
  if (d.tipo === "WHATSAPP") await sincronizarWhatsapp(pagina.id);
  return NextResponse.json({ data: c }, { status: 201 });
}
