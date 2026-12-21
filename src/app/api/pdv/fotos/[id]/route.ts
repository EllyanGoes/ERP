export const dynamic = "force-dynamic";
// Foto de comprovação: só para quem trabalha no PDV desta empresa.
import { NextRequest, NextResponse } from "next/server";
import { ErroPdv, rotaPdv } from "@/lib/pdv/acesso";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  return rotaPdv(["vende", "caixa", "gerente", "expedicao", "estoquista", "motorista"], async (a) => {
    const f = await db.pdvFoto.findFirst({ where: { id: params.id, empresaId: a.empresaId } });
    const b = f && (await streamBlob(f.url));
    if (!b) throw new ErroPdv("Foto não encontrada.", 404);
    return new NextResponse(b.stream, { headers: { "Content-Type": b.contentType, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  });
}
