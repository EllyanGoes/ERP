/**
 * Conciliação do PASSIVO: Dexion (contador) → Contas a Pagar do ERP — Tramontin, 03/12/2026.
 *
 * Pedido do dono: "o que consta no Dexion precisa constar no ERP", conta a conta.
 * Cada conta do passivo do Dexion (empresa 217, exercício 2026) com saldo CREDOR
 * que não está (ou está a menos) em aberto no ERP vira UM título, sem vencimento,
 * pelo valor que falta. Planilha da análise: Downloads/"Passivo Dexion x Contas
 * a Pagar ERP - Tramontin - 2026-12-03.xlsx".
 *
 * Decisões do dono (03/12/2026):
 *  - contrapartida = AJUSTE DE SALDO (não DRE): título semProvisao=true + lançamento
 *    por título D 2.3.3 Saldos de Abertura / C passivo do credor (origem MANUAL
 *    conciliacao-dexion#<conta>) — mesmo modelo do import de 23/07;
 *  - todos os grupos que são título (fornecedores, insumos, permutas, impostos,
 *    trabalhistas, empréstimos, ICMS LP, parcelamentos); fora: provisões de
 *    férias/13º, cartão Elck (conta de cartão), vendas a entregar, PL e contas
 *    com saldo DEVEDOR (adiantamentos);
 *  - contas em que o ERP tem MAIS que o Dexion ficam como estão (só listadas).
 *
 * Linhas no corpo da chamada (fora do git: nomes de pessoas e valores).
 * Idempotente: tag [conciliacao-dexion-2026-12 #<conta>] em observacoes.
 * Roda no app (rota admin descartável), em lotes por `budgetMs`.
 */
import { prismaSemEscopo } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { generateSimpleDocNumber } from "@/lib/utils";
import { contaDoFornecedor, registrarLancamento } from "@/lib/contabilidade";
import {
  garantirContasFolha,
  garantirContaSaldoAbertura,
  garantirContaContabilFornecedor,
  garantirContaColaboradorNaEmpresa,
} from "@/lib/conta-contabil";

const EMPRESA = "emp_tramontin";
const TAG = "conciliacao-dexion-2026-12";
const CRIADO_POR = "Conciliação Dexion (passivo)";
const DATA = new Date("2026-12-03T12:00:00");

export type LinhaConciliacaoDexion = {
  chave: string; // conta do Dexion
  tipo: "F" | "C" | "P"; // fornecedor | colaborador | passivo sem vínculo
  desc: string;
  valor: number;
  fornecedorId?: string;
  nome?: string; // fornecedor a criar / colaborador a procurar
  passivo?: "IMP" | "FGTS" | "INSS" | "OUTROS" | "FIN" | "TRIBLP";
  natureza?: string; // código da natureza (gerencial)
};

// As linhas (conta, credor, valor) NÃO ficam no código — têm nomes de pessoas
// e valores: vêm no corpo da chamada, geradas da planilha da conciliação.

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase().replace(/\s+/g, " ");

export type ResultadoConciliacaoDexion = {
  dry: boolean; criados: number; pulados: number; restantes: number; total: number;
  fornecedoresCriados: string[]; colaboradoresSemMatch: string[]; log: string[];
};

