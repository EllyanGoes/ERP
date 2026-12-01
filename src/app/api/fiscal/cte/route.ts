export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET — CT-e em que a empresa é parte (tomador, remetente, destinatário ou emitente).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  const where: Prisma.DocumentoFiscalRecebidoWhereInput = { empresaId, tipoDocumento: "CTE" };
  const de = sp.get("de"), ate = sp.get("ate");
  if (de || ate) where.dataEmissao = { ...(de ? { gte: new Date(`${de}T00:00:00`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59`) } : {}) };
  if (sp.get("etiqueta")) where.etiquetas = { has: sp.get("etiqueta")! };
  if (sp.get("papel")) where.dadosCte = { path: ["papel"], string_starts_with: sp.get("papel")! };
  const q = (sp.get("q") ?? "").trim();
  if (q && sp.get("campo") === "conteudo") where.AND = q.toUpperCase().split(/\s+/).filter(Boolean).map((t) => ({ conteudoBusca: { contains: t } }));
  else if (q) where.OR = [{ emitenteNome: { contains: q, mode: "insensitive" } }, { emitenteCnpj: { contains: q.replace(/\D/g, "") || q } }, { chave: { contains: q.replace(/\D/g, "") || q } }];
  const [docs, agg, ef] = await Promise.all([
    db.documentoFiscalRecebido.findMany({ where, orderBy: [{ dataEmissao: "desc" }], take: 3000 }),
    db.documentoFiscalRecebido.aggregate({ where, _count: true, _sum: { valorTotal: true } }),
    db.empresaFiscal.findUnique({ where: { empresaId }, select: { id: true } }),
  ]);
  // NF-e transportadas que já estão no arquivo (recebidas ou emitidas).
  const chaves = Array.from(new Set(docs.flatMap((d) => d.chavesReferenciadas)));
  const [rec, emi] = chaves.length ? await Promise.all([
    db.documentoFiscalRecebido.findMany({ where: { empresaId, chave: { in: chaves } }, select: { chave: true } }),
    db.notaFiscal.findMany({ where: { empresaId, chave: { in: chaves } }, select: { chave: true } }),
  ]) : [[], []];
  const noArquivo = new Set([...rec.map((r) => r.chave), ...emi.map((e) => e.chave!)]);
  return NextResponse.json({
    data: docs.map((d) => {
      const c = (d.dadosCte ?? {}) as { papel?: string; numero?: string; serie?: string; rota?: string; modal?: string; tomador?: { nome?: string | null }; produto?: string | null };
      return {
        id: d.id, chave: d.chave, numero: c.numero ?? null, serie: c.serie ?? null, dataEmissao: d.dataEmissao, emitenteNome: d.emitenteNome, emitenteCnpj: d.emitenteCnpj,
        valorTotal: d.valorTotal != null ? Number(d.valorTotal) : null, situacaoSefaz: d.situacaoSefaz, papel: c.papel ?? "—", rota: c.rota ?? null, modal: c.modal ?? null,
        tomador: c.tomador?.nome ?? null, produto: c.produto ?? null, etiquetas: d.etiquetas, temXml: !!d.xmlUrl,
        nfes: d.chavesReferenciadas.map((k) => ({ chave: k, noArquivo: noArquivo.has(k) })),
      };
    }),
    periodo: { quantidade: agg._count, valor: Number(agg._sum.valorTotal ?? 0) },
    configurado: !!ef,
  });
}
