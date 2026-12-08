export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { ipDaRequisicao, registrarEvento } from "@/lib/assinatura/core";
import { assinaturaPorToken, type ConteudoEpi } from "@/lib/assinatura/epi";

// GET /api/publico/assinar/<token> — o colaborador abre o link no celular dele
// (sem login; o token de 256 bits é a chave, no banco só o hash). Devolve só o
// que ele precisa ler para assinar — o CPF NÃO volta (ele tem de digitar).
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const a = await assinaturaPorToken(params.token);
  if (!a) return NextResponse.json({ error: "Link inválido." }, { status: 404 });
  const expirado = !a.linkExpiraEm || a.linkExpiraEm.getTime() < Date.now();
  if (a.status === "PENDENTE" && !expirado) {
    // Registra a abertura (a 1ª e as de outro IP).
    const ip = ipDaRequisicao(req.headers);
    const ja = await prismaSemEscopo.assinaturaEvento.findFirst({ where: { assinaturaId: a.id, tipo: "LINK_ABERTO", ip }, select: { id: true } });
    if (!ja) await registrarEvento(prismaSemEscopo, a.id, "LINK_ABERTO", { userAgent: req.headers.get("user-agent") ?? null }, ip).catch(() => {});
  }
  const c = a.conteudo as unknown as ConteudoEpi;
  return NextResponse.json({
    data: {
      status: a.status, expirado, validoAte: a.linkExpiraEm, codigo: a.status === "ASSINADA" ? a.codigo : null, assinadoEm: a.assinadoEm,
      identificado: !!a.identificadoEm,
      empresa: c.empresa.razaoSocial, nome: c.colaborador.nome, declaracao: c.declaracao,
      itens: c.itens.map((i) => ({ id: i.id, data: i.data, tipo: i.tipo, quantidade: i.quantidade, epi: i.epi, ca: i.ca, tamanho: i.tamanho })),
      ficha: c.ficha,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