export async function executarConciliacaoPassivoDexion(
  LINHAS: LinhaConciliacaoDexion[],
  opts: { dry?: boolean; budgetMs?: number } = {},
): Promise<ResultadoConciliacaoDexion> {
  const dry = opts.dry === true;
  const budgetMs = opts.budgetMs ?? Number.POSITIVE_INFINITY;
  const t0 = Date.now();
  const log: string[] = [];

  const existentes = await prismaSemEscopo.contaPagar.findMany({
    where: { empresaId: EMPRESA, observacoes: { contains: `[${TAG}` } }, select: { observacoes: true },
  });
  const feitas = new Set(existentes.map((e) => e.observacoes?.match(/#([\d.]+)\]/)?.[1]).filter(Boolean) as string[]);

  // Contas de passivo (sem vínculo) e de abertura.
  const contaPorCodigo = async (codigo: string) =>
    (await prismaSemEscopo.contaContabil.findFirst({ where: { empresaId: EMPRESA, codigo }, select: { id: true } }))?.id ?? null;
  const contaPorNome = async (paiCodigo: string, nome: string) => {
    const pai = await prismaSemEscopo.contaContabil.findFirst({ where: { empresaId: EMPRESA, codigo: paiCodigo }, select: { id: true } });
    if (!pai) return null;
    return (await prismaSemEscopo.contaContabil.findFirst({ where: { empresaId: EMPRESA, paiId: pai.id, nome }, select: { id: true } }))?.id ?? null;
  };
  const folha = dry ? null : await garantirContasFolha(EMPRESA);
  const passivos: Record<NonNullable<LinhaConciliacaoDexion["passivo"]>, string | null> = {
    IMP: await contaPorNome("2.1.5", "Impostos a Recolher"),
    FGTS: folha?.fgtsId ?? (await contaPorNome("2.1.5", "FGTS a Recolher")),
    INSS: await contaPorNome("2.1.5", "INSS a Recolher"),
    OUTROS: folha?.outrosId ?? (await contaPorCodigo("2.1.8")),
    FIN: await contaPorCodigo("2.1.3.0001"),
    TRIBLP: await contaPorCodigo("2.2.2"),
  };
  for (const [k, v] of Object.entries(passivos)) if (!v) throw new Error(`Conta de passivo ${k} não encontrada na Tramontin`);
  const abertura = dry ? await contaPorCodigo("2.3.3") : (await garantirContaSaldoAbertura(EMPRESA))?.id ?? null;
  if (!abertura) throw new Error("Conta 2.3.3 Saldos de Abertura não encontrada");

  const naturezas = new Map(
    (await prismaSemEscopo.naturezaFinanceira.findMany({ where: { empresaId: EMPRESA, ativo: true, codigo: { not: null } }, select: { id: true, codigo: true } }))
      .map((n) => [n.codigo!, n.id]),
  );

  // Fornecedor: reusa só com nome IDÊNTICO (normalizado); senão cria.
  const fornecedores = await prismaSemEscopo.fornecedor.findMany({ select: { id: true, razaoSocial: true, nomeFantasia: true } });
  const fornPorNome = new Map<string, string>();
  for (const f of fornecedores) {
    fornPorNome.set(norm(f.razaoSocial), f.id);
    if (f.nomeFantasia) fornPorNome.set(norm(f.nomeFantasia), f.id);
  }
  const fornecedoresCriados: string[] = [];
  async function fornecedor(nome: string): Promise<string | null> {
    const hit = fornPorNome.get(norm(nome));
    if (hit) return hit;
    if (dry) { fornecedoresCriados.push(nome); return null; }
    const criado = await prismaSemEscopo.fornecedor.create({ data: { razaoSocial: nome, criadoPor: CRIADO_POR }, select: { id: true } });
    await garantirContaContabilFornecedor(criado.id).catch(() => null);
    fornPorNome.set(norm(nome), criado.id);
    fornecedoresCriados.push(nome);
    return criado.id;
  }
  const colaboradores = await prismaSemEscopo.colaborador.findMany({ select: { id: true, nome: true } });
  const colabSemMatch: string[] = [];

  let criados = 0, pulados = 0, restantes = 0, total = 0;
  for (const l of LINHAS) {
    if (feitas.has(l.chave)) { pulados++; continue; }
    if (!dry && Date.now() - t0 > budgetMs) { restantes++; continue; }

    let fornecedorId: string | null = null;
    let beneficiarioTipo: string | null = null;
    let beneficiarioId: string | null = null;
    let contaPassivoId: string | null = null;
    if (l.tipo === "F") {
      fornecedorId = l.fornecedorId ?? (await fornecedor(l.nome!));
      beneficiarioTipo = "FORNECEDOR";
    } else if (l.tipo === "C") {
      const c = colaboradores.find((x) => norm(x.nome) === norm(l.nome!));
      if (c) { beneficiarioTipo = "COLABORADOR"; beneficiarioId = c.id; }
      else { colabSemMatch.push(l.nome!); contaPassivoId = passivos.OUTROS; }
    } else {
      contaPassivoId = passivos[l.passivo!];
    }
    total += l.valor;
    if (dry) { criados++; continue; }

    // Passivo que a baixa vai debitar = o que a abertura credita.
    let contaCredito: string | null = contaPassivoId;
    if (fornecedorId) {
      await garantirContaContabilFornecedor(fornecedorId).catch(() => null);
      contaCredito = (await contaDoFornecedor(EMPRESA, fornecedorId))?.id ?? null;
    } else if (beneficiarioId) {
      contaCredito = (await garantirContaColaboradorNaEmpresa(EMPRESA, beneficiarioId))?.id ?? null;
    }
    if (!contaCredito) { log.push(`! sem conta de passivo: ${l.chave} ${l.desc}`); continue; }

    const numero = generateSimpleDocNumber("CP", await proximaSequenciaDaEmpresa(EMPRESA, "CP"));
    const cp = await prismaSemEscopo.contaPagar.create({
      data: {
        empresaId: EMPRESA, numero, descricao: l.desc, categoria: "Conciliação Dexion",
        fornecedorId, beneficiarioTipo, beneficiarioId, contaPassivoId,
        naturezaFinanceiraId: l.natureza ? naturezas.get(l.natureza) ?? null : null,
        semProvisao: true, valorOriginal: l.valor,
        dataVencimento: null, dataCompetencia: DATA, status: "ABERTA",
        observacoes: `Saldo do passivo no Dexion (conta ${l.chave}) sem título no ERP — conciliação de 03/12/2026, contrapartida em ajuste de saldo (2.3.3). [${TAG} #${l.chave}]`,
        criadoPor: CRIADO_POR,
      },
      select: { id: true, numero: true },
    });
    await registrarLancamento({
      empresaId: EMPRESA, data: DATA,
      historico: `Ajuste de saldo (conciliação Dexion ${l.chave}) — ${l.desc} (${cp.numero})`,
      origemTipo: "MANUAL", origemId: `conciliacao-dexion#${l.chave}`, criadoPor: CRIADO_POR,
      partidas: [
        { contaId: abertura, tipo: "DEBITO", valor: l.valor },
        { contaId: contaCredito, tipo: "CREDITO", valor: l.valor, ...(fornecedorId ? { fornecedorId } : {}) },
      ],
    });
    criados++;
  }
  return {
    dry, criados, pulados, restantes, total: Math.round(total * 100) / 100,
    fornecedoresCriados, colaboradoresSemMatch: colabSemMatch, log,
  };
}
