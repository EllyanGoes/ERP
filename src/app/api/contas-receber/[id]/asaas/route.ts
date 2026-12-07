export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma, prismaSemEscopo } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { enviarCobranca, cancelarCobranca, reemitirNfse, sincronizarCobranca } from "@/lib/asaas/cobranca";
import { baixarCobrancaPaga } from "@/lib/asaas/webhook";
import { STATUS_PAGO } from "@/lib/asaas/api";
import { integracaoAsaas } from "@/lib/asaas/config";

// Cobrança Asaas do título: GET = situação; POST {acao} = enviar | cancelar |
// reemitir-nfse | atualizar. O título é lido pelo prisma ESCOPADO (só quem vê
// o título age nele); o resto roda sem escopo com o empresaId do título.
async function tituloVisivel(id: string) {
  return prisma.contaReceber.findUnique({ where: { id }, select: { id: true, empresaId: true } });
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const cr = await tituloVisivel(params.id);
  if (!cr) return NextResponse.json({ error: "Título não encontrado" }, { status: 404 });
  const [cobranca, integ] = await Promise.all([
    prismaSemEscopo.cobrancaAsaas.findUnique({ where: { contaReceberId: cr.id } }),
    integracaoAsaas(cr.empresaId),
  ]);
  return NextResponse.json({ data: { disponivel: !!integ, cobranca } });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const cr = await tituloVisivel(params.id);
  if (!cr) return NextResponse.json({ error: "Título não encontrado" }, { status: 404 });
  const { acao } = await req.json().catch(() => ({}));

  if (acao === "atualizar") {
    try {
      const p = await sincronizarCobranca(cr.id);
      // Rede de segurança do webhook: pago na Asaas e ainda aberto aqui → baixa.
      if (p && STATUS_PAGO.has(p.status)) await baixarCobrancaPaga(cr.empresaId, p);
      return NextResponse.json({ data: { ok: true } });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 502 });
    }
  }
  const r =
    acao === "enviar" ? await enviarCobranca(cr.id) :
    acao === "cancelar" ? await cancelarCobranca(cr.id) :
    acao === "reemitir-nfse" ? await reemitirNfse(cr.id) :
    null;
  if (!r) return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: 422 });
  return NextResponse.json({ data: r });
}
