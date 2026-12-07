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

/** Dia em que a cobrança do vencimento nasce (meio-dia UTC). */
export function dataGeracao(c: Pick<ContratoComAditivos, "cobrancaDiaEmissao">, venc: Date, antecedenciaPadrao: number): Date {
  const dEm = c.cobrancaDiaEmissao;
  if (!dEm) return new Date(venc.getTime() - antecedenciaPadrao * 86_400_000);
  // Emissão no mesmo mês do vencimento; se o dia de emissão vem depois do
  // vencimento (ex.: emite 25, vence 5), é no mês anterior.
  return dEm <= venc.getUTCDate()
    ? noDia(venc.getUTCFullYear(), venc.getUTCMonth(), dEm)
    : noDia(venc.getUTCFullYear(), venc.getUTCMonth() - 1, dEm);
}

/** Mês de referência da parcela: o do vencimento ou o anterior (cobrança postecipada). */
export function competenciaDe(c: Pick<ContratoComAditivos, "cobrancaCompetencia">, venc: Date): Date {
  const m = c.cobrancaCompetencia === "ANTERIOR" ? venc.getUTCMonth() - 1 : venc.getUTCMonth();
  return new Date(Date.UTC(venc.getUTCFullYear(), m, 1, 12));
}

export const MESES_EXTENSO = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/**
 * Próximas parcelas a cobrar HOJE: vencimento ainda não passou e a data de
 * geração (dia de emissão ou antecedência) já chegou.
 */
export function parcelasACobrar(c: ContratoComAditivos, hojeMeio: Date, antecedenciaPadrao: number): Date[] {
  const ate = new Date(hojeMeio.getTime() + 70 * 86_400_000); // janela folgada; o filtro é a data de geração
  return vencimentosDoContrato(c, hojeMeio, ate).filter((v) => dataGeracao(c, v, antecedenciaPadrao) <= hojeMeio);
}

export type ResumoGeracao = { empresaId: string; gerados: { contrato: string; titulo: string; vencimento: string; erro?: string }[]; avisos: string[] };

export async function gerarCobrancasDeContratos(hoje = new Date(), empresaIds?: string[], contratoIds?: string[]): Promise<ResumoGeracao[]> {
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
    const contratos = await prismaSemEscopo.contrato.findMany({
      where: {
        empresaId, lado: "RECEITA", status: { in: ["VIGENTE", "EM_RENOVACAO"] }, modalidade: "FIXO_MENSAL", cobrancaAutomatica: true,
        ...(contratoIds ? { id: { in: contratoIds } } : {}),
      },
      select: CONTRATO_SELECT,
    });
    for (const c of contratos) {
      if (!c.clienteId) { r.avisos.push(`${c.numero}: contrato sem cliente`); continue; }
      for (const venc of parcelasACobrar(c, hojeMeio, integ.config.diasAntecedencia)) {
        const valor = termosVigentes(c, venc).valor;
        if (!valor || valor <= 0) { r.avisos.push(`${c.numero}: sem valor vigente`); break; }
        const ja = await prismaSemEscopo.contaReceber.findFirst({
          where: { contratoId: c.id, dataVencimento: { gte: new Date(venc.getTime() - 12 * 3600_000), lt: new Date(venc.getTime() + 12 * 3600_000) } },
          select: { id: true },
        });
        if (ja) continue;
        const g = await criarParcela(c, c.clienteId, valor, venc, competenciaDe(c, venc), integ.config.contaBancariaId);
        r.gerados.push({ contrato: c.numero, ...g });
      }
    }
  }
  return resumo;
}

/** Cria o título da parcela (ligado ao contrato) e envia à Asaas com as regras da assinatura. */
async function criarParcela(c: ContratoComAditivos, clienteId: string, valor: number, venc: Date, comp: Date, contaBancariaId: string | null) {
  const competencia = `${MESES_EXTENSO[comp.getUTCMonth()]} de ${comp.getUTCFullYear()}`;
  const numero = generateDocNumber("CR", await proximaSequenciaDaEmpresa(c.empresaId, "CR"));
  const cr = await prismaSemEscopo.contaReceber.create({
    data: {
      empresaId: c.empresaId, numero, clienteId, contratoId: c.id,
      descricao: `${c.titulo} — competência ${competencia}`,
      valorOriginal: valor,
      dataVencimento: venc,
      dataCompetencia: comp,
      dataEmissao: new Date(),
      naturezaFinanceiraId: c.naturezaFinanceiraId,
      centroCustoId: c.centroCustoId,
      contaBancariaId,
      status: "ABERTA",
    },
  });
  await recontabilizarTituloReceber(cr.id).catch((e) => console.error("[asaas] contabilizar:", e));
  const envio = await enviarCobranca(cr.id);
  return { titulo: numero, vencimento: diaIso(venc), ...(envio.ok ? {} : { erro: envio.erro }) };
}

/**
 * Parcela fora do calendário (ex.: mês que ficou para trás, vencimento
 * combinado à parte): vencimento e competência escolhidos na mão. Não duplica
 * competência já cobrada no contrato.
 */
export async function emitirParcelaAvulsa(contratoId: string, venc: Date, comp: Date, valorInformado?: number) {
  const c = await prismaSemEscopo.contrato.findUnique({ where: { id: contratoId }, select: CONTRATO_SELECT });
  if (!c) throw new Error("Assinatura não encontrada.");
  if (!c.clienteId) throw new Error("Assinatura sem cliente.");
  const integ = await integracaoAsaas(c.empresaId);
  if (!integ) throw new Error("A integração Asaas não está ativa nesta empresa.");
  const ja = await prismaSemEscopo.contaReceber.findFirst({
    where: { contratoId: c.id, status: { not: "CANCELADA" }, dataCompetencia: { gte: new Date(Date.UTC(comp.getUTCFullYear(), comp.getUTCMonth(), 1)), lt: new Date(Date.UTC(comp.getUTCFullYear(), comp.getUTCMonth() + 1, 1)) } },
    select: { numero: true },
  });
  if (ja) throw new Error(`A competência ${MESES_EXTENSO[comp.getUTCMonth()]} de ${comp.getUTCFullYear()} já foi cobrada (${ja.numero}).`);
  const valor = valorInformado && valorInformado > 0 ? valorInformado : termosVigentes(c, venc).valor;
  if (!valor || valor <= 0) throw new Error("Assinatura sem valor vigente.");
  return criarParcela(c, c.clienteId, valor, venc, comp, integ.config.contaBancariaId);
}
