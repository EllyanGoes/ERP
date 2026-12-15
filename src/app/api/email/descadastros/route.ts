export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { requireSession } from "@/lib/auth";

// GET — inscrições canceladas pelo ERP, das caixas a que o usuário tem acesso.
export async function GET() {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const caixas = await prismaSemEscopo.caixaEmail.findMany({ where: { usuariosIds: { has: auth.session.sub } }, select: { id: true } });
  const data = await prismaSemEscopo.emailDescadastro.findMany({
    where: { caixaId: { in: caixas.map((c) => c.id) } },
    orderBy: { createdAt: "desc" }, take: 500,
    select: { id: true, remetente: true, remetenteNome: true, assunto: true, metodo: true, status: true, erro: true, usuarioNome: true, createdAt: true, caixa: { select: { nome: true, email: true } } },
  });
  return NextResponse.json({ data });
}
