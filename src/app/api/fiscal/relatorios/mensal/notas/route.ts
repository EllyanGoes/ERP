export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET ?ano&mes(1-12 ou 0=ano todo)&bloco=entradas|saidas|fretes|outrosCte&chave= — notas da célula (drill-down).
export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const sp = req.nextUrl.searchParams;
  const ano = Number(sp.get("ano")), mes = Number(sp.get("mes") ?? 0), bloco = sp.get("bloco"), chave = sp.get("chave");
  // Limites do período no fuso de Brasília (UTC-3, sem horário de verão).
  const ini = new Date(Date.UTC(ano, mes ? mes - 1 : 0, 1, 3)), fim = new Date(Date.UTC(ano, mes ? mes : 12, 1, 3));
  const periodo = { gte: ini, lt: fim };
  if (bloco === "saidas") {
    const notas = await db.notaFiscal.findMany({
      where: { empresaId, status: "AUTORIZADA", ambiente: "PRODUCAO", dataEmissao: periodo, ...(chave ? { naturezaOperacao: { equals: chave, mode: "insensitive" } } : {}) },
      orderBy: { dataEmissao: "asc" }, select: { id: true, numero: true, serie: true, dataEmissao: true, vTotal: true, destSnapshot: true, naturezaOperacao: true },
    });
    return NextResponse.json({ data: notas.map((n) => ({ id: n.id, numero: String(n.numero), data: n.dataEmissao, valor: Number(n.vTotal), parte: (n.destSnapshot as { nome?: string })?.nome ?? "—", detalhe: n.naturezaOperacao, href: "/fiscal/notas" })) });
  }
  const docs = await db.documentoFiscalRecebido.findMany({
    where: {
      // Situação vazia (XML importado) conta como autorizada — "notIn" sozinho descartaria NULL.
      empresaId, dataEmissao: periodo, AND: [{ OR: [{ situacaoSefaz: null }, { situacaoSefaz: { notIn: ["CANCELADA", "CANCELADO"] } }] }],
      ...(bloco === "entradas" ? { tipoDocumento: { not: "CTE" }, NOT: { etiquetas: { has: "transporte" } } } : { tipoDocumento: "CTE" }),
      ...(bloco === "fretes" ? { dadosCte: { path: ["papel"], string_starts_with: "Tomador" } } : {}),
      ...(chave ? (bloco === "outrosCte" ? { dadosCte: { path: ["papel"], equals: chave } } : { emitenteCnpj: chave }) : {}),
    },
    orderBy: { dataEmissao: "asc" }, select: { id: true, chave: true, dataEmissao: true, valorTotal: true, emitenteNome: true, dadosCte: true, situacaoSefaz: true },
  });
  const lista = bloco === "outrosCte" && !chave ? docs.filter((d) => !String((d.dadosCte as { papel?: string })?.papel ?? "").startsWith("Tomador")) : docs;
  return NextResponse.json({
    data: lista.map((d) => ({ id: d.id, numero: d.chave.slice(25, 34).replace(/^0+/, ""), data: d.dataEmissao, valor: Number(d.valorTotal ?? 0), parte: d.emitenteNome, detalhe: (d.dadosCte as { papel?: string })?.papel ?? null, href: bloco === "entradas" ? "/fiscal/entrada" : "/fiscal/cte" })),
  });
}
