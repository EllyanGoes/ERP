export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao, erro } from "@/lib/pdv/servidor";

const schema = z.object({ nome: z.string().trim().min(1).max(60).optional(), ativo: z.boolean().optional() });

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.configuracao.editar");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("Dados inválidos", 400);
  const r = await db.pdvTerminal.updateMany({
    where: { id: params.id, empresaId: empresaDaSessao(auth.session) }, data: parsed.data,
  });
  return r.count ? NextResponse.json({ ok: true }) : erro("Aparelho não encontrado", 404);
}
