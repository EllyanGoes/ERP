export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";

// GET /api/fiscal/relatorios/mensal?ano=2026 — resumo gerencial do arquivo
// fiscal por mês de EMISSÃO (fuso de Brasília): entradas (NF-e recebidas,
// por fornecedor), saídas (NF-e emitidas autorizadas, por natureza), fretes
// (CT-e em que a empresa é tomadora). Canceladas ficam de fora dos totais.
type Linha = { mes: number; chave: string; nome: string; qtd: bigint | number; valor: unknown };
const MES_SP = (col: string) => `extract(month from ((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo'))::int`;
const ANO_SP = (col: string) => `extract(year from ((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo'))::int`;

export async function GET(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const ano = Number(req.nextUrl.searchParams.get("ano")) || new Date().getFullYear();

  const [entradas, saidas, fretes, outrosCte, canceladas, anos] = await Promise.all([
    db.$queryRawUnsafe<Linha[]>(`
      SELECT ${MES_SP('"dataEmissao"')} AS mes, "emitenteCnpj" AS chave, max("emitenteNome") AS nome, count(*) AS qtd, coalesce(sum("valorTotal"),0) AS valor
        FROM "DocumentoFiscalRecebido"
       WHERE "empresaId" = $1 AND "tipoDocumento" <> 'CTE' AND coalesce("situacaoSefaz",'') NOT IN ('CANCELADA','CANCELADO')
         AND NOT ('transporte' = ANY("etiquetas")) AND "dataEmissao" IS NOT NULL AND ${ANO_SP('"dataEmissao"')} = $2
       GROUP BY 1, 2`, empresaId, ano),
    db.$queryRawUnsafe<Linha[]>(`
      SELECT ${MES_SP('"dataEmissao"')} AS mes, upper("naturezaOperacao") AS chave, max("naturezaOperacao") AS nome, count(*) AS qtd, coalesce(sum("vTotal"),0) AS valor
        FROM "NotaFiscal"
       WHERE "empresaId" = $1 AND status = 'AUTORIZADA' AND ambiente = 'PRODUCAO' AND ${ANO_SP('"dataEmissao"')} = $2
       GROUP BY 1, 2`, empresaId, ano),
    db.$queryRawUnsafe<Linha[]>(`
      SELECT ${MES_SP('"dataEmissao"')} AS mes, "emitenteCnpj" AS chave, max("emitenteNome") AS nome, count(*) AS qtd, coalesce(sum("valorTotal"),0) AS valor
        FROM "DocumentoFiscalRecebido"
       WHERE "empresaId" = $1 AND "tipoDocumento" = 'CTE' AND coalesce("situacaoSefaz",'') NOT IN ('CANCELADA','CANCELADO')
         AND "dadosCte"->>'papel' LIKE 'Tomador%' AND "dataEmissao" IS NOT NULL AND ${ANO_SP('"dataEmissao"')} = $2
       GROUP BY 1, 2`, empresaId, ano),
    db.$queryRawUnsafe<Linha[]>(`
      SELECT ${MES_SP('"dataEmissao"')} AS mes, coalesce("dadosCte"->>'papel','—') AS chave, max(coalesce("dadosCte"->>'papel','—')) AS nome, count(*) AS qtd, coalesce(sum("valorTotal"),0) AS valor
        FROM "DocumentoFiscalRecebido"
       WHERE "empresaId" = $1 AND "tipoDocumento" = 'CTE' AND coalesce("situacaoSefaz",'') NOT IN ('CANCELADA','CANCELADO')
         AND coalesce("dadosCte"->>'papel','') NOT LIKE 'Tomador%' AND "dataEmissao" IS NOT NULL AND ${ANO_SP('"dataEmissao"')} = $2
       GROUP BY 1, 2`, empresaId, ano),
    db.$queryRawUnsafe<{ mes: number; tipo: string; qtd: bigint }[]>(`
      SELECT ${MES_SP('"dataEmissao"')} AS mes, 'ENTRADA' AS tipo, count(*) AS qtd FROM "DocumentoFiscalRecebido"
       WHERE "empresaId" = $1 AND "tipoDocumento" <> 'CTE' AND "situacaoSefaz" IN ('CANCELADA','CANCELADO') AND "dataEmissao" IS NOT NULL AND ${ANO_SP('"dataEmissao"')} = $2 GROUP BY 1
      UNION ALL
      SELECT ${MES_SP('"dataEmissao"')}, 'SAIDA', count(*) FROM "NotaFiscal"
       WHERE "empresaId" = $1 AND status = 'CANCELADA' AND ambiente = 'PRODUCAO' AND ${ANO_SP('"dataEmissao"')} = $2 GROUP BY 1`, empresaId, ano),
    db.$queryRawUnsafe<{ ano: number }[]>(`
      SELECT DISTINCT ${ANO_SP('"dataEmissao"')} AS ano FROM "DocumentoFiscalRecebido" WHERE "empresaId" = $1 AND "dataEmissao" IS NOT NULL
      UNION SELECT DISTINCT ${ANO_SP('"dataEmissao"')} FROM "NotaFiscal" WHERE "empresaId" = $1 AND ambiente = 'PRODUCAO' ORDER BY 1`, empresaId),
  ]);

  // Agrupa em linhas {chave, nome, valor[12], qtd[12]} ordenadas pelo total.
  const montar = (ls: Linha[]) => {
    const m = new Map<string, { chave: string; nome: string; valor: number[]; qtd: number[] }>();
    for (const l of ls) {
      if (!m.has(l.chave)) m.set(l.chave, { chave: l.chave, nome: l.nome, valor: Array(12).fill(0), qtd: Array(12).fill(0) });
      const r = m.get(l.chave)!;
      r.valor[l.mes - 1] += Number(l.valor); r.qtd[l.mes - 1] += Number(l.qtd);
    }
    return Array.from(m.values()).sort((a, b) => b.valor.reduce((s, v) => s + v, 0) - a.valor.reduce((s, v) => s + v, 0));
  };
  const canc = { entradas: Array(12).fill(0), saidas: Array(12).fill(0) };
  for (const c of canceladas) (c.tipo === "ENTRADA" ? canc.entradas : canc.saidas)[c.mes - 1] += Number(c.qtd);
  return NextResponse.json({
    data: { ano, entradas: montar(entradas), saidas: montar(saidas), fretes: montar(fretes), outrosCte: montar(outrosCte), canceladas: canc, anos: anos.map((a) => a.ano).filter(Boolean) },
  });
}
