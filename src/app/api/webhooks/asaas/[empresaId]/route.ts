export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { integracaoAsaas } from "@/lib/asaas/config";
import { processarEvento, type EventoAsaas } from "@/lib/asaas/webhook";

// Webhook da Asaas (um por empresa — a URL leva o id). Autentica pelo token
// gravado no registro do webhook (header asaas-access-token). Entrega é "pelo
// menos uma vez": o id do evento é a chave de idempotência (AsaasEvento).
// Responde 200 depois de gravar o evento; falha no processamento fica em
// AsaasEvento.erro (o botão "Atualizar" do título refaz pela API).
const igual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function POST(req: NextRequest, { params }: { params: { empresaId: string } }) {
  const integ = await integracaoAsaas(params.empresaId, false);
  const token = req.headers.get("asaas-access-token") ?? "";
  if (!integ?.webhookToken || !token || !igual(token, integ.webhookToken)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ev = (await req.json().catch(() => null)) as EventoAsaas | null;
  if (!ev?.event) return NextResponse.json({ ok: true, ignorado: true });

  const recursoId = ev.payment?.id ?? ev.invoice?.id ?? null;
  const id = ev.id ?? `${ev.event}:${recursoId}:${ev.dateCreated ?? ""}`;
  try {
    await prismaSemEscopo.asaasEvento.create({
      data: { id, empresaId: params.empresaId, evento: ev.event, recursoId, payload: ev as unknown as Prisma.InputJsonValue },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ja = await prismaSemEscopo.asaasEvento.findUnique({ where: { id }, select: { processadoEm: true } });
      if (ja?.processadoEm) return NextResponse.json({ ok: true, repetido: true });
    } else throw e;
  }

  try {
    const resultado = await processarEvento(params.empresaId, ev);
    await prismaSemEscopo.asaasEvento.update({ where: { id }, data: { processadoEm: new Date(), erro: null } });
    return NextResponse.json({ ok: true, resultado });
  } catch (e) {
    console.error("[webhook asaas]", ev.event, recursoId, e);
    await prismaSemEscopo.asaasEvento.update({ where: { id }, data: { erro: (e as Error).message } }).catch(() => {});
    return NextResponse.json({ ok: true, erro: (e as Error).message });
  }
}
