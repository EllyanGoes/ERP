export const dynamic = "force-dynamic";
// Central da loja (central/): escolher o computador, atualizar o endereço dele e
// deixar de usar. Quem conversa com a central são os aparelhos, nunca o ERP.
import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { centralDaLoja, erro, requireUmaDe, terminalDaSessao, USA_O_APARELHO } from "@/lib/pdv/servidor";

// Só endereço de rede local: um valor de fora desviaria os aparelhos para a internet.
const daRede = /^((10|127)(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|[a-z0-9-]{1,63}\.local):\d{2,5}$/;
const schema = z.object({
  terminalId: z.string().min(1), computador: z.string().trim().min(1).max(100),
  enderecos: z.array(z.string().regex(daRede)).min(1).max(12),
  /** true = escolher este computador; false = ele só mudou de endereço. */
  escolher: z.boolean(),
});

export async function POST(req: NextRequest) {
  const auth = await requireUmaDe(USA_O_APARELHO);
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("A central informou um endereço que não é da rede da loja.", 400);
  const { terminalId, computador, enderecos, escolher } = parsed.data;
  const t = await terminalDaSessao(auth.session, terminalId);
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  if (escolher) {
    const gerente = await requireModuloOuPermissao(null, "pdv.configuracao.editar");
    if (!gerente.ok) return erro("Só quem pode configurar o PDV escolhe a central da loja.", 403);
    await db.pdvCentral.upsert({
      where: { empresaId }, update: { computador, enderecos },
      create: { empresaId, computador, enderecos, chave: randomBytes(32).toString("hex"), criadoPor: auth.session.nome },
    });
  } else {
    const r = await db.pdvCentral.updateMany({ where: { empresaId, computador }, data: { enderecos } });
    if (r.count === 0) return erro("Este computador não é a central da loja.", 409);
  }
  return NextResponse.json({ data: await centralDaLoja(empresaId) });
}

/** Deixar de usar. A próxima central nasce com outra chave. */
export async function DELETE(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.configuracao.editar");
  if (!auth.ok) return auth.response;
  const t = await terminalDaSessao(auth.session, new URL(req.url).searchParams.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  await db.pdvCentral.deleteMany({ where: { empresaId: t.terminal.empresaId } });
  return NextResponse.json({ data: { ok: true } });
}
