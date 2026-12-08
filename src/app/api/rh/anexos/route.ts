export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { criarAnexoRh } from "@/lib/sst-anexo";

// POST multipart { file, tipo: admissao|desligamento|outro, titulo, colaboradorId? } → { data: { documentoId } }
export async function POST(req: NextRequest) {
  const auth = await requireModulo("rh");
  if (!auth.ok) return auth.response;
  const form = await req.formData();
  const file = form.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "Anexe o arquivo." }, { status: 400 });
  const r = await criarAnexoRh({
    file, tipo: String(form.get("tipo") ?? "outro"),
    titulo: String(form.get("titulo") ?? "").trim() || file.name || "Anexo RH",
    empresaId: auth.session.activeEmpresaId, usuarioNome: auth.session.nome,
    colaboradorId: form.get("colaboradorId") ? String(form.get("colaboradorId")) : null,
  });
  if ("erro" in r) return NextResponse.json({ error: r.erro }, { status: r.status });
  return NextResponse.json({ data: { documentoId: r.documentoId } }, { status: 201 });
}
