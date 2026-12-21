export const dynamic = "force-dynamic";
// Orçamentos do PDV compartilhados entre os aparelhos da empresa: cada aparelho
// guarda os seus (funciona sem internet) e, conectado, envia o que mudou (POST)
// e baixa os da loja (GET). Vale o mais recente (atualizadoEm). Excluir e
// "virou pedido" também passam por aqui, para sumir dos outros aparelhos.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { requireUmaDe, terminalDaSessao, USA_O_APARELHO } from "@/lib/pdv/servidor";
import type { PdvOrcamentoLocal } from "@/lib/pdv/tipos";

const DIAS = 60;

export async function GET(req: NextRequest) {
  const auth = await requireUmaDe(USA_O_APARELHO);
  if (!auth.ok) return auth.response;
  const t = await terminalDaSessao(auth.session, new URL(req.url).searchParams.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  const lista = await db.pdvOrcamento.findMany({
    where: { empresaId: t.terminal.empresaId, criadoEm: { gte: new Date(Date.now() - DIAS * 86_400_000) } },
    orderBy: { criadoEm: "desc" }, take: 1000,
  });
  return NextResponse.json({
    data: lista.map((o) => ({
      ...(o.dados as unknown as PdvOrcamentoLocal),
      chave: o.chave, numero: o.numero, atualizadoEm: o.atualizadoEm.toISOString(),
      convertidoEm: o.convertidoEm?.toISOString() ?? (o.dados as unknown as PdvOrcamentoLocal).convertidoEm,
      excluido: !!o.excluidoEm, criadoPor: o.criadoPor ?? undefined,
    })),
  });
}

const Orc = z.object({
  chave: z.string().min(8).max(64), numero: z.string().min(1).max(30), criadoEm: z.string(), atualizadoEm: z.string().optional(),
  convertidoEm: z.string().optional().nullable(), excluido: z.boolean().optional(),
}).passthrough();
const Corpo = z.object({ terminalId: z.string().min(1), orcamentos: z.array(Orc).max(200) });

export async function POST(req: NextRequest) {
  const auth = await requireUmaDe(USA_O_APARELHO);
  if (!auth.ok) return auth.response;
  const p = Corpo.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const t = await terminalDaSessao(auth.session, p.data.terminalId);
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;
  const aceitos: string[] = [];
  for (const o of p.data.orcamentos) {
    const em = new Date(o.atualizadoEm ?? o.criadoEm);
    const atual = await db.pdvOrcamento.findUnique({ where: { chave: o.chave }, select: { empresaId: true, atualizadoEm: true } });
    if (atual && atual.empresaId !== empresaId) continue; // outra empresa: não mexe
    if (atual && atual.atualizadoEm > em) { aceitos.push(o.chave); continue; } // o do servidor é mais novo
    // Guarda sem os marcadores locais (enviado/excluido).
    const { enviado: _e, excluido, ...resto } = o as Record<string, unknown> & { excluido?: boolean };
    void _e;
    const dados = resto as Prisma.InputJsonValue;
    const comum = {
      numero: o.numero, dados, atualizadoEm: em, atualizadoPor: auth.session.nome,
      convertidoEm: o.convertidoEm ? new Date(o.convertidoEm) : null, excluidoEm: excluido ? em : null,
    };
    await db.pdvOrcamento.upsert({
      where: { chave: o.chave },
      create: { chave: o.chave, empresaId, terminalId: t.terminal.id, criadoPor: auth.session.nome, criadoEm: new Date(o.criadoEm), ...comum },
      update: comum,
    });
    aceitos.push(o.chave);
  }
  return NextResponse.json({ data: { aceitos } });
}
