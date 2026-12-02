export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { dadosDaChave } from "@/lib/fiscal/entrada";
import { provedoresConfigurados } from "@/lib/fiscal/provider";

// GET /api/fiscal/entrada?vinculo=NOVA|VINCULADA|IGNORADA|todas&manifestacao=&situacao=&q=&de=&ate=
// Inbox das NF-e recebidas (empresa ativa) + resumo de pendências + estado da configuração.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  const emp = await db.empresa.findUnique({ where: { id: empresaId }, select: { cnpj: true } });
  // Notas da própria empresa (ainda sem XML) não são "recebidas".
  const where: Prisma.DocumentoFiscalRecebidoWhereInput = { empresaId, tipoDocumento: { not: "CTE" }, NOT: { emitenteCnpj: (emp?.cnpj ?? "").replace(/\D/g, "") } };
  if (sp.get("etiqueta")) where.etiquetas = { has: sp.get("etiqueta")! };
  const vinculo = sp.get("vinculo");
  if (vinculo && vinculo !== "todas") where.statusVinculo = vinculo;
  if (sp.get("manifestacao")) where.manifestacao = sp.get("manifestacao")!;
  if (sp.get("situacao")) where.situacaoSefaz = sp.get("situacao")!;
  const de = sp.get("de"), ate = sp.get("ate");
  if (de || ate) where.dataEmissao = { ...(de ? { gte: new Date(`${de}T00:00:00`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59`) } : {}) };
  const q = (sp.get("q") ?? "").trim();
  if (q && sp.get("campo") === "conteudo") {
    // Busca dentro da nota (itens, NCM, CFOP, informações complementares) — cada palavra precisa aparecer.
    const termos = q.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/\s+/).filter(Boolean);
    where.AND = termos.map((t) => ({ conteudoBusca: { contains: t } }));
  } else if (q) where.OR = [{ emitenteNome: { contains: q, mode: "insensitive" } }, { emitenteCnpj: { contains: q.replace(/\D/g, "") || q } }, { chave: { contains: q.replace(/\D/g, "") || q } }];

  const [notas, ef, contagem] = await Promise.all([
    db.documentoFiscalRecebido.findMany({ where, orderBy: [{ dataEmissao: "desc" }], take: 3000 }),
    db.empresaFiscal.findUnique({ where: { empresaId } }),
    db.documentoFiscalRecebido.groupBy({ by: ["statusVinculo", "manifestacao", "situacaoSefaz"], where: { empresaId, tipoDocumento: { not: "CTE" } }, _count: true, _sum: { valorTotal: true } }),
  ]);
  // Ligações: fornecedor, pedido e documento(s) de entrada com a mesma chave.
  const [forns, pcs, des] = await Promise.all([
    db.fornecedor.findMany({ where: { id: { in: notas.map((n) => n.fornecedorId).filter((x): x is string => !!x) } }, select: { id: true, razaoSocial: true, nomeFantasia: true } }),
    db.pedidoCompra.findMany({ where: { id: { in: notas.map((n) => n.pedidoCompraId).filter((x): x is string => !!x) } }, select: { id: true, numero: true, numeroCompra: true } }),
    db.conferenciaCompra.findMany({ where: { empresaId, chaveNFe: { in: notas.map((n) => n.chave) } }, select: { id: true, numero: true, chaveNFe: true } }),
  ]);
  const fn = new Map(forns.map((f) => [f.id, f.nomeFantasia || f.razaoSocial]));
  const pn = new Map(pcs.map((p) => [p.id, p]));
  const data = notas.map((n) => {
    const dc = dadosDaChave(n.chave);
    return {
      id: n.id, chave: n.chave, numero: dc?.numero ?? null, serie: dc?.serie ?? null,
      emitenteCnpj: n.emitenteCnpj, emitenteNome: n.emitenteNome, emitenteUf: n.emitenteUf, fornecedorId: n.fornecedorId, fornecedorNome: n.fornecedorId ? fn.get(n.fornecedorId) ?? null : null,
      dataEmissao: n.dataEmissao, valorTotal: n.valorTotal != null ? Number(n.valorTotal) : null, situacaoSefaz: n.situacaoSefaz,
      etiquetas: n.etiquetas, encontradoFocusEm: n.encontradoFocusEm, encontradoNuvemEm: n.encontradoNuvemEm, xmlProvedor: n.xmlProvedor,
      manifestacao: n.manifestacao, statusVinculo: n.statusVinculo, xmlCompleto: n.xmlCompleto, temXml: !!n.xmlUrl, origem: n.origem,
      pedido: n.pedidoCompraId ? { id: n.pedidoCompraId, numero: pn.get(n.pedidoCompraId)?.numero ?? "—", numeroCompra: pn.get(n.pedidoCompraId)?.numeroCompra ?? null } : null,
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
  const provedores = ef ? provedoresConfigurados(ef) : [];
  // Comparação Focus × Nuvem (período de teste): quem trouxe, quem trouxe sozinho, quem chegou antes.
  let comparacao = null;
  if (provedores.length > 1) {
    const achadas = await db.documentoFiscalRecebido.findMany({ where: { empresaId, origem: "DISTRIBUICAO" }, select: { encontradoFocusEm: true, encontradoNuvemEm: true } });
    const ambos = achadas.filter((a) => a.encontradoFocusEm && a.encontradoNuvemEm);
    comparacao = {
      focus: achadas.filter((a) => a.encontradoFocusEm).length,
      nuvem: achadas.filter((a) => a.encontradoNuvemEm).length,
      soFocus: achadas.filter((a) => a.encontradoFocusEm && !a.encontradoNuvemEm).length,
      soNuvem: achadas.filter((a) => a.encontradoNuvemEm && !a.encontradoFocusEm).length,
      focusAntes: ambos.filter((a) => a.encontradoFocusEm! < a.encontradoNuvemEm!).length,
      nuvemAntes: ambos.filter((a) => a.encontradoNuvemEm! < a.encontradoFocusEm!).length,
    };
  }
  const agg = await db.documentoFiscalRecebido.aggregate({ where, _count: true, _sum: { valorTotal: true } });
  const periodo = { quantidade: agg._count, valor: Number(agg._sum.valorTotal ?? 0) };
  return NextResponse.json({ data, resumo, periodo, comparacao, config: { configurado: provedores.length > 0, provedores, principal: ef?.provedor ?? null, ambiente: ef?.ambiente ?? null, manifestacaoAutomatica: ef?.manifestacaoAutomatica ?? true } });
}
