export const dynamic = "force-dynamic";
export const maxDuration = 300;
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { completarFornecedor, criarFornecedorDoEmitente, diagnosticarFornecedores } from "@/lib/fornecedor-nfe";

// GET — diagnóstico do cadastro de fornecedores × emitentes das NF-e.
export async function GET() {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;
  return NextResponse.json({ data: await diagnosticarFornecedores() });
}

// POST { acoes: [{ tipo: "completar", fornecedorId, cnpj } | { tipo: "criar", cnpj }] }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const acoes = (Array.isArray(b.acoes) ? b.acoes : []).slice(0, 400) as { tipo: string; fornecedorId?: string; cnpj: string }[];
  const resultado = { completados: 0, criados: 0, falhas: [] as string[] };
  for (const a of acoes) {
    const cnpj = String(a.cnpj ?? "").replace(/\D/g, "");
    if (!cnpj) continue;
    try {
      if (a.tipo === "criar") {
        const r = await criarFornecedorDoEmitente(cnpj, auth.session.nome);
        if (r.ok) resultado.criados++; else if (r.motivo) resultado.falhas.push(`${cnpj}: ${r.motivo}`);
      } else if (a.fornecedorId) {
        const r = await completarFornecedor(a.fornecedorId, cnpj, auth.session.nome);
        if (r.ok) resultado.completados++; else if (r.motivo) resultado.falhas.push(r.motivo);
      }
    } catch (e) { resultado.falhas.push(`${cnpj}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return NextResponse.json({ data: resultado });
}
