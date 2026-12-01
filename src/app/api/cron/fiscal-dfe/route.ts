export const dynamic = "force-dynamic";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { sincronizarNotasRecebidas } from "@/lib/fiscal/entrada";
import { provedoresConfigurados } from "@/lib/fiscal/provider";
import { atualizarPendentes } from "@/lib/fiscal/emissao";

// GET /api/cron/fiscal-dfe — NF-e recebidas (Focus NFe → SEFAZ) de cada empresa
// com credencial da Focus NFe e/ou da Nuvem Fiscal (as duas em paralelo no teste): novas notas, Ciência automática,
// XML para o blob e vínculo automático com o Documento de Entrada.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const empresas = await prismaSemEscopo.empresaFiscal.findMany();
  const resultados = [];
  for (const e of empresas) {
    if (!provedoresConfigurados(e).length) continue;
    try { resultados.push(await sincronizarNotasRecebidas(e.empresaId)); }
    catch (err) { resultados.push({ empresaId: e.empresaId, erro: err instanceof Error ? err.message : String(err) }); }
  }
  // Notas emitidas que ficaram sem retorno (processando / sem XML-DANFE).
  const notasAtualizadas = await atualizarPendentes().catch(() => 0);
  return NextResponse.json({ ok: true, resultados, notasAtualizadas });
}
