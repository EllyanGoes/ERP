export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { tokenMinhasOS } from "@/lib/manutencao/backlog-executante";

// Acesso do mecânico ao app "Minhas OS" (PCM):
//   GET    → situação: tem PIN, travado até, celulares conectados e o link vigente
//   POST   { acao: "zerar-pin" | "novo-link" | "liberar" }
//            zerar-pin: apaga o PIN e desconecta todos (ele cria outro no próximo acesso)
//            novo-link: link anterior deixa de valer; desconecta todos e apaga os avisos
//            liberar:   tira o bloqueio por PINs errados
//   DELETE ?aparelho=<id> → desconecta um celular
type Ctx = { params: { colaboradorId: string } };

async function situacao(colaboradorId: string) {
  const c = await prismaSemEscopo.colaborador.findUnique({
    where: { id: colaboradorId },
    select: {
      id: true, nome: true, ativo: true, minhasOsPinHash: true, minhasOsBloqueadoAte: true, minhasOsLinkVersao: true,
      minhasOsAparelhos: { orderBy: { ultimoUso: "desc" }, select: { id: true, nome: true, criadoEm: true, ultimoUso: true, expiraEm: true } },
    },
  });
  if (!c) return null;
  const agora = new Date();
  return {
    id: c.id,
    nome: c.nome,
    ativo: c.ativo,
    temPin: !!c.minhasOsPinHash,
    bloqueadoAte: c.minhasOsBloqueadoAte && c.minhasOsBloqueadoAte > agora ? c.minhasOsBloqueadoAte : null,
    link: `/minhas-os/${tokenMinhasOS(c.id, c.minhasOsLinkVersao)}`,
    linkTrocado: c.minhasOsLinkVersao > 0,
    aparelhos: c.minhasOsAparelhos.filter((a) => a.expiraEm > agora).map((a) => ({ id: a.id, nome: a.nome, criadoEm: a.criadoEm, ultimoUso: a.ultimoUso })),
  };
}

export async function GET(_: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const s = await situacao(params.colaboradorId);
  if (!s) return NextResponse.json({ error: "Colaborador não encontrado." }, { status: 404 });
  return NextResponse.json({ data: s });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const id = params.colaboradorId;
  const existe = await prismaSemEscopo.colaborador.findUnique({ where: { id }, select: { id: true } });
  if (!existe) return NextResponse.json({ error: "Colaborador não encontrado." }, { status: 404 });
  const { acao } = await req.json().catch(() => ({}));

  if (acao === "zerar-pin") {
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.colaborador.update({ where: { id }, data: { minhasOsPinHash: null, minhasOsPinFalhas: 0, minhasOsBloqueadoAte: null } }),
      prismaSemEscopo.minhasOsAparelho.deleteMany({ where: { colaboradorId: id } }),
    ]);
  } else if (acao === "novo-link") {
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.colaborador.update({ where: { id }, data: { minhasOsLinkVersao: { increment: 1 }, minhasOsPinFalhas: 0, minhasOsBloqueadoAte: null } }),
      prismaSemEscopo.minhasOsAparelho.deleteMany({ where: { colaboradorId: id } }),
      // Avisos antigos (inclusive de antes do PIN) apontam para o link velho.
      prismaSemEscopo.pushInscricao.deleteMany({ where: { colaboradorId: id } }),
    ]);
  } else if (acao === "liberar") {
    await prismaSemEscopo.colaborador.update({ where: { id }, data: { minhasOsPinFalhas: 0, minhasOsBloqueadoAte: null } });
  } else {
    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  }
  return NextResponse.json({ data: await situacao(id) });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const auth = await requireModulo("pcm");
  if (!auth.ok) return auth.response;
  const aparelho = req.nextUrl.searchParams.get("aparelho") ?? "";
  await prismaSemEscopo.minhasOsAparelho.deleteMany({ where: { id: aparelho, colaboradorId: params.colaboradorId } });
  return NextResponse.json({ data: await situacao(params.colaboradorId) });
}
