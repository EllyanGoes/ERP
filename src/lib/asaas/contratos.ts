// Cobrança recorrente dos CONTRATOS DE RECEITA via Asaas (decisão do dono
// 07/12: as cobranças nascem dos contratos). Para cada contrato vigente de
// valor fixo periódico, gera a parcela no Contas a Receber (contratoId) N dias
// antes do vencimento e manda a cobrança + NFS-e para a Asaas.
//
// Nunca gera parcela com vencimento no passado (sem cobrança retroativa) e
// nunca duplica: (contratoId, dia de vencimento) já existente — em qualquer
// status, inclusive cancelado — não é refeito.
import { prismaSemEscopo } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { recontabilizarTituloReceber } from "@/lib/contabilidade";
import { generateDocNumber } from "@/lib/utils";
import { CONTRATO_SELECT, termosVigentes, type ContratoComAditivos } from "@/lib/contratos";
import { integracaoAsaas, PROVEDOR_ASAAS } from "./config";
import { enviarCobranca } from "./cobranca";

const MESES = { MENSAL: 1, BIMESTRAL: 2, TRIMESTRAL: 3, SEMESTRAL: 6, ANUAL: 12 } as const;
const diaIso = (d: Date) => d.toISOString().slice(0, 10);

/** Data (meio-dia UTC) no dia `dia` do mês, limitada ao último dia do mês. */
function noDia(ano: number, mes: number, dia: number): Date {
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes, Math.min(dia, ultimo), 12));
}

/** Vencimentos do contrato dentro de [de, ate] (datas meio-dia UTC). */
export function vencimentosDoContrato(c: ContratoComAditivos, de: Date, ate: Date): Date[] {
  const base = c.primeiroVencimento ?? noDia(c.inicio.getUTCFullYear(), c.inicio.getUTCMonth(), c.diaVencimento ?? c.inicio.getUTCDate());
  const dia = c.diaVencimento ?? base.getUTCDate();
  const passo = MESES[termosVigentes(c, de).periodicidade ?? "MENSAL"];
  const out: Date[] = [];
  for (let k = 0; k < 600; k++) {
    const v = noDia(base.getUTCFullYear(), base.getUTCMonth() + k * passo, dia);
    if (v > ate) break;
    const fim = termosVigentes(c, v).fim;
    if (fim && v.getTime() > fim.getTime() + 86_400_000) break;
    if (v >= de) out.push(v);
  }
  return out;
}

export type ResumoGeracao = { empresaId: string; gerados: { contrato: string; titulo: string; vencimento: string; erro?: string }[]; avisos: string[] };

export async function gerarCobrancasDeContratos(hoje = new Date(), empresaIds?: string[]): Promise<ResumoGeracao[]> {
  const integracoes = await prismaSemEscopo.integracaoPagamento.findMany({
    where: { provedor: PROVEDOR_ASAAS, ativo: true, accessToken: { not: null }, ...(empresaIds ? { empresaId: { in: empresaIds } } : {}) },
    select: { empresaId: true },
  });
  const resumo: ResumoGeracao[] = [];
  for (const { empresaId } of integracoes) {
    const integ = await integracaoAsaas(empresaId);
    if (!integ || !integ.config.cobrarContratos) continue;
    const r: ResumoGeracao = { empresaId, gerados: [], avisos: [] };
    resumo.push(r);

    const hojeMeio = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate(), 12));
    const ate = new Date(hojeMeio.getTime() + integ.config.diasAntecedencia * 86_400_000);
    const contratos = await prismaSemEscopo.contrato.findMany({
      where: { empresaId, lado: "RECEITA", status: { in: ["VIGENTE", "EM_RENOVACAO"] }, modalidade: "FIXO_MENSAL" },
      select: CONTRATO_SELECT,
    });
    for (const c of contratos) {
      if (!c.clienteId) { r.avisos.push(`${c.numero}: contrato sem cliente`); continue; }
      for (const venc of vencimentosDoContrato(c, hojeMeio, ate)) {
        const valor = termosVigentes(c, venc).valor;
        if (!valor || valor <= 0) { r.avisos.push(`${c.numero}: sem valor vigente`); break; }
        const ja = await prismaSemEscopo.contaReceber.findFirst({
          where: { contratoId: c.id, dataVencimento: { gte: new Date(venc.getTime() - 12 * 3600_000), lt: new Date(venc.getTime() + 12 * 3600_000) } },
          select: { id: true },
        });
        if (ja) continue;
        const competencia = `${String(venc.getUTCMonth() + 1).padStart(2, "0")}/${venc.getUTCFullYear()}`;
        const numero = generateDocNumber("CR", await proximaSequenciaDaEmpresa(empresaId, "CR"));
        const cr = await prismaSemEscopo.contaReceber.create({
          data: {
            empresaId, numero, clienteId: c.clienteId, contratoId: c.id,
            descricao: `${c.numero} ${c.titulo} — competência ${competencia}`,
            valorOriginal: valor,
            dataVencimento: venc,
            dataCompetencia: new Date(Date.UTC(venc.getUTCFullYear(), venc.getUTCMonth(), 1, 12)),
            dataEmissao: new Date(),
            naturezaFinanceiraId: c.naturezaFinanceiraId,
            centroCustoId: c.centroCustoId,
            contaBancariaId: integ.config.contaBancariaId,
            status: "ABERTA",
          },
        });
        await recontabilizarTituloReceber(cr.id).catch((e) => console.error("[asaas] contabilizar:", e));
        const envio = await enviarCobranca(cr.id);
        r.gerados.push({ contrato: c.numero, titulo: numero, vencimento: diaIso(venc), ...(envio.ok ? {} : { erro: envio.erro }) });
      }
    }
  }
  return resumo;
}
