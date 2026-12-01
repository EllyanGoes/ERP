export const dynamic = "force-dynamic";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { sincronizarNotasRecebidas } from "@/lib/fiscal/entrada";

// GET /api/cron/fiscal-dfe — NF-e recebidas (Focus NFe → SEFAZ) de cada empresa
// com configuração fiscal e token do ambiente: novas notas, Ciência automática,
// XML para o blob e vínculo automático com o Documento de Entrada.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const empresas = await prismaSemEscopo.empresaFiscal.findMany({ select: { empresaId: true, ambiente: true, tokenProducao: true, tokenHomologacao: true } });
  const resultados = [];
  for (const e of empresas) {
    const token = e.ambiente === "PRODUCAO" ? e.tokenProducao : e.tokenHomologacao;
    if (!token) continue;
    try { resultados.push(await sincronizarNotasRecebidas(e.empresaId)); }
    catch (err) { resultados.push({ empresaId: e.empresaId, erro: err instanceof Error ? err.message : String(err) }); }
  }
  return NextResponse.json({ ok: true, resultados });
}
