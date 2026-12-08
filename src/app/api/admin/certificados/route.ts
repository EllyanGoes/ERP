export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prismaSemEscopo } from "@/lib/prisma";
import { cofreConfigurado } from "@/lib/processos-cofre";
import { salvarCertificado } from "@/lib/assinatura/certificado";
import { ipDaRequisicao } from "@/lib/assinatura/core";

// Gerenciador de certificados digitais — SÓ ADMIN. Lista todos (todas as
// empresas), nunca com o arquivo nem a senha.
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const [certs, empresas] = await Promise.all([
    prismaSemEscopo.certificadoDigital.findMany({
      orderBy: [{ ativo: "desc" }, { validoAte: "desc" }],
      select: {
        id: true, empresaId: true, titular: true, documento: true, emissor: true, serial: true, validoDe: true, validoAte: true, ativo: true, descricao: true, enviadoPor: true, createdAt: true,
        acessos: { orderBy: { criadoEm: "desc" }, take: 30, select: { id: true, usuarioNome: true, acao: true, ip: true, criadoEm: true } },
      },
    }),
    prismaSemEscopo.empresa.findMany({ orderBy: { razaoSocial: "asc" }, select: { id: true, razaoSocial: true, nomeFantasia: true, cnpj: true } }),
  ]);
  return NextResponse.json({ data: certs, empresas, cofre: cofreConfigurado() });
}

// POST multipart { empresaId, arquivo, senha, descricao?, ativar=1|0 }
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const fd = await req.formData().catch(() => null);
  const empresaId = String(fd?.get("empresaId") ?? ""), arquivo = fd?.get("arquivo"), senha = String(fd?.get("senha") ?? "");
  const emp = empresaId ? await prismaSemEscopo.empresa.findUnique({ where: { id: empresaId }, select: { cnpj: true } }) : null;
  if (!emp) return NextResponse.json({ error: "Escolha a empresa." }, { status: 400 });
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > 64 * 1024) return NextResponse.json({ error: "Envie o arquivo .pfx/.p12 do certificado A1." }, { status: 400 });
  if (!senha) return NextResponse.json({ error: "Informe a senha do certificado." }, { status: 400 });
  try {
    const c = await salvarCertificado({
      empresaId, pfx: Buffer.from(await arquivo.arrayBuffer()), senha, enviadoPor: auth.session.nome, usuarioId: auth.session.sub,
      descricao: String(fd?.get("descricao") ?? ""), ativar: fd?.get("ativar") !== "0", ip: ipDaRequisicao(req.headers),
    });
    const aviso = c.documento && c.documento.length === 14 && c.documento !== emp.cnpj.replace(/\D/g, "") ? "Atenção: o CNPJ do certificado é diferente do CNPJ da empresa escolhida." : null;
    return NextResponse.json({ data: c, aviso }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erro ao gravar o certificado" }, { status: 400 });
  }
}
