export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { documentoValido, soDigitos } from "@/lib/cpf-cnpj";
import { fornecedorPorDocumento, fornecedoresParecidos } from "@/lib/fornecedor-duplicidade";

// GET ?doc=&nome=&id= — aviso de duplicidade ao digitar o cadastro.
export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (!auth.ok) return auth.response;
  const sp = req.nextUrl.searchParams;
  const doc = soDigitos(sp.get("doc")), nome = sp.get("nome") ?? "", id = sp.get("id") ?? undefined;
  const [mesmoDocumento, parecidos] = await Promise.all([
    doc.length >= 11 ? fornecedorPorDocumento(doc, id) : null,
    nome.trim().length >= 3 ? fornecedoresParecidos(nome, id) : [],
  ]);
  return NextResponse.json({
    documentoInvalido: doc.length > 0 && !documentoValido(doc),
    mesmoDocumento,
    parecidos: parecidos.filter((p) => p.id !== mesmoDocumento?.id),
  });
}
