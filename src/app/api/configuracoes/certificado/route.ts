export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prismaSemEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { cofreConfigurado } from "@/lib/processos-cofre";
import { certificadoAtivo, salvarCertificado } from "@/lib/assinatura/certificado";

// Certificado A1 da empresa ATIVA (sela os PDFs assinados eletronicamente).
// GET → dados públicos do certificado (nunca o arquivo nem a senha).
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const emp = await prismaSemEscopo.empresa.findUnique({ where: { id: empresaId }, select: { razaoSocial: true, cnpj: true } });
  return NextResponse.json({ data: await certificadoAtivo(empresaId), empresa: emp, cofre: cofreConfigurado() });
}

// POST multipart { arquivo (.pfx/.p12), senha } — substitui o certificado ativo.
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const fd = await req.formData().catch(() => null);
  const arquivo = fd?.get("arquivo"), senha = String(fd?.get("senha") ?? "");
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > 64 * 1024) return NextResponse.json({ error: "Envie o arquivo .pfx/.p12 do certificado A1." }, { status: 400 });
  if (!senha) return NextResponse.json({ error: "Informe a senha do certificado." }, { status: 400 });
  try {
    const c = await salvarCertificado({ empresaId, pfx: Buffer.from(await arquivo.arrayBuffer()), senha, enviadoPor: auth.session.nome });
    const emp = await prismaSemEscopo.empresa.findUnique({ where: { id: empresaId }, select: { cnpj: true } });
    const aviso = c.documento && emp?.cnpj && c.documento !== emp.cnpj.replace(/\D/g, "") ? "Atenção: o CNPJ do certificado é diferente do CNPJ da empresa ativa." : null;
    return NextResponse.json({ data: c, aviso }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao gravar o certificado" }, { status: 400 });
  }
}

// DELETE — desativa (os PDFs já selados continuam válidos).
export async function DELETE() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  await prismaSemEscopo.certificadoDigital.updateMany({ where: { empresaId, ativo: true }, data: { ativo: false } });
  return NextResponse.json({ ok: true });
}
