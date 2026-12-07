// Assinaturas = contratos de RECEITA de valor fixo periódico (SaaS, manutenção),
// vistos pelo ângulo da cobrança recorrente (Asaas). Motor da cobrança em
// lib/asaas/contratos.ts; aqui só a leitura/resumo para a tela.
import { prismaSemEscopo } from "@/lib/prisma";
import { CONTRATO_SELECT, termosVigentes, type ContratoComAditivos } from "@/lib/contratos";
import { vencimentosDoContrato, dataGeracao, competenciaDe, MESES_EXTENSO } from "@/lib/asaas/contratos";
import { integracaoAsaas } from "@/lib/asaas/config";

export const FORMAS_ASSINATURA = ["BOLETO", "PIX", "UNDEFINED"] as const;
const MESES_CICLO = { MENSAL: 1, BIMESTRAL: 2, TRIMESTRAL: 3, SEMESTRAL: 6, ANUAL: 12 } as const;

export function camposAssinatura(b: Record<string, unknown>) {
  const int = (v: unknown, min: number, max: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  const out: Record<string, unknown> = {};
  if (typeof b.titulo === "string") out.titulo = b.titulo.trim();
  if (b.diaVencimento !== undefined) out.diaVencimento = int(b.diaVencimento, 1, 31);
  if (b.cobrancaDiaEmissao !== undefined) out.cobrancaDiaEmissao = b.cobrancaDiaEmissao === null || b.cobrancaDiaEmissao === "" ? null : int(b.cobrancaDiaEmissao, 1, 31);
  if (b.cobrancaForma !== undefined) out.cobrancaForma = FORMAS_ASSINATURA.includes(b.cobrancaForma as never) ? b.cobrancaForma : "BOLETO";
  if (b.cobrancaCompetencia !== undefined) out.cobrancaCompetencia = b.cobrancaCompetencia === "ANTERIOR" ? "ANTERIOR" : "ATUAL";
  if (b.cobrancaDescricaoNfse !== undefined) out.cobrancaDescricaoNfse = typeof b.cobrancaDescricaoNfse === "string" && b.cobrancaDescricaoNfse.trim() ? b.cobrancaDescricaoNfse.trim() : null;
  if (b.cobrancaServicoNfse !== undefined) out.cobrancaServicoNfse = typeof b.cobrancaServicoNfse === "string" && b.cobrancaServicoNfse ? b.cobrancaServicoNfse : null;
  if (b.cobrancaEmitirNfse !== undefined) out.cobrancaEmitirNfse = !!b.cobrancaEmitirNfse;
  if (b.cobrancaAutomatica !== undefined) out.cobrancaAutomatica = !!b.cobrancaAutomatica;
  if (b.centroCustoId !== undefined) out.centroCustoId = b.centroCustoId ? String(b.centroCustoId) : null;
  if (b.naturezaFinanceiraId !== undefined) out.naturezaFinanceiraId = b.naturezaFinanceiraId ? String(b.naturezaFinanceiraId) : null;
  return out;
}

const SELECT_ASSINATURA = {
  ...CONTRATO_SELECT,
  cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, email: true, emailsCobranca: true } },
} as const;

