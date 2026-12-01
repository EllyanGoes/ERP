export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { dadosDaChave } from "@/lib/fiscal/entrada";

// GET /api/fiscal/entrada?vinculo=NOVA|VINCULADA|IGNORADA|todas&manifestacao=&situacao=&q=&de=&ate=
// Inbox das NF-e recebidas (empresa ativa) + resumo de pendências + estado da configuração.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  const where: Prisma.DocumentoFiscalRecebidoWhereInput = { empresaId };
  const vinculo = sp.get("vinculo");
  if (vinculo && vinculo !== "todas") where.statusVinculo = vinculo;
  if (sp.get("manifestacao")) where.manifestacao = sp.get("manifestacao")!;
  if (sp.get("situacao")) where.situacaoSefaz = sp.get("situacao")!;
  const de = sp.get("de"), ate = sp.get("ate");
  if (de || ate) where.dataEmissao = { ...(de ? { gte: new Date(`${de}T00:00:00`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59`) } : {}) };
  const q = (sp.get("q") ?? "").trim();
  if (q) where.OR = [{ emitenteNome: { contains: q, mode: "insensitive" } }, { emitenteCnpj: { contains: q.replace(/\D/g, "") || q } }, { chave: { contains: q.replace(/\D/g, "") || q } }];

  const [notas, ef, contagem] = await Promise.all([
    db.documentoFiscalRecebido.findMany({ where, orderBy: [{ dataEmissao: "desc" }], take: 500 }),
    db.empresaFiscal.findUnique({ where: { empresaId }, select: { ambiente: true, tokenProducao: true, tokenHomologacao: true, ultimoNsu: true, manifestacaoAutomatica: true, updatedAt: true } }),
    db.documentoFiscalRecebido.groupBy({ by: ["statusVinculo", "manifestacao", "situacaoSefaz"], where: { empresaId }, _count: true, _sum: { valorTotal: true } }),
  ]);
  // Ligações: fornecedor, pedido e documento(s) de entrada com a mesma chave.
  const [forns, pcs, des] = await Promise.all([
    db.fornecedor.findMany({ where: { id: { in: notas.map((n) => n.fornecedorId).filter((x): x is string => !!x) } }, select: { id: true, razaoSocial: true, nomeFantasia: true } }),
    db.pedidoCompra.findMany({ where: { id: { in: notas.map((n) => n.pedidoCompraId).filter((x): x is string => !!x) } }, select: { id: true, numero: true } }),
    db.conferenciaCompra.findMany({ where: { empresaId, chaveNFe: { in: notas.map((n) => n.chave) } }, select: { id: true, numero: true, chaveNFe: true } }),
  ]);
  const fn = new Map(forns.map((f) => [f.id, f.nomeFantasia || f.razaoSocial]));
  const pn = new Map(pcs.map((p) => [p.id, p.numero]));
  const data = notas.map((n) => {
    const dc = dadosDaChave(n.chave);
    return {
      id: n.id, chave: n.chave, numero: dc?.numero ?? null, serie: dc?.serie ?? null,
      emitenteCnpj: n.emitenteCnpj, emitenteNome: n.emitenteNome, fornecedorId: n.fornecedorId, fornecedorNome: n.fornecedorId ? fn.get(n.fornecedorId) ?? null : null,
      dataEmissao: n.dataEmissao, valorTotal: n.valorTotal != null ? Number(n.valorTotal) : null, situacaoSefaz: n.situacaoSefaz,
      manifestacao: n.manifestacao, statusVinculo: n.statusVinculo, xmlCompleto: n.xmlCompleto, temXml: !!n.xmlUrl, origem: n.origem,
      pedido: n.pedidoCompraId ? { id: n.pedidoCompraId, numero: pn.get(n.pedidoCompraId) ?? "—" } : null,
      entradas: des.filter((d) => d.chaveNFe === n.chave).map((d) => ({ id: d.id, numero: d.numero })),
    };
  });
  const soma = (f: (c: (typeof contagem)[number]) => boolean) => contagem.filter(f).reduce((t, c) => t + c._count, 0);
  const resumo = {
    total: soma(() => true),
    semVinculo: soma((c) => c.statusVinculo === "NOVA" && c.situacaoSefaz !== "CANCELADA"),
    semManifestacao: soma((c) => (c.manifestacao === "PENDENTE" || c.manifestacao === "CIENCIA") && c.situacaoSefaz !== "CANCELADA"),
    canceladas: soma((c) => c.situacaoSefaz === "CANCELADA"),
  };
  const configurado = !!ef && !!(ef.ambiente === "PRODUCAO" ? ef.tokenProducao : ef.tokenHomologacao);
  return NextResponse.json({ data, resumo, config: { configurado, ambiente: ef?.ambiente ?? null, manifestacaoAutomatica: ef?.manifestacaoAutomatica ?? true } });
}
