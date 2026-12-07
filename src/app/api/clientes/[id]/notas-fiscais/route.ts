export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo, empresasDoEscopo } from "@/lib/prisma";
import { requireModuloAny } from "@/lib/permissions";

// Notas fiscais de saída do cliente (NF-e, NFC-e e NFS-e da Asaas) nas
// empresas do escopo — ligadas pelo clienteId ou pelo CPF/CNPJ do destinatário
// (XML importado que não casou cliente). Lida na hora: a aba está sempre em dia.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModuloAny(["fiscal", "financeiro", "comercial", "cadastros"]);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const cliente = await prismaSemEscopo.cliente.findUnique({ where: { id }, select: { cpfCnpj: true } });
  if (!cliente) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  const doc = (cliente.cpfCnpj ?? "").replace(/\D/g, "");
  const empresas = await empresasDoEscopo();

  const notas = await prismaSemEscopo.notaFiscal.findMany({
    where: {
      empresaId: { in: empresas }, tipoOperacao: 1, status: { notIn: ["EM_DIGITACAO"] },
      OR: [{ clienteId: id }, ...(doc.length >= 11 ? [{ destSnapshot: { path: ["cpfCnpj"], equals: doc } }] : [])],
    },
    orderBy: [{ dataEmissao: "desc" }, { numero: "desc" }],
    take: 500,
    select: { id: true, empresaId: true, modelo: true, serie: true, numero: true, status: true, dataEmissao: true, vTotal: true, naturezaOperacao: true, observacoes: true, origem: true, chave: true, xmlUrl: true, danfeUrl: true },
  });
  return NextResponse.json({
    data: notas.map((n) => ({
      id: n.id, empresaId: n.empresaId, modelo: n.modelo, serie: n.serie, numero: n.numero > 0 ? n.numero : null, status: n.status,
      dataEmissao: n.dataEmissao, vTotal: Number(n.vTotal), descricao: n.modelo === "NFSE" ? n.observacoes ?? n.naturezaOperacao : n.naturezaOperacao,
      origem: n.origem, temXml: !!n.xmlUrl, temPdf: !!n.danfeUrl,
    })),
  });
}
