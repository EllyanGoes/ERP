export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { cadeiaIntegra, mascararCpf } from "@/lib/assinatura/core";

// GET /api/publico/assinatura/<codigo> — verificação pública (sem login) de um
// documento assinado eletronicamente. Só o mínimo (LGPD): nome, CPF mascarado,
// datas, hashes e status. Selfie/traço/local/IP nunca saem por aqui.
export async function GET(_: NextRequest, { params }: { params: { codigo: string } }) {
  const codigo = params.codigo.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/(.{4})(?=.)/g, "$1-");
  const a = await prismaSemEscopo.assinaturaEletronica.findUnique({
    where: { codigo },
    select: { id: true, codigo: true, titulo: true, status: true, signatarioNome: true, signatarioCpf: true, assinadoEm: true, pdfHash: true, conteudoHash: true, seloTitular: true, empresaId: true, canceladoEm: true },
  });
  if (!a) return NextResponse.json({ error: "Código não encontrado." }, { status: 404 });
  const emp = await prismaSemEscopo.empresa.findUnique({ where: { id: a.empresaId }, select: { razaoSocial: true } });
  return NextResponse.json({
    data: {
      codigo: a.codigo, titulo: a.titulo, status: a.status, empresa: emp?.razaoSocial ?? null,
      signatario: a.signatarioNome, cpf: mascararCpf(a.signatarioCpf), assinadoEm: a.assinadoEm, canceladoEm: a.canceladoEm,
      pdfHash: a.pdfHash, conteudoHash: a.conteudoHash, seloTitular: a.seloTitular, trilhaIntegra: await cadeiaIntegra(a.id),
    },
  });
}
