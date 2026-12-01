export const dynamic = "force-dynamic";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { contextoImportacao, finalizarImportacao, importarXmlFiscal, type ResultadoImportacao } from "@/lib/fiscal/importacao";

// POST { arquivos: [{ nome, xml }] } — lote de XMLs (o cliente manda em partes
// de até ~3 MB). Cada XML é classificado: emitida, recebida ou cancelamento.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const b = await req.json().catch(() => ({}));
  const arquivos = (Array.isArray(b.arquivos) ? b.arquivos : typeof b.xml === "string" ? [{ nome: "arquivo.xml", xml: b.xml }] : []) as { nome: string; xml: string }[];
  if (!arquivos.length) return NextResponse.json({ error: "Nenhum XML enviado." }, { status: 400 });
  const ctx = await contextoImportacao(empresaId);
  const resultados: (ResultadoImportacao & { nome: string })[] = [];
  for (const a of arquivos) {
    try { resultados.push({ nome: a.nome, ...(await importarXmlFiscal(ctx, a.xml, auth.session.nome)) }); }
    catch (e) { resultados.push({ nome: a.nome, tipo: "IGNORADA", chave: null, numero: null, novo: false, mensagem: e instanceof Error ? e.message : String(e) }); }
  }
  if (resultados.some((r) => r.tipo === "RECEBIDA")) await finalizarImportacao(empresaId).catch(() => 0);
  return NextResponse.json({ data: resultados });
}
