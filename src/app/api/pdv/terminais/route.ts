export const dynamic = "force-dynamic";
// Registra este aparelho como balcão da empresa ativa e devolve o número dele.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao, erro } from "@/lib/pdv/servidor";

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.vendas.inserir");
  if (!auth.ok) return auth.response;
  const body = await req.json().catch(() => ({}));
  const nome = typeof body?.nome === "string" ? body.nome.trim().slice(0, 60) : "";
  if (!nome) return erro("Dê um nome para este aparelho.", 400);
  const empresaId = empresaDaSessao(auth.session);

  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const ultimo = await db.pdvTerminal.aggregate({ where: { empresaId }, _max: { numero: true } });
    try {
      const terminal = await db.pdvTerminal.create({
        data: { empresaId, nome, numero: (ultimo._max.numero ?? 0) + 1, criadoPor: auth.session.nome },
        select: { id: true, numero: true, nome: true },
      });
      return NextResponse.json({ data: terminal }, { status: 201 });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  return erro("Não foi possível registrar o aparelho. Tente de novo.", 409);
}
