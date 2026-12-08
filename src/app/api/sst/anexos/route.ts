export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { criarAnexoSst } from "@/lib/sst-anexo";

// POST multipart { file, tipo: termo-epi|aso|exame|certificado|lista-presenca|dds-lista|dds-foto|outro, titulo, colaboradorId?, validade?, confidencial? }
// → { data: { documentoId } }. Pastas do GED em lib/sst-anexo (CATEGORIAS_SST).
export async function POST(req: NextRequest) {
  const auth = await requireModulo("sst");
  if (!auth.ok) return auth.response;
  const form = await req.formData();
  const file = form.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "Anexe o arquivo." }, { status: 400 });
  const r = await criarAnexoSst({
    file,
    tipo: String(form.get("tipo") ?? "outro"),
    titulo: String(form.get("titulo") ?? "").trim() || file.name || "Anexo SST",
    empresaId: auth.session.activeEmpresaId,
    usuarioNome: auth.session.nome,
    colaboradorId: form.get("colaboradorId") ? String(form.get("colaboradorId")) : null,
    validade: form.get("validade") ? new Date(String(form.get("validade"))) : null,
    confidencial: form.get("confidencial") === "true",
  });
  if ("erro" in r) return NextResponse.json({ error: r.erro }, { status: r.status });
  return NextResponse.json({ data: { documentoId: r.documentoId } }, { status: 201 });
}