export async function listarAssinaturas(empresaIds: string[], hoje = new Date()) {
  const contratos = await prismaSemEscopo.contrato.findMany({
    where: { empresaId: { in: empresaIds }, lado: "RECEITA", modalidade: "FIXO_MENSAL", status: { not: "MINUTA" } },
    select: SELECT_ASSINATURA,
    orderBy: [{ status: "asc" }, { titulo: "asc" }],
  });
  const ids = contratos.map((c) => c.id);
  const titulos = await prismaSemEscopo.contaReceber.findMany({
    where: { contratoId: { in: ids } },
    select: {
      id: true, contratoId: true, numero: true, status: true, valorOriginal: true, valorPago: true, dataVencimento: true, dataCompetencia: true,
      cobrancaAsaas: { select: { status: true, nfseStatus: true, nfseNumero: true, linkFatura: true, linkBoleto: true, nfsePdfUrl: true } },
    },
    orderBy: { dataVencimento: "desc" },
  });
  const antecedencia = new Map<string, number>();
  for (const e of Array.from(new Set(contratos.map((c) => c.empresaId)))) {
    antecedencia.set(e, (await integracaoAsaas(e, false))?.config.diasAntecedencia ?? 10);
  }
  const hojeMeio = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate(), 12));
  const ehHoje = (d: Date) => d.getTime() >= hojeMeio.getTime() - 12 * 3600_000 && d.getTime() < hojeMeio.getTime() + 12 * 3600_000;

  return contratos.map((c) => {
    const t = termosVigentes(c as unknown as ContratoComAditivos, hoje);
    const doContrato = titulos.filter((x) => x.contratoId === c.id);
    const geradas = new Set(doContrato.map((x) => x.dataVencimento?.toISOString().slice(0, 10)));
    const ativa = c.status === "VIGENTE" || c.status === "EM_RENOVACAO";
    // Próxima: 1º vencimento ≥ hoje que ainda não virou título.
    const prox = ativa
      ? vencimentosDoContrato(c as unknown as ContratoComAditivos, hojeMeio, new Date(hojeMeio.getTime() + 400 * 86_400_000))
          .find((v) => !geradas.has(v.toISOString().slice(0, 10)))
      : undefined;
    const ger = prox ? dataGeracao(c, prox, antecedencia.get(c.empresaId) ?? 10) : null;
    const comp = prox ? competenciaDe(c, prox) : null;
    const ultima = doContrato[0] ?? null;
    const recebido = doContrato.reduce((s, x) => s + Number(x.valorPago), 0);
    const emAberto = doContrato.filter((x) => x.status !== "PAGA" && x.status !== "CANCELADA").reduce((s, x) => s + Number(x.valorOriginal) - Number(x.valorPago), 0);
    const meses = MESES_CICLO[t.periodicidade ?? "MENSAL"];
    return {
      id: c.id, empresaId: c.empresaId, numero: c.numero, titulo: c.titulo, status: c.status,
      cliente: c.cliente ? { id: c.cliente.id, nome: c.cliente.nomeFantasia || c.cliente.razaoSocial, razaoSocial: c.cliente.razaoSocial, email: c.cliente.email, emailsCobranca: c.cliente.emailsCobranca, cpfCnpj: c.cliente.cpfCnpj } : null,
      valor: t.valor ?? 0, periodicidade: t.periodicidade ?? "MENSAL", valorMensal: (t.valor ?? 0) / meses,
      inicio: c.inicio, fim: t.fim,
      diaVencimento: c.diaVencimento, cobrancaDiaEmissao: c.cobrancaDiaEmissao, cobrancaForma: c.cobrancaForma ?? "UNDEFINED",
      cobrancaCompetencia: c.cobrancaCompetencia ?? "ATUAL", cobrancaDescricaoNfse: c.cobrancaDescricaoNfse, cobrancaEmitirNfse: c.cobrancaEmitirNfse, cobrancaServicoNfse: c.cobrancaServicoNfse,
      cobrancaAutomatica: c.cobrancaAutomatica, centroCustoId: c.centroCustoId, naturezaFinanceiraId: c.naturezaFinanceiraId,
      proxima: prox && ger && comp ? {
        vencimento: prox, geracao: ger, competencia: `${MESES_EXTENSO[comp.getUTCMonth()]} de ${comp.getUTCFullYear()}`,
        geraHoje: ger <= hojeMeio || ehHoje(ger),
      } : null,
      ultima: ultima ? {
        id: ultima.id, numero: ultima.numero, status: ultima.status, vencimento: ultima.dataVencimento, valor: Number(ultima.valorOriginal),
        cobranca: ultima.cobrancaAsaas?.status ?? null, nfse: ultima.cobrancaAsaas?.nfseStatus ?? null, nfseNumero: ultima.cobrancaAsaas?.nfseNumero ?? null,
      } : null,
      historico: doContrato.map((x) => ({
        id: x.id, numero: x.numero, status: x.status, vencimento: x.dataVencimento, competencia: x.dataCompetencia,
        valor: Number(x.valorOriginal), pago: Number(x.valorPago),
        cobranca: x.cobrancaAsaas?.status ?? null, nfse: x.cobrancaAsaas?.nfseStatus ?? null, nfseNumero: x.cobrancaAsaas?.nfseNumero ?? null,
        linkFatura: x.cobrancaAsaas?.linkFatura ?? null, linkBoleto: x.cobrancaAsaas?.linkBoleto ?? null, nfsePdfUrl: x.cobrancaAsaas?.nfsePdfUrl ?? null,
      })),
      totais: { cobrancas: doContrato.length, recebido, emAberto },
    };
  });
}
