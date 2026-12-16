import { prismaSemEscopo } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import type { EstadoWIP } from "@prisma/client";
import { decimalToNumber, generateDocNumber } from "@/lib/utils";
import { detalheItens, detalheComodato } from "@/lib/detalhe-itens";
import { contaCaixaIdDaEmpresa } from "@/lib/empresa";
import { valoresEstoqueDaEmpresa } from "@/lib/valor-estoque";
import { aplicarCmpmEmpresa } from "@/lib/custo-empresa";
import { rotearDestinoRequisicao, type DestinoConsumo } from "@/lib/pcp/rotear-requisicao";
import { DIAS_TRABALHADOS_DEFAULT } from "@/lib/pcp/custeio-cif";
import { garantirContaLocalNaEmpresa, garantirContasSistemaEstoque, garantirContasImobilizado, garantirContaImobilizadoEmAndamento, garantirContaResultadoAcumulado, garantirContaCmv, garantirContaCpv, garantirContaReceitaFallback, garantirContaDespesaFallback, garantirContaMaterialEntregar, garantirContaMaterialEntregarCliente, garantirContaDescontoConcedido, garantirContaSaldoAbertura, contaEstoquePrincipal, garantirContaClienteReceber, garantirContaColaboradorNaEmpresa, garantirContaJurosMultasAtivos, garantirContaJurosMultasPassivos, garantirContaDescontosObtidos, garantirContaImpostosRetidos, garantirContaContabilNatureza, garantirContaDevolucaoVendas, garantirContaCreditosClientes, garantirContaFretesSobreCompras, garantirContaContabilBanco, garantirContaAdiantamentoFornecedor, garantirContaImobilizadoBem, garantirContaPerdaBaixaImobilizado, contaDepositosJudiciais } from "@/lib/conta-contabil";
import { encargosConferencia } from "@/lib/pedido-compra-de";

// Motor de lançamentos contábeis (partidas dobradas). Opera cross-empresa com
// empresaId explícito (cada empresa tem seu próprio plano de contas).

export type TipoPartidaIn = "DEBITO" | "CREDITO";
export type OrigemIn =
  | "VENDA" | "RECEBIMENTO" | "COMPRA" | "PAGAMENTO"
  | "ESTOQUE_ENTRADA" | "ESTOQUE_SAIDA"
  | "ESTOQUE_PRODUCAO" | "ESTOQUE_CONSUMO" | "ESTOQUE_AJUSTE" | "ESTOQUE_TRANSFERENCIA"
  | "DEPRECIACAO" | "ENCERRAMENTO" | "RECEITA_ENTREGA"
  | "FOLHA_PAGAMENTO" | "COMPENSACAO_AJUSTE" | "BAIXA_IMOBILIZADO" | "DIARIA"
  | "DEVOLUCAO" | "TRANSFERENCIA_CAIXA" | "MANUAL" | "ESTORNO"
  | "PROCESSO_DEPOSITO" | "CREDITO_CLIENTE";

export type PartidaIn = {
  contaId: string;
  tipo: TipoPartidaIn;
  valor: number;
  clienteId?: string | null;
  fornecedorId?: string | null;
  // Dimensões de custeio (não são contas): estágio do WIP e natureza (ex.: CIF).
  estagio?: EstadoWIP | null;
  naturezaId?: string | null;
};

export type LancamentoIn = {
  empresaId: string;
  data: Date;
  historico: string;
  origemTipo: OrigemIn;
  origemId?: string | null;
  criadoPor?: string | null;
  partidas: PartidaIn[];
};

const EPS = 0.005; // tolerância de centavos no balanceamento
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Lançamento recusado por cair em exercício já encerrado. */
export class PeriodoFechadoError extends Error {
  constructor(public ate: Date) {
    super(`Período contábil encerrado até ${ate.toISOString().slice(0, 10)} — lançamento bloqueado`);
    this.name = "PeriodoFechadoError";
  }
}

// Cache curtíssimo do "fechado até" por empresa. Durante um reprocesso em massa,
// registrarLancamento chama isto a CADA lançamento (milhares de vezes) — sem o
// cache seria 1 query por lançamento. TTL baixo mantém a correção: fechar/reabrir
// um exercício é ação deliberada e o cache expira em segundos.
const _fechadoCache = new Map<string, { at: number; val: Date | null }>();
const FECHADO_TTL_MS = 15_000;
/** Limpa o cache do exercício fechado (chamar ao fechar/reabrir um período). */
export function limparCacheExercicioFechado(empresaId?: string) {
  if (empresaId) _fechadoCache.delete(empresaId);
  else _fechadoCache.clear();
}

/** Maior data de fim de exercício FECHADO da empresa (ou null). */
export async function exercicioFechadoAte(empresaId: string): Promise<Date | null> {
  const cached = _fechadoCache.get(empresaId);
  if (cached && Date.now() - cached.at < FECHADO_TTL_MS) return cached.val;
  const f = await prismaSemEscopo.fechamentoContabil.findFirst({
    where: { empresaId, status: "FECHADO" },
    orderBy: { dataFim: "desc" },
    select: { dataFim: true },
  });
  const val = f?.dataFim ?? null;
  _fechadoCache.set(empresaId, { at: Date.now(), val });
  return val;
}

// ── Resolvers de conta (por empresa) ─────────────────────────────────────────
export async function contaPorCodigo(empresaId: string, codigo: string) {
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, codigo }, select: { id: true } });
}
export async function contaDoCliente(empresaId: string, clienteId: string) {
  // 1.1.2.x (Clientes a Receber). O mesmo clienteId também identifica Material a
  // Entregar (2.1.2.x, PASSIVO) e Bens a Entregar (1.1.4.x, ATIVO) — desambigua
  // pelo código, não pelo grupo (Clientes e Bens são ambos ATIVO).
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, clienteId, codigo: { startsWith: "1.1.2." } }, select: { id: true } });
}
export async function contaDoFornecedor(empresaId: string, fornecedorId: string) {
  // Só o PASSIVO do fornecedor (2.1.1.x). O mesmo fornecedorId também marca a
  // analítica de "Adiantamento a Fornecedores" (ativo 1.1.7.x) — o prefixo "2."
  // garante que a dívida a pagar nunca caia no adiantamento.
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, fornecedorId, codigo: { startsWith: "2." } }, select: { id: true } });
}
/** Conta analítica de "Adiantamento a Fornecedores" (ativo 1.1.7.x) de um fornecedor. */
export async function contaAdiantamentoDoFornecedor(empresaId: string, fornecedorId: string) {
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, fornecedorId, codigo: { startsWith: "1.1.7." } }, select: { id: true } });
}
export async function contaDoLocal(empresaId: string, localEstoqueId: string) {
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, localEstoqueId }, select: { id: true } });
}
export async function contaDaNatureza(empresaId: string, naturezaFinanceiraId: string) {
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, naturezaFinanceiraId }, select: { id: true } });
}
// Contrapartida patrimonial da natureza: ATIVO (a receber) p/ ENTRADA, PASSIVO
// (a pagar) p/ SAIDA. Definida no cadastro da natureza (contaContrapartidaId).
export async function contaContrapartidaDaNatureza(empresaId: string, naturezaFinanceiraId: string) {
  const nat = await prismaSemEscopo.naturezaFinanceira.findFirst({ where: { id: naturezaFinanceiraId, empresaId }, select: { contaContrapartidaId: true } });
  if (!nat?.contaContrapartidaId) return null;
  // Nunca lança em conta SINTÉTICA: quando a contrapartida cadastrada é a
  // sintética de um grupo com analítica por beneficiário (Clientes a Receber,
  // Fornecedores, Salários a Pagar), ela é só a "categoria" — a analítica real é
  // resolvida ANTES pelo beneficiário (contaCli/contaForn/contaColab). Aqui só
  // serve como contrapartida direta se for uma analítica que aceita lançamento.
  const conta = await prismaSemEscopo.contaContabil.findUnique({
    where: { id: nat.contaContrapartidaId }, select: { id: true, tipo: true, aceitaLancamento: true },
  });
  if (!conta || conta.tipo === "SINTETICA" || !conta.aceitaLancamento) return null;
  return { id: conta.id };
}
export async function contaDoBanco(empresaId: string, contaBancariaId: string) {
  return prismaSemEscopo.contaContabil.findFirst({ where: { empresaId, contaBancariaId }, select: { id: true } });
}
// Conta contábil da TRANSITÓRIA de compensação (Encontro de Contas): contrapartida
// do reclass do título-resíduo (modo "nova parcela"). Nula se a empresa ainda não
// tem a conta de compensação semeada.
export async function contaContabilCompensacao(empresaId: string) {
  const cb = await prismaSemEscopo.contaBancaria.findFirst({ where: { empresaId, compensacao: true }, select: { id: true } });
  if (!cb) return null;
  return contaDoBanco(empresaId, cb.id);
}

/**
 * Contabiliza (idempotente) o AJUSTE (juros/multa/desconto/acréscimo) de um item de
 * compensação (Encontro de Contas). O principal já passa pela transitória via a
 * baixa normal; aqui só a parte de ajuste, também pela transitória, contra o
 * resultado financeiro — assim a transitória fecha no valor EFETIVO do título:
 *   A receber: juros/multa/acréscimo → D transitória / C Juros e Multas Ativos;
 *              desconto              → D (-) Descontos Concedidos / C transitória.
 *   A pagar:   juros/multa/acréscimo → D Juros e Multas Passivos / C transitória;
 *              desconto              → D transitória / C Descontos Obtidos.
 * Key de idempotência: origemTipo COMPENSACAO_AJUSTE + origemId = compensacaoItem.id.
 */
export async function contabilizarAjusteCompensacaoItem(itemId: string) {
  const item = await prismaSemEscopo.compensacaoItem.findUnique({
    where: { id: itemId },
    select: { id: true, tipo: true, juros: true, multa: true, desconto: true, acrescimo: true, compensacao: { select: { empresaId: true, numero: true, data: true } } },
  });
  if (!item?.compensacao) return;
  const empresaId = item.compensacao.empresaId;
  const positivo = Math.round((decimalToNumber(item.juros) + decimalToNumber(item.multa) + decimalToNumber(item.acrescimo)) * 100) / 100;
  const desconto = Math.round(decimalToNumber(item.desconto) * 100) / 100;
  if (positivo <= 0.005 && desconto <= 0.005) return;

  const contaComp = await contaContabilCompensacao(empresaId);
  if (!contaComp) return;
  const partidas: PartidaIn[] = [];

  if (item.tipo === "RECEBER") {
    if (positivo > 0.005) {
      const conta = await garantirContaJurosMultasAtivos(empresaId);
      if (conta) { partidas.push({ contaId: contaComp.id, tipo: "DEBITO", valor: positivo }); partidas.push({ contaId: conta.id, tipo: "CREDITO", valor: positivo }); }
    }
    if (desconto > 0.005) {
      const conta = await garantirContaDescontoConcedido(empresaId);
      if (conta) { partidas.push({ contaId: conta.id, tipo: "DEBITO", valor: desconto }); partidas.push({ contaId: contaComp.id, tipo: "CREDITO", valor: desconto }); }
    }
  } else {
    if (positivo > 0.005) {
      const conta = await garantirContaJurosMultasPassivos(empresaId);
      if (conta) { partidas.push({ contaId: conta.id, tipo: "DEBITO", valor: positivo }); partidas.push({ contaId: contaComp.id, tipo: "CREDITO", valor: positivo }); }
    }
    if (desconto > 0.005) {
      const conta = await garantirContaDescontosObtidos(empresaId);
      if (conta) { partidas.push({ contaId: contaComp.id, tipo: "DEBITO", valor: desconto }); partidas.push({ contaId: conta.id, tipo: "CREDITO", valor: desconto }); }
    }
  }
  if (partidas.length < 2) return;
  await registrarLancamento({
    empresaId, data: item.compensacao.data ?? new Date(),
    historico: `Ajuste compensação ${item.compensacao.numero}`, origemTipo: "COMPENSACAO_AJUSTE", origemId: item.id,
    partidas,
  });
}

// detalheItens vive em @/lib/detalhe-itens (reusado nas descrições dos títulos).

// Agrupa movimentações por item (soma a quantidade, mantém o valor unitário e a
// descrição) e devolve o detalhe "qtd× produto × R$ unit" — usado no histórico
// de Entrada de estoque (DE) e Requisição (RM) p/ identificar o que foi movido.
function agruparItensParaDetalhe(
  movs: { itemId: string; quantidade: unknown; valorUnitario?: unknown; item?: { descricao?: string | null } | null }[],
): string {
  const porItem = new Map<string, { quantidade: number; precoUnitario: number | null; item: { descricao: string | null } }>();
  for (const m of movs) {
    const q = decimalToNumber(m.quantidade);
    const cur = porItem.get(m.itemId);
    if (cur) cur.quantidade += q;
    else porItem.set(m.itemId, {
      quantidade: q,
      precoUnitario: m.valorUnitario != null ? decimalToNumber(m.valorUnitario) : null,
      item: { descricao: m.item?.descricao ?? null },
    });
  }
  return detalheItens(Array.from(porItem.values()));
}

// Compara as partidas persistidas com as recalculadas (multiset por
// conta/tipo/valor/cliente/fornecedor) para decidir se há mudança a re-sincronizar.
function mesmasPartidas(
  persistidas: { contaId: string; tipo: string; valor: unknown; clienteId: string | null; fornecedorId: string | null; estagio?: string | null; naturezaFinanceiraId?: string | null }[],
  novas: PartidaIn[],
): boolean {
  if (persistidas.length !== novas.length) return false;
  const k = (contaId: string, tipo: string, valor: number, cli?: string | null, forn?: string | null, est?: string | null, nat?: string | null) =>
    `${contaId}|${tipo}|${Math.round(valor * 100)}|${cli ?? ""}|${forn ?? ""}|${est ?? ""}|${nat ?? ""}`;
  const a = persistidas.map((p) => k(p.contaId, p.tipo, decimalToNumber(p.valor), p.clienteId, p.fornecedorId, p.estagio, p.naturezaFinanceiraId)).sort();
  const b = novas.map((p) => k(p.contaId, p.tipo, p.valor, p.clienteId, p.fornecedorId, p.estagio, p.naturezaId)).sort();
  return a.every((x, i) => x === b[i]);
}

// Divide `total` proporcionalmente às linhas (ajuste de centavos na última linha
// para fechar exato) — rateios por natureza do receber/pagar e afins.
function ratearProporcional<T>(total: number, linhas: T[], valorDe: (l: T) => number): { linha: T; valor: number }[] {
  const soma = linhas.reduce((s, l) => s + valorDe(l), 0);
  if (linhas.length === 0 || soma <= 0) return [];
  let acc = 0;
  return linhas
    .map((l, i) => {
      const v = i === linhas.length - 1 ? r2(total - acc) : r2(total * valorDe(l) / soma);
      acc += v;
      return { linha: l, valor: v };
    })
    .filter((x) => x.valor > 0.005);
}

/**
 * Registra um lançamento contábil balanceado (débito = crédito). Por
 * (empresaId, origemTipo, origemId): se já existir e estiver igual, retorna o
 * existente; se o fato de origem mudou, RE-SINCRONIZA as partidas no mesmo
 * lançamento (mantém número). Lança erro se as partidas não fecharem.
 *
 * `db` (opcional) permite gravar DENTRO de uma transação do caller (passe o tx):
 * sem isso, um lançamento gravado no meio de uma transação alheia sobreviveria a
 * um rollback dela (órfão sem o fato físico).
 */
export async function registrarLancamento(input: LancamentoIn, db?: Prisma.TransactionClient) {
  const { empresaId, data, historico, origemTipo, origemId = null, criadoPor = null, partidas } = input;
  const dbc = db ?? prismaSemEscopo;

  if (partidas.length < 2) throw new Error("Lançamento exige ao menos 2 partidas");
  // Grava centavos exatos: o Postgres arredonda cada partida para Decimal(15,2) de
  // forma independente — um conjunto que fecha em float pode desbalancear por
  // centavos no banco. Arredonda cada partida e fecha o resíduo de arredondamento
  // (até 1 centavo por partida) na maior partida do lado deficitário.
  for (const p of partidas) p.valor = r2(p.valor);
  let totalD = partidas.filter((p) => p.tipo === "DEBITO").reduce((s, p) => s + p.valor, 0);
  let totalC = partidas.filter((p) => p.tipo === "CREDITO").reduce((s, p) => s + p.valor, 0);
  const resid = r2(totalC - totalD); // >0: falta débito; <0: falta crédito
  if (resid !== 0 && Math.abs(resid) <= 0.01 * partidas.length) {
    const lado = resid > 0 ? "DEBITO" : "CREDITO";
    const maior = partidas.filter((p) => p.tipo === lado).sort((a, b) => b.valor - a.valor)[0];
    if (maior) {
      maior.valor = r2(maior.valor + Math.abs(resid));
      totalD = partidas.filter((p) => p.tipo === "DEBITO").reduce((s, p) => s + p.valor, 0);
      totalC = partidas.filter((p) => p.tipo === "CREDITO").reduce((s, p) => s + p.valor, 0);
    }
  }
  if (Math.abs(totalD - totalC) > EPS) {
    throw new Error(`Lançamento desbalanceado: débito ${totalD.toFixed(2)} ≠ crédito ${totalC.toFixed(2)}`);
  }
  if (partidas.some((p) => p.valor <= 0)) throw new Error("Toda partida deve ter valor positivo");

  // Trava de período encerrado: nada datado dentro de um exercício FECHADO,
  // exceto o próprio encerramento e estornos (reabertura). Hooks best-effort
  // pegam o erro e pulam; a API manual o propaga.
  if (origemTipo !== "ENCERRAMENTO" && origemTipo !== "ESTORNO") {
    const fechadoAte = await exercicioFechadoAte(empresaId);
    if (fechadoAte && data <= fechadoAte) throw new PeriodoFechadoError(fechadoAte);
  }

  // Idempotência + RE-SYNC por origem: se já existe um lançamento desta origem,
  // compara com as partidas/histórico/data recalculados. Iguais → retorna (idempotente).
  // Diferentes (ex.: o pedido foi editado depois de contabilizado) → re-sincroniza
  // as partidas no MESMO lançamento, mantendo o número. Assim a contabilidade nunca
  // fica desatualizada quando o fato de origem muda.
  if (origemId) {
    const existente = await dbc.lancamentoContabil.findFirst({
      where: { empresaId, origemTipo, origemId },
      select: {
        id: true, data: true, historico: true,
        partidas: { select: { contaId: true, tipo: true, valor: true, clienteId: true, fornecedorId: true, estagio: true, naturezaFinanceiraId: true } },
      },
    });
    if (existente) {
      if (
        existente.historico === historico &&
        existente.data.getTime() === data.getTime() &&
        mesmasPartidas(existente.partidas, partidas)
      ) {
        return { id: existente.id };
      }
      const resync = {
        where: { id: existente.id },
        data: {
          data, historico,
          partidas: {
            create: partidas.map((p) => ({
              empresaId, contaId: p.contaId, tipo: p.tipo, valor: p.valor,
              clienteId: p.clienteId ?? null, fornecedorId: p.fornecedorId ?? null,
              estagio: p.estagio ?? null, naturezaFinanceiraId: p.naturezaId ?? null,
            })),
          },
        },
      };
      if (db) {
        // já dentro da transação do caller — sequencial é atômico
        await db.partidaContabil.deleteMany({ where: { lancamentoId: existente.id } });
        await db.lancamentoContabil.update(resync);
      } else {
        await prismaSemEscopo.$transaction([
          prismaSemEscopo.partidaContabil.deleteMany({ where: { lancamentoId: existente.id } }),
          prismaSemEscopo.lancamentoContabil.update(resync),
        ]);
      }
      return { id: existente.id };
    }
  }

  // Código sequencial do lançamento (LC-AAAA-NNNN), por empresa — identifica o
  // lançamento no razão sem percorrer a rastreabilidade.
  const seq = await dbc.sequencia.upsert({
    where: { empresaId_prefixo: { empresaId, prefixo: "LC" } },
    update: { ultimo: { increment: 1 } },
    create: { empresaId, prefixo: "LC", ultimo: 1 },
  });
  const numero = generateDocNumber("LC", seq.ultimo);

  return dbc.lancamentoContabil.create({
    data: {
      empresaId,
      numero,
      data,
      historico,
      origemTipo,
      origemId,
      criadoPor,
      partidas: {
        create: partidas.map((p) => ({
          empresaId,
          contaId: p.contaId,
          tipo: p.tipo,
          valor: p.valor,
          clienteId: p.clienteId ?? null,
          fornecedorId: p.fornecedorId ?? null,
          estagio: p.estagio ?? null,
          naturezaFinanceiraId: p.naturezaId ?? null,
        })),
      },
    },
    select: { id: true },
  });
}

// ── Contabilização por título (reusada pelo backfill e pelos hooks ao vivo) ───
// Idempotente: gera VENDA e (se houver valor pago) RECEBIMENTO de uma conta a
// receber, conforme o estado atual do título. Best-effort: retorna sem lançar
// quando o plano de contas não resolve.
export async function contabilizarTituloReceber(crId: string) {
  const cr = await prismaSemEscopo.contaReceber.findUnique({
    where: { id: crId },
    select: { id: true, empresaId: true, clienteId: true, naturezaFinanceiraId: true, contaBancariaId: true, intragrupo: true, pedidoVendaId: true, compensacaoOrigemId: true, numero: true, descricao: true, status: true, valorOriginal: true, valorPago: true, valorTaxa: true, taxaNaturezaId: true, dataCompetencia: true, dataPagamento: true, createdAt: true,
      cliente: { select: { razaoSocial: true } },
      pedidoVenda: { select: { numero: true, itens: { select: { quantidade: true, precoUnitario: true, item: { select: { descricao: true } } } } } } },
  });
  if (!cr || cr.status === "CANCELADA") return;
  const cliNome = cr.cliente?.razaoSocial ?? "";
  const refPedido = cr.pedidoVenda?.numero ? ` · Pedido ${cr.pedidoVenda.numero}` : "";
  // Itens do pedido (qtd× produto × R$ unit) + comodato p/ detalhar o recebimento.
  const comodatosCr = cr.pedidoVendaId
    ? await prismaSemEscopo.movimentacaoComodato.findMany({
        where: { pedidoVendaId: cr.pedidoVendaId },
        select: { tipo: true, quantidade: true, valorUnitario: true, item: { select: { descricao: true } } },
      })
    : [];
  const detPedido = [
    cr.pedidoVenda?.itens?.length ? detalheItens(cr.pedidoVenda.itens) : "",
    detalheComodato(comodatosCr),
  ].filter(Boolean).join("; ");
  // Histórico contábil usa a descrição do próprio título (mais claro do que só o
  // número); cai no número quando o título não tem descrição.
  const descCr = cr.descricao?.trim();
  const refCr = descCr ? `${descCr} (${cr.numero})` : `Título ${cr.numero}${refPedido}`;

  // Receita cai na conta da natureza do título; senão na sintética 3.1.
  // Caixa/banco: conta de disponibilidade do banco do título; senão a sintética 1.1.1.
  // Caixa/banco do título, ou o "Caixa em Dinheiro" da empresa como padrão —
  // sempre uma analítica sob 1.1.1 (a sintética é só fallback extremo).
  const caixaCbId = cr.contaBancariaId ?? contaCaixaIdDaEmpresa(cr.empresaId);
  const ehPedido = !!cr.pedidoVendaId;
  const natId = cr.naturezaFinanceiraId;
  const [contaCli, contaReceitaFb, contaCaixaResolved, conta111, contaNatRes, contaNatContra] = await Promise.all([
    cr.clienteId ? garantirContaClienteReceber(cr.empresaId, cr.clienteId) : Promise.resolve(null),
    garantirContaReceitaFallback(cr.empresaId),
    contaDoBanco(cr.empresaId, caixaCbId),
    contaPorCodigo(cr.empresaId, "1.1.1"),
    natId ? contaDaNatureza(cr.empresaId, natId) : Promise.resolve(null),
    natId ? contaContrapartidaDaNatureza(cr.empresaId, natId) : Promise.resolve(null),
  ]);
  // Receita do título AVULSO: conta de resultado da NATUREZA (ex.: receita
  // financeira), senão o fallback unificado de Receita de Vendas.
  const contaReceita = contaNatRes ?? contaReceitaFb;
  // Levantamento de DEPÓSITO JUDICIAL (natureza travada, sem cliente — processos §8.3): o
  // dinheiro que volta não é receita, é o próprio depósito (ativo) virando caixa. Não há
  // perna VENDA; o recebimento faz D Banco / C Depósitos Judiciais (juros/correção recebidos
  // além do título seguem a regra geral: Juros e Multas Ativos).
  const natChaveCr = natId && !cr.clienteId
    ? (await prismaSemEscopo.naturezaFinanceira.findUnique({ where: { id: natId }, select: { sistemaChave: true } }))?.sistemaChave
    : null;
  const ehLevantamentoDeposito = natChaveCr === "levantamento-deposito-judicial";
  // ATIVO (recebível): com cliente é Clientes a Receber; sem vínculo é a
  // contrapartida ativa da natureza (ex.: Outros a Receber).
  const contaAtivo = cr.clienteId ? contaCli : ehLevantamentoDeposito ? await contaDepositosJudiciais(cr.empresaId) : contaNatContra;
  const cli = cr.clienteId ?? undefined;
  if (!contaAtivo) return;

  // Rateio gerencial por natureza (título avulso com 2+ naturezas): o CRÉDITO de
  // receita é dividido entre as naturezas como DIMENSÃO (razão/relatório por
  // natureza); sem rateio segue single-natureza. Espelha o pagar.
  const rateioR = await prismaSemEscopo.contaReceberNatureza.findMany({
    where: { contaReceberId: cr.id },
    select: { naturezaFinanceiraId: true, valor: true },
  });
  const dividirReceita = (tot: number) =>
    ratearProporcional(tot, rateioR, (r) => decimalToNumber(r.valor))
      .map((x) => ({ natId: x.linha.naturezaFinanceiraId, valor: x.valor }));

  // Venda de PEDIDO: o recebível já nasceu na CONFIRMAÇÃO (D Clientes a Receber /
  // C Material a Entregar, em contabilizarVendaPedido) e a receita na ENTREGA —
  // aqui não se repete. Só a venda AVULSA (CR sem pedido) gera a perna VENDA:
  // D Ativo (Clientes ou contrapartida da natureza) / C Receita (por natureza).
  const valor = decimalToNumber(cr.valorOriginal);
  if (!ehPedido && !ehLevantamentoDeposito && valor > 0 && contaReceita) {
    const creditos: PartidaIn[] = [];
    let historico = `Venda — ${refCr}${cliNome ? ` · ${cliNome}` : ""}`;
    if (cr.compensacaoOrigemId) {
      // Título-resíduo de Encontro de Contas (modo "nova parcela"): a perna de
      // nascimento é um RECLASS contra a transitória de compensação (não gera
      // receita). D Clientes / C Compensações a liquidar (a transitória zera com
      // a baixa dos originais que sobraram nesta compensação).
      const contaComp = await contaContabilCompensacao(cr.empresaId);
      if (!contaComp) return;
      creditos.push({ contaId: contaComp.id, tipo: "CREDITO", valor });
      historico = `Reclass. compensação — ${refCr}${cliNome ? ` · ${cliNome}` : ""}`;
    } else {
      const split = dividirReceita(valor);
      if (split.length > 0) {
        for (const s of split) {
          const conta = (await contaDaNatureza(cr.empresaId, s.natId)) ?? contaReceita;
          creditos.push({ contaId: conta.id, tipo: "CREDITO", valor: s.valor, naturezaId: s.natId });
        }
      } else {
        creditos.push({ contaId: contaReceita.id, tipo: "CREDITO", valor });
      }
    }
    await registrarLancamento({
      empresaId: cr.empresaId, data: cr.dataCompetencia ?? cr.createdAt,
      historico, origemTipo: "VENDA", origemId: cr.id,
      partidas: [
        { contaId: contaAtivo.id, tipo: "DEBITO", valor, clienteId: cli },
        ...creditos,
      ],
    });
  }
  // Recebimento: caixa só com pagamento de fato; intragrupo nunca lança caixa.
  // O caixa vai para o BANCO REAL de cada baixa (LancamentoFinanceiro), não unificado.
  const pago = decimalToNumber(cr.valorPago);
  if (pago > 0 && !cr.intragrupo) {
    const pagtos = await prismaSemEscopo.lancamentoFinanceiro.findMany({
      where: { contaReceberId: cr.id, tipo: "RECEITA" }, select: { contaBancariaId: true, valor: true },
    });
    // Taxa retida vem da COLUNA do título (nunca inferida do delta caixa−pago: a
    // compensação incrementa valorPago sem caixa e quebraria a inferência).
    const taxa = r2(decimalToNumber(cr.valorTaxa ?? 0));
    const porBanco = new Map<string, number>();
    for (const lf of pagtos) porBanco.set(lf.contaBancariaId, (porBanco.get(lf.contaBancariaId) ?? 0) + decimalToNumber(lf.valor));
    if (porBanco.size === 0 && r2(pago - taxa) > 0.005) porBanco.set(caixaCbId, r2(pago - taxa)); // legado sem baixa detalhada
    const partidas: PartidaIn[] = [];
    let total = 0;
    for (const [cbId, v] of Array.from(porBanco.entries())) {
      if (v <= 0.005) continue;
      const cb = (await contaDoBanco(cr.empresaId, cbId)) ?? contaCaixaResolved ?? conta111;
      if (!cb) continue;
      partidas.push({ contaId: cb.id, tipo: "DEBITO", valor: Math.round(v * 100) / 100 });
      total += v;
    }
    total = Math.round(total * 100) / 100;
    if (total + taxa > 0.005 && partidas.length + (taxa > 0.005 ? 1 : 0) > 0) {
      // Taxa/tarifa retida: despesa com a natureza TRAVADA do título (conta de
      // resultado da natureza; fallback Despesas Gerais), como dimensão na partida.
      if (taxa > 0.005) {
        const contaTaxa = (cr.taxaNaturezaId
          ? (await contaDaNatureza(cr.empresaId, cr.taxaNaturezaId))
            ?? (await garantirContaContabilNatureza(cr.taxaNaturezaId))
          : null) ?? (await garantirContaDespesaFallback(cr.empresaId));
        if (contaTaxa) partidas.push({ contaId: contaTaxa.id, tipo: "DEBITO", valor: taxa, naturezaId: cr.taxaNaturezaId ?? undefined });
      }
      // Juros/multa em caixa = Σ caixa + taxa − baixado (fórmula por colunas):
      // receita financeira, não crédito do cliente. O crédito do cliente fecha o
      // lançamento (≈ valorPago) — balanceia em qualquer mistura (taxa + juros +
      // compensação, que baixa sem caixa aqui).
      const somaDeb = r2(partidas.filter((p) => p.tipo === "DEBITO").reduce((s, p) => s + p.valor, 0));
      const jm = r2(somaDeb - pago);
      const contaJm = jm > 0.005 ? await garantirContaJurosMultasAtivos(cr.empresaId) : null;
      const credTitulo = contaJm ? r2(somaDeb - jm) : somaDeb;
      if (credTitulo > 0.005) partidas.push({ contaId: contaAtivo.id, tipo: "CREDITO", valor: credTitulo, clienteId: cli });
      if (contaJm && jm > 0.005) partidas.push({ contaId: contaJm.id, tipo: "CREDITO", valor: jm });
      await registrarLancamento({
        empresaId: cr.empresaId, data: cr.dataPagamento ?? cr.createdAt,
        historico: `Recebimento — ${refCr}${cliNome ? ` · ${cliNome}` : ""}${detPedido ? ` · ${detPedido}` : ""}`, origemTipo: "RECEBIMENTO", origemId: cr.id,
        partidas,
      });
    }
  }
}

// Idempotente: gera COMPRA e (se houver valor pago) PAGAMENTO de uma conta a
// pagar. Títulos sem fornecedor (despesa avulsa paga direto) geram só o
// pagamento D Despesa / C Caixa/Banco.
export async function contabilizarTituloPagar(cpId: string) {
  const cp = await prismaSemEscopo.contaPagar.findUnique({
    where: { id: cpId },
    select: { id: true, empresaId: true, fornecedorId: true, beneficiarioTipo: true, beneficiarioId: true, naturezaFinanceiraId: true, naturezaFinanceira: { select: { cif: true } }, contaBancariaId: true, intragrupo: true, pedidoCompraId: true, antecipado: true, compensacaoOrigemId: true, numero: true, descricao: true, status: true, valorOriginal: true, valorPago: true, valorTaxa: true, taxaNaturezaId: true, valorJuros: true, valorMulta: true, dataCompetencia: true, dataPagamento: true, createdAt: true, semProvisao: true, contaPassivoId: true, contabilizacaoExterna: true, empresa: { select: { industrializa: true } } },
  });
  if (!cp || cp.status === "CANCELADA") return;
  // Título único de RH (folha/diárias): provisão E baixa são postadas pelo
  // módulo de origem, POR COLABORADOR — nada a contabilizar aqui.
  if (cp.contabilizacaoExterna) return;

  // Histórico contábil usa a descrição do próprio título (mais claro do que só o
  // número); cai no número quando o título não tem descrição.
  const descCp = cp.descricao?.trim();
  const refCp = descCp ? `${descCp} (${cp.numero})` : `título ${cp.numero}`;

  // Compra de estoque (CP de pedido de compra): a perna COMPRA (despesa) NÃO é
  // gerada — a entrada de estoque (D Estoque / C Fornecedor) credita o
  // fornecedor. Só o PAGAMENTO é contabilizado aqui. CP avulso (despesa) segue normal.
  const ehCompraEstoque = cp.pedidoCompraId != null;

  // Despesa/custo cai na conta da natureza do título; senão na sintética 3.3.
  // Caixa/banco: conta de disponibilidade do banco do título; senão a sintética 1.1.1.
  const caixaCbId = cp.contaBancariaId ?? contaCaixaIdDaEmpresa(cp.empresaId);
  const [contaForn, contaNat, contaNatContra, contaDespesaFb, contaCaixaResolved, conta111] = await Promise.all([
    cp.fornecedorId ? contaDoFornecedor(cp.empresaId, cp.fornecedorId) : Promise.resolve(null),
    cp.naturezaFinanceiraId ? contaDaNatureza(cp.empresaId, cp.naturezaFinanceiraId) : Promise.resolve(null),
    cp.naturezaFinanceiraId ? contaContrapartidaDaNatureza(cp.empresaId, cp.naturezaFinanceiraId) : Promise.resolve(null),
    garantirContaDespesaFallback(cp.empresaId),
    contaDoBanco(cp.empresaId, caixaCbId),
    contaPorCodigo(cp.empresaId, "1.1.1"),
  ]);

  // CIF (custo indireto): a natureza marcada `cif` desloca o débito de origem para
  // "CIF a Apropriar" (1.1.4.0001, ativo de staging), em vez da conta de resultado.
  // A natureza viaja como DIMENSÃO na partida; o crédito a Fornecedores é igual.
  const ehCif = cp.naturezaFinanceira?.cif === true;
  const contaCifAprop = ehCif ? await contaPorCodigo(cp.empresaId, "1.1.4.0001") : null;

  // Taxa/tarifa retida acumulada no título (coluna — nunca inferida do delta;
  // ver contabilizarTituloReceber). Pago MENOS que o baixado, título quitado.
  const taxaCp = r2(decimalToNumber(cp.valorTaxa ?? 0));
  // Retenção de IMPOSTO na fonte (naturezas travadas ret-pagto-*): o crédito da
  // taxa vai para o PASSIVO "Impostos Retidos a Recolher" (a guia liquida depois),
  // não para Descontos Obtidos (que é resultado).
  const taxaEhRetencao = taxaCp > 0.005 && !!cp.taxaNaturezaId &&
    ((await prismaSemEscopo.naturezaFinanceira.findUnique({ where: { id: cp.taxaNaturezaId }, select: { sistemaChave: true } }))?.sistemaChave?.startsWith("ret-pagto-") ?? false);

  // Pernas de crédito de caixa/banco a partir das baixas (LancamentoFinanceiro),
  // por banco real; fallback no caixa da empresa. Retorna partidas CREDITO + total.
  const pernasDeBanco = async (valorBaixa: number) => {
    const pagtos = await prismaSemEscopo.lancamentoFinanceiro.findMany({
      where: { contaPagarId: cp.id, tipo: "DESPESA" }, select: { contaBancariaId: true, valor: true },
    });
    const porBanco = new Map<string, number>();
    for (const lf of pagtos) porBanco.set(lf.contaBancariaId, (porBanco.get(lf.contaBancariaId) ?? 0) + decimalToNumber(lf.valor));
    if (porBanco.size === 0 && r2(valorBaixa - taxaCp) > 0.005) porBanco.set(caixaCbId, r2(valorBaixa - taxaCp)); // legado sem baixa detalhada
    const partidas: PartidaIn[] = [];
    let total = 0;
    for (const [cbId, v] of Array.from(porBanco.entries())) {
      if (v <= 0.005) continue;
      const cb = (await contaDoBanco(cp.empresaId, cbId)) ?? contaCaixaResolved ?? conta111;
      if (!cb) continue;
      partidas.push({ contaId: cb.id, tipo: "CREDITO", valor: Math.round(v * 100) / 100 });
      total += v;
    }
    return { partidas, total: Math.round(total * 100) / 100 };
  };

  // Dimensão gerencial dos ENCARGOS da baixa: juros → natureza travada 6.01
  // (juros-pagos) e multa → 6.05 (multa-paga). Mesma conta e mesmo valor do
  // débito de sempre (Juros e Multas Passivos) — só a natureza viaja como
  // dimensão; quando as colunas do título não fecham com o jm calculado
  // (legado/misto), a partida sai única e sem dimensão, como antes.
  const pernasJurosMulta = async (contaJmId: string, jm: number): Promise<PartidaIn[]> => {
    const vJ = r2(decimalToNumber(cp.valorJuros ?? 0));
    const vM = r2(decimalToNumber(cp.valorMulta ?? 0));
    if ((vJ > 0.005 || vM > 0.005) && Math.abs(r2(vJ + vM) - jm) <= 0.01) {
      const { naturezaSistema } = await import("@/lib/natureza-sistema");
      const [natJ, natM] = await Promise.all([
        vJ > 0.005 ? naturezaSistema(null, cp.empresaId, "juros-pagos") : Promise.resolve(null),
        vM > 0.005 ? naturezaSistema(null, cp.empresaId, "multa-paga") : Promise.resolve(null),
      ]);
      if (vJ > 0.005 && vM > 0.005) {
        return [
          { contaId: contaJmId, tipo: "DEBITO", valor: vJ, naturezaId: natJ?.id },
          { contaId: contaJmId, tipo: "DEBITO", valor: r2(jm - vJ), naturezaId: natM?.id },
        ];
      }
      return [{ contaId: contaJmId, tipo: "DEBITO", valor: jm, naturezaId: (vJ > 0.005 ? natJ : natM)?.id }];
    }
    return [{ contaId: contaJmId, tipo: "DEBITO", valor: jm }];
  };

  const pago = decimalToNumber(cp.valorPago);

  // Rateio gerencial por natureza (definido na baixa): quando presente, o débito é
  // dividido entre as naturezas como DIMENSÃO (razão/relatório por natureza); senão,
  // segue o caminho single-natureza. Em PC de estoque, a despesa não é lançada (já
  // está no estoque) — então o rateio aparece só na perna de pagamento (no Fornecedor).
  const rateio = await prismaSemEscopo.contaPagarNatureza.findMany({
    where: { contaPagarId: cp.id },
    select: { naturezaFinanceiraId: true, valor: true, naturezaFinanceira: { select: { cif: true } } },
  });
  // Divide `total` proporcional ao rateio (ajusta centavos na última linha).
  const dividirPorNatureza = (total: number) =>
    ratearProporcional(total, rateio, (r) => decimalToNumber(r.valor))
      .map((x) => ({ r: x.linha, valor: x.valor }));

  // SAÍDA SEM fornecedor (vale, combustível, encargos como INSS patronal/FGTS…).
  if (!cp.fornecedorId) {
    if (cp.intragrupo) return;
    const contaDesp = contaNat ?? contaDespesaFb;
    if (!contaDesp) return;

    // Beneficiário COLABORADOR: o passivo vai para a conta do colaborador (sob
    // Salários a Pagar 2.1.6.x), criada na empresa onde ele está presente. Senão,
    // usa o passivo da natureza.
    const contaColab = cp.beneficiarioTipo === "COLABORADOR" && cp.beneficiarioId
      ? await garantirContaColaboradorNaEmpresa(cp.empresaId, cp.beneficiarioId)
      : null;
    // Folha: o passivo a liquidar pode ser uma conta específica (INSS/IRRF/FGTS a
    // Recolher) carimbada no título.
    const contaPassivoForcada = cp.contaPassivoId ? { id: cp.contaPassivoId } : null;
    const contaPassivo = contaColab ?? contaPassivoForcada ?? contaNatContra;

    // Com PASSIVO (colaborador ou natureza): a despesa passa pelo passivo.
    // Provisão (competência) D Despesa / C Passivo; liquidação D Passivo / C Caixa.
    // Pagamento direto = as duas na mesma data (Caso 3). semProvisao=true (folha):
    // a provisão já foi feita pela apropriação — só liquida.
    if (contaPassivo) {
      const valorComp = decimalToNumber(cp.valorOriginal);
      if (valorComp > 0 && !cp.semProvisao) {
        await registrarLancamento({
          empresaId: cp.empresaId, data: cp.dataCompetencia ?? cp.createdAt,
          historico: `Provisão — ${refCp}`, origemTipo: "COMPRA", origemId: cp.id,
          partidas: [
            { contaId: contaDesp.id, tipo: "DEBITO", valor: valorComp },
            { contaId: contaPassivo.id, tipo: "CREDITO", valor: valorComp },
          ],
        });
      }
      if (pago > 0) {
        const { partidas, total } = await pernasDeBanco(pago);
        if (total + taxaCp > 0.005 && partidas.length + (taxaCp > 0.005 ? 1 : 0) > 0) {
          // Taxa retida no pagar: pagou MENOS e quitou — desconto obtido (crédito
          // em resultado) OU, se for retenção de imposto (ret-pagto-*), crédito no
          // passivo Impostos Retidos a Recolher; a natureza travada é a dimensão.
          if (taxaCp > 0.005) {
            const contaCredTaxa = taxaEhRetencao
              ? await garantirContaImpostosRetidos(cp.empresaId)
              : await garantirContaDescontosObtidos(cp.empresaId);
            if (contaCredTaxa) partidas.push({ contaId: contaCredTaxa.id, tipo: "CREDITO", valor: taxaCp, naturezaId: cp.taxaNaturezaId ?? undefined });
          }
          // Juros/multa em caixa = Σ créditos − baixado (fórmula por colunas).
          const somaCred = r2(partidas.filter((x) => x.tipo === "CREDITO").reduce((s2, x) => s2 + x.valor, 0));
          const jm = r2(somaCred - pago);
          const contaJm = jm > 0.005 ? await garantirContaJurosMultasPassivos(cp.empresaId) : null;
          if (contaJm && jm > 0.005) partidas.unshift(...(await pernasJurosMulta(contaJm.id, jm)));
          partidas.unshift({ contaId: contaPassivo.id, tipo: "DEBITO", valor: contaJm ? r2(somaCred - jm) : somaCred });
          await registrarLancamento({
            empresaId: cp.empresaId, data: cp.dataPagamento ?? cp.createdAt,
            historico: `Pagamento — ${refCp}`, origemTipo: "PAGAMENTO", origemId: cp.id,
            partidas,
          });
        }
      }
      return;
    }

    // Sem passivo na natureza (compat): pagamento direto D Despesa / C Caixa.
    if (pago <= 0) return;
    const { partidas, total } = await pernasDeBanco(pago);
    if (total <= 0 || partidas.length === 0) return;
    // Taxa retida/retenção de imposto também neste caminho: pagou o LÍQUIDO e a
    // despesa é o CHEIO — crédito no passivo de retenção (ret-pagto-*) ou em
    // Descontos Obtidos; o débito da despesa usa a soma dos créditos.
    if (taxaCp > 0.005) {
      const contaCredTaxa = taxaEhRetencao
        ? await garantirContaImpostosRetidos(cp.empresaId)
        : await garantirContaDescontosObtidos(cp.empresaId);
      if (contaCredTaxa) partidas.push({ contaId: contaCredTaxa.id, tipo: "CREDITO", valor: taxaCp, naturezaId: cp.taxaNaturezaId ?? undefined });
    }
    const somaCredCompat = r2(partidas.filter((x) => x.tipo === "CREDITO").reduce((s2, x) => s2 + x.valor, 0));
    partidas.unshift({ contaId: contaDesp.id, tipo: "DEBITO", valor: somaCredCompat });
    await registrarLancamento({
      empresaId: cp.empresaId, data: cp.dataPagamento ?? cp.createdAt,
      historico: `Pagamento — ${refCp}`, origemTipo: "PAGAMENTO", origemId: cp.id,
      partidas,
    });
    return;
  }

  // Sem natureza: empresa de revenda (não industrializa) → compra de mercadoria
  // entra no ESTOQUE (ativo, modelo perpétuo); fábrica → Despesas Gerais.
  // CIF: débito vai para CIF a Apropriar (staging), não para resultado.
  let contaDespesa = ehCif && contaCifAprop ? contaCifAprop : contaNat;
  if (!contaDespesa) {
    contaDespesa = cp.empresa?.industrializa === false
      ? (await contaEstoquePrincipal(cp.empresaId)) ?? contaDespesaFb
      : contaDespesaFb;
  }
  const contaCaixa = contaCaixaResolved ?? conta111;
  if (!contaForn) return;

  const valor = decimalToNumber(cp.valorOriginal);
  if (!ehCompraEstoque && valor > 0 && cp.compensacaoOrigemId) {
    // Título-resíduo de Encontro de Contas (modo "nova parcela"): perna de
    // nascimento é RECLASS contra a transitória (não gera despesa).
    // D Compensações a liquidar / C Fornecedores.
    const contaComp = await contaContabilCompensacao(cp.empresaId);
    if (contaComp) {
      await registrarLancamento({
        empresaId: cp.empresaId, data: cp.dataCompetencia ?? cp.createdAt,
        historico: `Reclass. compensação — ${refCp}`, origemTipo: "COMPRA", origemId: cp.id,
        partidas: [
          { contaId: contaComp.id, tipo: "DEBITO", valor },
          { contaId: contaForn.id, tipo: "CREDITO", valor, fornecedorId: cp.fornecedorId },
        ],
      });
    }
  } else if (!ehCompraEstoque && valor > 0 && !cp.semProvisao) {
    // semProvisao=true: a "provisão" já existe em outro fato (ex.: CP de DE avulsa —
    // a entrada D Estoque / C Fornecedor é o próprio crédito). Só o pagamento entra.
    const compraSplit = dividirPorNatureza(valor);
    if (compraSplit.length > 0) {
      // Rateio: um débito por natureza (CIF→1.1.4.0001; senão a conta da natureza),
      // como dimensão; crédito Fornecedor pelo total.
      const debitos: PartidaIn[] = [];
      for (const s of compraSplit) {
        const cifConta = s.r.naturezaFinanceira?.cif ? await contaPorCodigo(cp.empresaId, "1.1.4.0001") : null;
        const conta = cifConta ?? (await contaDaNatureza(cp.empresaId, s.r.naturezaFinanceiraId)) ?? contaDespesa;
        if (conta) debitos.push({ contaId: conta.id, tipo: "DEBITO", valor: s.valor, naturezaId: s.r.naturezaFinanceiraId });
      }
      if (debitos.length) {
        await registrarLancamento({
          empresaId: cp.empresaId, data: cp.dataCompetencia ?? cp.createdAt,
          historico: `Compra — ${refCp}`, origemTipo: "COMPRA", origemId: cp.id,
          partidas: [...debitos, { contaId: contaForn.id, tipo: "CREDITO", valor, fornecedorId: cp.fornecedorId }],
        });
      }
    } else if (contaDespesa) {
      await registrarLancamento({
        empresaId: cp.empresaId, data: cp.dataCompetencia ?? cp.createdAt,
        historico: `Compra — ${refCp}`, origemTipo: "COMPRA", origemId: cp.id,
        partidas: [
          { contaId: contaDespesa.id, tipo: "DEBITO", valor, naturezaId: ehCif ? cp.naturezaFinanceiraId : undefined },
          { contaId: contaForn.id, tipo: "CREDITO", valor, fornecedorId: cp.fornecedorId },
        ],
      });
    }
  }
  // Pagamento: caixa só com pagamento de fato; intragrupo nunca lança caixa.
  // O caixa sai do BANCO REAL de cada baixa (LancamentoFinanceiro), não unificado.
  if (pago > 0 && !cp.intragrupo) {
    const { partidas, total } = await pernasDeBanco(pago);
    if (total > 0 && partidas.length) {
      if (ehCompraEstoque && cp.antecipado) {
        // PAGAMENTO ANTECIPADO (PA): a mercadoria ainda não chegou nem foi aplicada;
        // não há fato de consumo a classificar. O débito é um DIREITO — vai para
        // "Adiantamento a Fornecedores" (ativo 1.1.7), NUNCA despesa/custo nem o
        // passivo do fornecedor. D Adiantamento / C Banco. A entrada depois liquida.
        const contaAdiant = await garantirContaAdiantamentoFornecedor(cp.empresaId, cp.fornecedorId);
        if (contaAdiant) {
          partidas.unshift({ contaId: contaAdiant.id, tipo: "DEBITO", valor: total, fornecedorId: cp.fornecedorId });
          await registrarLancamento({
            empresaId: cp.empresaId, data: cp.dataPagamento ?? cp.createdAt,
            historico: `Adiantamento a fornecedor — ${refCp}`, origemTipo: "PAGAMENTO", origemId: cp.id,
            partidas,
          });
          // Se a entrada desse pedido já tiver sido contabilizada ANTES do pagamento
          // do PA (creditou o fornecedor), re-sincroniza-a para baixar o adiantamento
          // agora existente (registrarLancamento re-sincroniza o mesmo lançamento).
          if (cp.pedidoCompraId) {
            const conf = await prismaSemEscopo.conferenciaCompra.findUnique({ where: { pedidoId: cp.pedidoCompraId }, select: { id: true } });
            if (conf) await contabilizarEntradaEstoque(conf.id).catch(() => null);
          }
        }
      } else {
        // Taxa retida (pagou menos, quitou): desconto obtido OU passivo de imposto
        // retido (ret-pagto-*), natureza como dimensão.
        if (taxaCp > 0.005) {
          const contaCredTaxa = taxaEhRetencao
            ? await garantirContaImpostosRetidos(cp.empresaId)
            : await garantirContaDescontosObtidos(cp.empresaId);
          if (contaCredTaxa) partidas.push({ contaId: contaCredTaxa.id, tipo: "CREDITO", valor: taxaCp, naturezaId: cp.taxaNaturezaId ?? undefined });
        }
        // Juros/multa pagos além do título: despesa financeira (Juros e Multas
        // Passivos) — o débito do Fornecedor fica só no valor baixado do título
        // (senão o razonete do fornecedor fica devedor pelo excedente).
        // Fórmula por colunas: jm = Σ créditos − baixado.
        const somaCred = r2(partidas.filter((x) => x.tipo === "CREDITO").reduce((s2, x) => s2 + x.valor, 0));
        const jm = r2(somaCred - pago);
        const contaJm = jm > 0.005 ? await garantirContaJurosMultasPassivos(cp.empresaId) : null;
        const principal = contaJm ? r2(somaCred - jm) : somaCred;
        if (contaJm && jm > 0.005) partidas.unshift(...(await pernasJurosMulta(contaJm.id, jm)));
        // Com rateio: o débito do Fornecedor é dividido por natureza (dimensão), somando
        // o total. Sem rateio: um débito único. O saldo do Fornecedor é o mesmo.
        const fornSplit = dividirPorNatureza(principal);
        if (fornSplit.length > 0) {
          for (const s of fornSplit) partidas.unshift({ contaId: contaForn.id, tipo: "DEBITO", valor: s.valor, fornecedorId: cp.fornecedorId, naturezaId: s.r.naturezaFinanceiraId });
        } else {
          partidas.unshift({ contaId: contaForn.id, tipo: "DEBITO", valor: principal, fornecedorId: cp.fornecedorId });
        }
        await registrarLancamento({
          empresaId: cp.empresaId, data: cp.dataPagamento ?? cp.createdAt,
          historico: `Pagamento — ${refCp}`, origemTipo: "PAGAMENTO", origemId: cp.id,
          partidas,
        });
      }
    }
  }
}

/**
 * Contabiliza (idempotente) todas as contas a receber de um pedido de venda.
 * Chamado pós-commit nas rotas que geram/baixam CR do pedido.
 */
export async function contabilizarPedidoVenda(pedidoVendaId: string) {
  // Venda pelo PEDIDO (D Clientes / C Material a Entregar) — independe de faturamento.
  await contabilizarVendaPedido(pedidoVendaId).catch(() => null);
  // CRs do pedido: para o RECEBIMENTO (baixa). A perna VENDA da CR é pulada
  // quando há pedido (já contabilizada acima).
  const crs = await prismaSemEscopo.contaReceber.findMany({ where: { pedidoVendaId }, select: { id: true } });
  for (const cr of crs) await contabilizarTituloReceber(cr.id).catch(() => null);
  await contabilizarUsoCredito(pedidoVendaId).catch((e) => console.error(`[contabilidade] uso de crédito do pedido ${pedidoVendaId}:`, e));
}

/**
 * Dinheiro deixado pelo cliente como crédito (adiantamento/conta corrente no
 * PDV): D Caixa/Banco / C Créditos de Clientes a Utilizar. Não é receita — só
 * vira receita quando a mercadoria da venda que o usar for entregue.
 */
export async function contabilizarDepositoCredito(creditoId: string) {
  const c = await prismaSemEscopo.creditoCliente.findUnique({ where: { id: creditoId } });
  if (!c || c.status === "CANCELADO") return;
  const lfs = await prismaSemEscopo.lancamentoFinanceiro.findMany({
    where: { creditoClienteId: c.id, tipo: "RECEITA" }, select: { contaBancariaId: true, valor: true, dataLancamento: true },
  });
  const contaCred = await garantirContaCreditosClientes(c.empresaId);
  if (lfs.length === 0 || !contaCred) return;
  const partidas: PartidaIn[] = [];
  for (const lf of lfs) {
    const cb = (await contaDoBanco(c.empresaId, lf.contaBancariaId))
      ?? (await contaDoBanco(c.empresaId, contaCaixaIdDaEmpresa(c.empresaId)))
      ?? (await contaPorCodigo(c.empresaId, "1.1.1"));
    if (!cb) return;
    partidas.push({ contaId: cb.id, tipo: "DEBITO", valor: decimalToNumber(lf.valor) });
  }
  partidas.push({ contaId: contaCred.id, tipo: "CREDITO", valor: r2(lfs.reduce((s, l) => s + decimalToNumber(l.valor), 0)), clienteId: c.clienteId });
  await registrarLancamento({
    empresaId: c.empresaId, data: lfs[0].dataLancamento,
    historico: `Crédito recebido de cliente — ${c.numero}`,
    origemTipo: "CREDITO_CLIENTE", origemId: c.id, criadoPor: c.criadoPor, partidas,
  });
}

/**
 * Crédito abatido numa venda: quita o cliente sem entrada de caixa —
 * D Créditos de Clientes a Utilizar / C Clientes a Receber. Só para usos com o
 * vale identificado (os anteriores a este registro não foram contabilizados).
 */
export async function contabilizarUsoCredito(pedidoVendaId: string) {
  const pedido = await prismaSemEscopo.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: {
      empresaId: true, clienteId: true, numero: true, status: true,
      creditosUsados: { where: { creditoId: { not: null } }, orderBy: { createdAt: "asc" }, select: { valor: true, createdAt: true } },
    },
  });
  if (!pedido || pedido.status === "CANCELADO" || pedido.creditosUsados.length === 0) return;
  const valor = r2(pedido.creditosUsados.reduce((s, u) => s + decimalToNumber(u.valor), 0));
  const [contaCred, contaCli] = await Promise.all([
    garantirContaCreditosClientes(pedido.empresaId),
    garantirContaClienteReceber(pedido.empresaId, pedido.clienteId),
  ]);
  if (!contaCred || !contaCli || valor <= 0) return;
  await registrarLancamento({
    empresaId: pedido.empresaId, data: pedido.creditosUsados[0].createdAt,
    historico: `Crédito do cliente usado no pedido ${pedido.numero}`,
    origemTipo: "CREDITO_CLIENTE", origemId: `uso:${pedidoVendaId}`,
    partidas: [
      { contaId: contaCred.id, tipo: "DEBITO", valor, clienteId: pedido.clienteId },
      { contaId: contaCli.id, tipo: "CREDITO", valor, clienteId: pedido.clienteId },
    ],
  });
}

/**
 * Venda pelo PEDIDO — modelo CLÁSSICO "venda a entregar" (decisão final; o modelo
 * "Bens a Entregar" foi descartado): na confirmação reconhece o direito a receber
 * e a obrigação de entregar — D Clientes a Receber (1.1.2.x) / C Material a
 * Entregar (2.1.2.x por cliente), pelo valor total. A RECEITA só nasce na entrega
 * (contabilizarReceitaMinuta). Idempotente por (empresa, VENDA, pedidoId). Pula
 * orçamento/cancelado/intragrupo.
 */
export async function contabilizarVendaPedido(pedidoVendaId: string) {
  const pedido = await prismaSemEscopo.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: {
      id: true, empresaId: true, clienteId: true, numero: true, status: true, intragrupo: true, valorTotal: true, createdAt: true,
      cliente: { select: { razaoSocial: true } },
      itens: { select: { quantidade: true, precoUnitario: true, item: { select: { descricao: true } } } },
    },
  });
  if (!pedido || pedido.intragrupo) return;
  if (!["CONFIRMADO", "EM_AGENDAMENTO", "CONCLUIDO"].includes(pedido.status)) return;
  const valor = decimalToNumber(pedido.valorTotal);
  if (valor <= 0) return;

  const [contaCli, contaMat] = await Promise.all([
    garantirContaClienteReceber(pedido.empresaId, pedido.clienteId),
    garantirContaMaterialEntregarCliente(pedido.empresaId, pedido.clienteId),
  ]);
  if (!contaCli || !contaMat) return;

  // Modelo clássico "venda a entregar": na confirmação reconhece o direito a
  // receber e a obrigação de entregar — D Clientes a Receber / C Material a
  // Entregar, pelo valor total. Receita só na entrega (contabilizarReceitaMinuta).
  // Histórico no padrão do razão: pedido · cliente · itens (qtd × produto ×
  // preço) · comodato — o comodato compõe o valorTotal lançado, então precisa
  // aparecer para a descrição bater com o valor.
  const comodatos = await prismaSemEscopo.movimentacaoComodato.findMany({
    where: { pedidoVendaId: pedido.id },
    select: { tipo: true, quantidade: true, valorUnitario: true, item: { select: { descricao: true } } },
  });
  const detalhe = [detalheItens(pedido.itens), detalheComodato(comodatos)].filter(Boolean).join("; ");
  const cli = pedido.cliente?.razaoSocial ?? "";
  const historico = `Venda (a entregar) — Pedido ${pedido.numero}${cli ? ` · ${cli}` : ""}${detalhe ? ` · ${detalhe}` : ""}`;
  await registrarLancamento({
    empresaId: pedido.empresaId, data: pedido.createdAt,
    historico, origemTipo: "VENDA", origemId: pedido.id,
    partidas: [
      { contaId: contaCli.id, tipo: "DEBITO", valor, clienteId: pedido.clienteId },
      { contaId: contaMat.id, tipo: "CREDITO", valor, clienteId: pedido.clienteId },
    ],
  });
}

/**
 * Realinha o contábil de um pedido ao cliente ATUAL após troca de cliente no
 * pedido (regra: o título segue o cliente do pedido). A idempotência de
 * `registrarLancamento` só CRIA — então é preciso apagar os lançamentos por
 * origem antes de regravar, para as partidas pegarem o novo cliente. Best-effort.
 */
export async function recontabilizarClientePedido(pedidoVendaId: string) {
  const pedido = await prismaSemEscopo.pedidoVenda.findUnique({
    where: { id: pedidoVendaId },
    select: { empresaId: true, contasReceber: { select: { id: true } }, minutas: { select: { id: true } } },
  });
  if (!pedido) return;
  const { empresaId } = pedido;
  const crIds = pedido.contasReceber.map((c) => c.id);
  const minutaIds = pedido.minutas.map((m) => m.id);

  await apagarLancamentosContabeis({ empresaId, origemTipo: "VENDA", origemId: pedidoVendaId }); // venda a entregar (pedido)
  if (crIds.length) await apagarLancamentosContabeis({ empresaId, origemTipo: { in: ["VENDA", "RECEBIMENTO"] }, origemId: { in: crIds } }); // título
  if (minutaIds.length) await apagarLancamentosContabeis({ empresaId, origemTipo: "RECEITA_ENTREGA", origemId: { in: minutaIds } }); // entrega

  // Regrava tudo a partir do estado atual (cliente novo).
  await contabilizarPedidoVenda(pedidoVendaId).catch(() => null);
  for (const m of pedido.minutas) await contabilizarReceitaMinuta(m.id).catch(() => null);
}

// ── Re-sincronização por processo (apaga e refaz a partir do estado atual) ─────
// Mesmo mecanismo do recontabilizarClientePedido, para CADA processo ligado à
// contabilidade. Deve ser chamado na EDIÇÃO de cada documento (best-effort,
// pós-commit) para o contábil nunca ficar defasado quando o fato de origem muda.

export async function recontabilizarTituloReceber(crId: string) {
  await apagarLancamentosContabeis({ origemTipo: { in: ["VENDA", "RECEBIMENTO"] }, origemId: crId });
  await contabilizarTituloReceber(crId).catch(() => null);
}
export async function recontabilizarTituloPagar(cpId: string) {
  await apagarLancamentosContabeis({ origemTipo: { in: ["COMPRA", "PAGAMENTO"] }, origemId: cpId });
  await contabilizarTituloPagar(cpId).catch(() => null);
}
export async function recontabilizarConferencia(conferenciaId: string) {
  await apagarLancamentosContabeis({ origemTipo: "ESTOQUE_ENTRADA", origemId: conferenciaId });
  await contabilizarEntradaEstoque(conferenciaId).catch(() => null);
}
export async function recontabilizarMinuta(minutaId: string) {
  await apagarLancamentosContabeis({ origemTipo: { in: ["ESTOQUE_SAIDA", "RECEITA_ENTREGA"] }, origemId: minutaId });
  await contabilizarCmvMinuta(minutaId).catch(() => null);
  await contabilizarReceitaMinuta(minutaId).catch(() => null);
}
export async function recontabilizarRequisicao(requisicaoId: string) {
  await apagarLancamentosContabeis({ origemTipo: "ESTOQUE_CONSUMO", origemId: requisicaoId });
  await contabilizarRequisicao(requisicaoId).catch(() => null);
}
export async function recontabilizarOrdemProducao(ordemId: string) {
  await apagarLancamentosContabeis({ origemTipo: "ESTOQUE_PRODUCAO", origemId: ordemId });
  await contabilizarProducaoOrdem(ordemId).catch(() => null);
}
export async function recontabilizarInventario(inventarioId: string) {
  await apagarLancamentosContabeis({ origemTipo: "ESTOQUE_AJUSTE", origemId: inventarioId });
  await contabilizarInventario(inventarioId).catch(() => null);
}
export async function recontabilizarLoteMovimentacao(loteId: string) {
  await apagarLancamentosContabeis({ origemTipo: { in: ["ESTOQUE_TRANSFERENCIA", "ESTOQUE_AJUSTE"] }, origemId: loteId });
  await contabilizarLoteMovimentacao(loteId).catch(() => null);
}

/**
 * Apaga lançamentos contábeis E suas PARTIDAS por filtro. PartidaContabil NÃO
 * tem FK em cascata no banco — apagar só o LancamentoContabil deixa partidas
 * órfãs que corrompem o balanço. Sempre apagar as partidas ANTES. Retorna a
 * quantidade de lançamentos removidos.
 *
 * `db` permite rodar DENTRO da transação que desfaz o físico (passe o `tx`),
 * tornando a limpeza atômica — se ela falhar, a exclusão inteira faz rollback e
 * não sobra órfão. Default = prismaSemEscopo (pós-commit, p/ filtros cross-empresa
 * sem empresaId, que um `tx` escopado não alcançaria).
 */
export async function apagarLancamentosContabeis(
  where: Prisma.LancamentoContabilWhereInput,
  db?: Pick<Prisma.TransactionClient, "lancamentoContabil" | "partidaContabil">,
): Promise<number> {
  const dbc = db ?? prismaSemEscopo;
  const lancs = await dbc.lancamentoContabil.findMany({ where, select: { id: true, empresaId: true, data: true, origemTipo: true } });
  if (!lancs.length) return 0;

  // Trava espelho do registrarLancamento: apagar lançamento datado em exercício
  // FECHADO alteraria silenciosamente um balanço encerrado. Recusa (o caller
  // best-effort pega o erro e pula; exclusões legítimas exigem reabrir o exercício).
  for (const empresaId of Array.from(new Set(lancs.map((l) => l.empresaId)))) {
    const fechadoAte = await exercicioFechadoAte(empresaId);
    if (!fechadoAte) continue;
    const violado = lancs.find((l) => l.empresaId === empresaId && l.origemTipo !== "ENCERRAMENTO" && l.origemTipo !== "ESTORNO" && l.data <= fechadoAte);
    if (violado) throw new PeriodoFechadoError(fechadoAte);
  }

  const ids = lancs.map((l) => l.id);
  if (db) {
    // dentro da transação do caller — os dois deletes são atômicos com o resto
    await db.partidaContabil.deleteMany({ where: { lancamentoId: { in: ids } } });
    await db.lancamentoContabil.deleteMany({ where: { id: { in: ids } } });
  } else {
    // fora de transação: embrulha os dois deletes — crash entre eles deixaria
    // lançamento sem partidas (cabeçalho fantasma no razão)
    await prismaSemEscopo.$transaction([
      prismaSemEscopo.partidaContabil.deleteMany({ where: { lancamentoId: { in: ids } } }),
      prismaSemEscopo.lancamentoContabil.deleteMany({ where: { id: { in: ids } } }),
    ]);
  }
  return ids.length;
}

/**
 * Saldo de abertura de estoque (perpétuo): contabiliza as movimentações
 * `SALDO-INICIAL` valorando cada item pela regra de custeio (acabado pelo preço
 * médio de venda; demais pelo CMPM). D Estoque (local) / C 2.3.3 Saldos de
 * Abertura. Resolve o estoque contábil negativo (saídas sem as entradas iniciais).
 * Idempotente por (empresa, ESTOQUE_AJUSTE, abertura-estoque-<empresaId>).
 */
export async function contabilizarSaldoInicialEstoque(empresaId: string) {
  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: { empresaId, tipo: "ENTRADA", documento: "SALDO-INICIAL", localEstoqueId: { not: null }, clienteDonoId: null },
    select: { itemId: true, localEstoqueId: true, quantidade: true, createdAt: true },
  });
  if (movs.length === 0) return;

  const valores = await valoresEstoqueDaEmpresa(empresaId, movs.map((m) => m.itemId));
  const porLocal = new Map<string, number>();
  let dataMin: Date | null = null;
  for (const m of movs) {
    if (!m.localEstoqueId) continue;
    const u = valores.get(m.itemId)?.valorUnitario ?? 0;
    if (!u) continue;
    porLocal.set(m.localEstoqueId, (porLocal.get(m.localEstoqueId) ?? 0) + decimalToNumber(m.quantidade) * u);
    const d = m.createdAt ? new Date(m.createdAt) : null;
    if (d && (!dataMin || d < dataMin)) dataMin = d;
  }

  const contaAbertura = await garantirContaSaldoAbertura(empresaId);
  if (!contaAbertura) return;
  const partidas: PartidaIn[] = [];
  let totalDeb = 0;
  for (const [localId, v] of Array.from(porLocal.entries())) {
    const r = Math.round(v * 100) / 100;
    if (r <= 0.005) continue;
    const cl = await garantirContaLocalNaEmpresa(empresaId, localId);
    if (!cl) return;
    partidas.push({ contaId: cl.id, tipo: "DEBITO", valor: r });
    totalDeb += r;
  }
  totalDeb = Math.round(totalDeb * 100) / 100;
  if (totalDeb <= 0.005 || partidas.length === 0) return;
  partidas.push({ contaId: contaAbertura.id, tipo: "CREDITO", valor: totalDeb });

  await registrarLancamento({
    empresaId, data: dataMin ?? new Date(),
    historico: "Saldo de abertura de estoque", origemTipo: "ESTOQUE_AJUSTE", origemId: `abertura-estoque-${empresaId}`,
    partidas,
  });
}

/** Contabiliza (idempotente) todas as contas a pagar de um pedido de compra. */
export async function contabilizarPedidoCompra(pedidoCompraId: string) {
  const cps = await prismaSemEscopo.contaPagar.findMany({ where: { pedidoCompraId }, select: { id: true } });
  for (const cp of cps) await contabilizarTituloPagar(cp.id).catch(() => null);
}

/**
 * Entrada de estoque por conferência de compra (inventário perpétuo):
 * D Estoque (conta do local) / C Fornecedor, pelo valor da NF (qtd × vlrUnitario).
 * Idempotente por (empresa, ESTOQUE_ENTRADA, conferenciaId).
 */
export async function contabilizarEntradaEstoque(conferenciaId: string) {
  const conf = await prismaSemEscopo.conferenciaCompra.findUnique({
    where: { id: conferenciaId },
    select: { id: true, empresaId: true, numero: true, fornecedorId: true, dtEmissao: true, createdAt: true, pedido: { select: { id: true, fornecedorId: true } } },
  });
  if (!conf) return;
  const fornecedorId = conf.fornecedorId ?? conf.pedido?.fornecedorId ?? null;
  if (!fornecedorId) return;

  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: { empresaId: conf.empresaId, documento: conf.numero, tipo: "ENTRADA", localEstoqueId: { not: null }, valorUnitario: { not: null } },
    select: { localEstoqueId: true, itemId: true, quantidade: true, valorUnitario: true, item: { select: { descricao: true } } },
  });
  // Valor por local (qtd × vlrUnitario).
  const porLocal = new Map<string, number>();
  for (const m of movs) {
    if (!m.localEstoqueId) continue;
    const v = decimalToNumber(m.quantidade) * decimalToNumber(m.valorUnitario);
    porLocal.set(m.localEstoqueId, (porLocal.get(m.localEstoqueId) ?? 0) + v);
  }
  const total = Array.from(porLocal.values()).reduce((s, v) => s + v, 0);
  if (total <= 0) return;

  const contaForn = await contaDoFornecedor(conf.empresaId, fornecedorId);
  if (!contaForn) return;

  // Frete/seguro/despesas e desconto do DOCUMENTO: a dívida com o fornecedor é o
  // LÍQUIDO (itens − desconto + encargos), não só os itens. O estoque continua ao
  // preço unitário; os encargos vão a "Fretes e Encargos sobre Compras" (3.3.9007)
  // e o desconto a "Descontos Obtidos" (3.1.9005). Se alguma conta não resolver,
  // cai no comportamento antigo (crédito = itens) para não desbalancear.
  const enc = await encargosConferencia(prismaSemEscopo, conf.id);
  const contaFretes = enc.encargos > 0.005 ? await garantirContaFretesSobreCompras(conf.empresaId) : null;
  const contaDescObt = enc.desconto > 0.005 ? await garantirContaDescontosObtidos(conf.empresaId) : null;
  const encargos = contaFretes ? enc.encargos : 0;
  const desconto = contaDescObt ? enc.desconto : 0;
  const liquido = r2(total - desconto + encargos);

  // Liquidação de adiantamento: se o pedido teve pagamento(s) antecipado(s) (PA)
  // já pago(s), a entrada BAIXA o adiantamento (ativo 1.1.7) em vez de creditar o
  // fornecedor, até o valor adiantado. Excedente → C Fornecedores (título normal);
  // residual do adiantamento permanece no ativo até a próxima entrega.
  const pedidoId = conf.pedido?.id ?? null;
  let adiantPago = 0;
  if (pedidoId) {
    const pas = await prismaSemEscopo.contaPagar.aggregate({
      where: { pedidoCompraId: pedidoId, antecipado: true },
      _sum: { valorPago: true },
    });
    adiantPago = decimalToNumber(pas._sum.valorPago ?? 0);
  }
  const contaAdiant = adiantPago > 0.005 ? await contaAdiantamentoDoFornecedor(conf.empresaId, fornecedorId) : null;
  const credAdiant = contaAdiant ? Math.min(liquido, adiantPago) : 0;
  const credForn = liquido - credAdiant;

  const partidas: PartidaIn[] = [];
  for (const [localId, v] of Array.from(porLocal.entries())) {
    if (v <= 0) continue;
    const cl = await contaDoLocal(conf.empresaId, localId);
    if (!cl) return; // sem conta de local → aborta (não desbalancear)
    partidas.push({ contaId: cl.id, tipo: "DEBITO", valor: v });
  }
  if (partidas.length === 0) return;
  if (encargos > 0.005) partidas.push({ contaId: contaFretes!.id, tipo: "DEBITO", valor: encargos });
  if (desconto > 0.005) partidas.push({ contaId: contaDescObt!.id, tipo: "CREDITO", valor: desconto });
  if (credAdiant > 0.005) partidas.push({ contaId: contaAdiant!.id, tipo: "CREDITO", valor: credAdiant, fornecedorId });
  if (credForn > 0.005) partidas.push({ contaId: contaForn.id, tipo: "CREDITO", valor: credForn, fornecedorId });

  // Detalhe dos itens (qtd× produto × R$ unit) p/ identificar o que entrou.
  const detItens = agruparItensParaDetalhe(movs);

  await registrarLancamento({
    empresaId: conf.empresaId, data: conf.dtEmissao ?? conf.createdAt,
    historico: `Entrada de estoque — ${conf.numero}${detItens ? ` — ${detItens}` : ""}`, origemTipo: "ESTOQUE_ENTRADA", origemId: conf.id,
    partidas,
  });
}

/**
 * Custo da venda: baixa do estoque na minuta, separando CMV (mercadoria comprada)
 * de CPV (produto acabado fabricado). Valora pela regra de custeio
 * (`valorUnitarioEstoque`): acabado pelo custo de produção quando custeado, demais
 * pelo CMPM. D 3.2.1.0001 CMV e/ou 3.2.2.0001 CPV / C Estoque (conta do local). Idempotente.
 */
export async function contabilizarCmvMinuta(minutaId: string) {
  const minuta = await prismaSemEscopo.minuta.findUnique({
    where: { id: minutaId },
    select: {
      id: true, empresaId: true, numero: true, dataEntrega: true, dataEmissao: true, createdAt: true,
      empresa: { select: { industrializa: true } },
      pedidoVenda: { select: { numero: true } },
      itens: { select: { quantidade: true, item: { select: { descricao: true } }, pedidoVendaItem: { select: { precoUnitario: true } } } },
    },
  });
  if (!minuta) return;
  // Só fábrica usa CPV; empresa de pura revenda (ex.: Cimento e Mix) lança tudo
  // em CMV mesmo que o item seja produto acabado no grupo (quem produz é a irmã).
  const usaCpv = minuta.empresa?.industrializa ?? false;

  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: { empresaId: minuta.empresaId, documento: minuta.numero, tipo: "SAIDA", localEstoqueId: { not: null } },
    select: { itemId: true, localEstoqueId: true, quantidade: true },
  });
  if (movs.length === 0) return;

  const valores = await valoresEstoqueDaEmpresa(minuta.empresaId, movs.map((m) => m.itemId));
  // Crédito de estoque por local; débito separado em CMV (mercadoria) e CPV (acabado).
  const credLocal = new Map<string, number>();
  let totalCmv = 0, totalCpv = 0;
  for (const m of movs) {
    if (!m.localEstoqueId) continue;
    const vi = valores.get(m.itemId);
    const v = decimalToNumber(m.quantidade) * (vi?.valorUnitario ?? 0);
    if (v <= 0) continue;
    credLocal.set(m.localEstoqueId, (credLocal.get(m.localEstoqueId) ?? 0) + v);
    if (usaCpv && vi?.categoria === "PRODUTO_ACABADO") totalCpv += v; else totalCmv += v;
  }
  if (totalCmv + totalCpv <= 0) return;

  const partidas: PartidaIn[] = [];
  if (totalCmv > 0.005) {
    const c = await garantirContaCmv(minuta.empresaId);
    if (!c) return;
    partidas.push({ contaId: c.id, tipo: "DEBITO", valor: totalCmv });
  }
  if (totalCpv > 0.005) {
    const c = await garantirContaCpv(minuta.empresaId);
    if (!c) return;
    partidas.push({ contaId: c.id, tipo: "DEBITO", valor: totalCpv });
  }
  for (const [localId, v] of Array.from(credLocal.entries())) {
    if (v <= 0) continue;
    const cl = await contaDoLocal(minuta.empresaId, localId);
    if (!cl) return;
    partidas.push({ contaId: cl.id, tipo: "CREDITO", valor: v });
  }

  // Histórico no padrão do razão: minuta · pedido de venda · itens (qtd× produto × R$).
  const detItens = detalheItens(minuta.itens.map((it) => ({
    quantidade: it.quantidade, precoUnitario: it.pedidoVendaItem?.precoUnitario, item: it.item,
  })));
  const pedNum = minuta.pedidoVenda?.numero;
  await registrarLancamento({
    empresaId: minuta.empresaId, data: minuta.dataEntrega ?? minuta.dataEmissao ?? minuta.createdAt,
    historico: `Custo da venda — saída ${minuta.numero}${pedNum ? ` · Pedido ${pedNum}` : ""}${detItens ? ` — ${detItens}` : ""}`, origemTipo: "ESTOQUE_SAIDA", origemId: minuta.id,
    partidas,
  });
}

/**
 * Reconhecimento de receita na entrega (CPC 47, modelo clássico): quando a minuta
 * fica ENTREGUE, baixa-se a obrigação de entregar e nasce a receita, pela fração
 * entregue de cada item (qtd minuta ÷ qtd pedido):
 *   D Material a Entregar (líquido) · D (-) Descontos Concedidos (desconto) · C Receita Bruta (bruto)
 * Líquido = valorTotal do item (autoritativo); desconto = valorDesconto; bruto =
 * líquido+desconto. O RECEBÍVEL não nasce aqui — nasceu na confirmação do pedido
 * (contabilizarVendaPedido). Idempotente por (empresa, RECEITA_ENTREGA, minutaId).
 */
export async function contabilizarReceitaMinuta(minutaId: string) {
  const minuta = await prismaSemEscopo.minuta.findUnique({
    where: { id: minutaId },
    select: {
      id: true, empresaId: true, numero: true, status: true, dataEntrega: true, dataEmissao: true, createdAt: true, pedidoVendaId: true, tipo: true,
      pedidoVenda: { select: { numero: true, clienteId: true, valorFrete: true, pdvChave: true, cliente: { select: { razaoSocial: true } }, contasReceber: { select: { numero: true } } } },
      itens: { select: { quantidade: true, item: { select: { descricao: true } }, pedidoVendaItem: { select: { quantidade: true, precoUnitario: true, valorTotal: true, valorDesconto: true } } } },
    },
  });
  if (!minuta || minuta.status !== "ENTREGUE") return;

  // Líquido e desconto entregues, proporcionais à fração entregue de cada item.
  let liquido = 0, desconto = 0;
  for (const it of minuta.itens) {
    const pvi = it.pedidoVendaItem;
    if (!pvi) continue;
    const qPed = decimalToNumber(pvi.quantidade);
    if (qPed <= 0) continue;
    const frac = decimalToNumber(it.quantidade) / qPed;
    liquido += decimalToNumber(pvi.valorTotal) * frac;
    desconto += decimalToNumber(pvi.valorDesconto) * frac;
  }
  // Frete de pedido do PDV: receita junto com a 1ª minuta de entrega (senão
  // ficaria parado em Material a Entregar, que recebeu o título inteiro).
  const fretePdv = decimalToNumber(minuta.pedidoVenda?.valorFrete ?? 0);
  if (minuta.tipo === "ENTREGA" && minuta.pedidoVenda?.pdvChave && fretePdv > 0.005) {
    const primeira = await prismaSemEscopo.minuta.findFirst({
      where: { pedidoVendaId: minuta.pedidoVendaId, tipo: "ENTREGA", status: { not: "CANCELADA" } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true },
    });
    if (primeira?.id === minuta.id) liquido += fretePdv;
  }
  liquido = Math.round(liquido * 100) / 100;
  desconto = Math.round(desconto * 100) / 100;
  const bruto = Math.round((liquido + desconto) * 100) / 100;
  if (bruto <= 0.005) return;

  const clienteId = minuta.pedidoVenda?.clienteId ?? null;
  const [contaMat, contaReceita, contaDesc] = await Promise.all([
    clienteId ? garantirContaMaterialEntregarCliente(minuta.empresaId, clienteId) : garantirContaMaterialEntregar(minuta.empresaId),
    garantirContaReceitaFallback(minuta.empresaId),                 // Receita BRUTA unificada (3.1.9002)
    desconto > 0.005 ? garantirContaDescontoConcedido(minuta.empresaId) : Promise.resolve(null),
  ]);
  if (!contaMat || !contaReceita) return;

  // Histórico no padrão do razão: minuta · pedido · CR(s) · cliente · itens entregues.
  const detalhe = detalheItens(minuta.itens.map((it) => ({
    quantidade: it.quantidade, precoUnitario: it.pedidoVendaItem?.precoUnitario, item: it.item,
  })));
  const pedNum = minuta.pedidoVenda?.numero;
  const crNums = (minuta.pedidoVenda?.contasReceber ?? []).map((c) => c.numero).join(", ");
  const cli = minuta.pedidoVenda?.cliente?.razaoSocial ?? "";
  const hist = `Receita na entrega — Minuta ${minuta.numero}`
    + (pedNum ? ` · Pedido ${pedNum}` : "")
    + (crNums ? ` · ${crNums}` : "")
    + (cli ? ` · ${cli}` : "")
    + (detalhe ? ` · ${detalhe}` : "");
  // Reconhecimento de receita na entrega (CPC 47): baixa o passivo Material a
  // Entregar (líquido) e credita a Receita BRUTA, separando o desconto na conta
  // redutora. O RECEBÍVEL não nasce aqui — nasce com o título (ver
  // contabilizarTituloReceber), para o contábil bater com o financeiro.
  const partidas: PartidaIn[] = [
    { contaId: contaMat.id, tipo: "DEBITO", valor: liquido, clienteId },
    { contaId: contaReceita.id, tipo: "CREDITO", valor: bruto },
  ];
  if (desconto > 0.005 && contaDesc) {
    partidas.push({ contaId: contaDesc.id, tipo: "DEBITO", valor: desconto });
  } else if (desconto > 0.005) {
    // sem conta de desconto resolvida: receita pelo líquido (não desbalancear)
    partidas[1] = { contaId: contaReceita.id, tipo: "CREDITO", valor: liquido };
  }

  await registrarLancamento({
    empresaId: minuta.empresaId, data: minuta.dataEntrega ?? minuta.dataEmissao ?? minuta.createdAt,
    historico: hist, origemTipo: "RECEITA_ENTREGA", origemId: minuta.id,
    partidas,
  });
}

/**
 * Espelho contábil de uma TRANSFERÊNCIA entre contas (par de LancamentoFinanceiro
 * tipo TRANSFERENCIA, pernas cruzadas por transferenciaParId; origem negativa,
 * destino positiva): D conta destino / C conta origem, pelo valor. Cobre também o
 * repasse de cartão (conta da administradora 1.1.8 → banco 1.1.1). Idempotente
 * por (empresa, TRANSFERENCIA_CAIXA, id da perna de ORIGEM) — aceita qualquer
 * perna como argumento. Best-effort: pula par incompleto/cross-empresa/conta sem
 * analítica.
 */
export async function contabilizarTransferencia(lancamentoId: string) {
  const lf = await prismaSemEscopo.lancamentoFinanceiro.findUnique({
    where: { id: lancamentoId },
    select: { id: true, empresaId: true, tipo: true, valor: true, dataLancamento: true, descricao: true, contaBancariaId: true, transferenciaParId: true },
  });
  if (!lf || lf.tipo !== "TRANSFERENCIA" || !lf.transferenciaParId) return;
  const par = await prismaSemEscopo.lancamentoFinanceiro.findUnique({
    where: { id: lf.transferenciaParId },
    select: { id: true, empresaId: true, valor: true, contaBancariaId: true },
  });
  if (!par || par.empresaId !== lf.empresaId) return;
  const vLf = decimalToNumber(lf.valor);
  const vPar = decimalToNumber(par.valor);
  if (vLf === 0 || vPar === 0 || Math.sign(vLf) === Math.sign(vPar)) return; // par inválido
  const origem = vLf < 0 ? lf : par;
  const destino = vLf < 0 ? par : lf;
  const valor = r2(Math.abs(vLf));
  if (valor <= 0.005) return;
  const [cOri, cDest] = await Promise.all([
    garantirContaContabilBanco(origem.contaBancariaId),
    garantirContaContabilBanco(destino.contaBancariaId),
  ]);
  if (!cOri || !cDest || cOri.id === cDest.id) return;
  await registrarLancamento({
    empresaId: lf.empresaId, data: lf.dataLancamento,
    historico: (lf.descricao?.trim() ? `Transferência — ${lf.descricao.trim()}` : "Transferência entre contas"),
    origemTipo: "TRANSFERENCIA_CAIXA", origemId: origem.id,
    partidas: [
      { contaId: cDest.id, tipo: "DEBITO", valor },
      { contaId: cOri.id, tipo: "CREDITO", valor },
    ],
  });
}

/**
 * Devolução de venda (dois lançamentos, idempotentes por origem DEVOLUCAO):
 *  1) `devolucaoId` — estorno da RECEITA: D (-) Devoluções de Vendas (3.1.9006)
 *     pelo valor devolvido, contra a forma de liquidação — C Clientes a Receber
 *     (parcela abatida de CR aberta, `valorAbatidoCr`), C Caixa/Banco (estorno em
 *     dinheiro, pelos LancamentoFinanceiro com devolucaoId) e C Créditos de
 *     Clientes a Utilizar (resíduo — vale de CRÉDITO/TROCA).
 *  2) `<devolucaoId>#custo` — retorno do estoque AO CUSTO: D Estoque (conta do
 *     local) / C CPV (acabado de fábrica) e/ou CMV, revertendo o custo da venda
 *     pelos movimentos ENTRADA da devolução (valorUnitario = custo aplicado na rota).
 */
export async function contabilizarDevolucao(devolucaoId: string) {
  const dev = await prismaSemEscopo.devolucao.findUnique({
    where: { id: devolucaoId },
    select: {
      id: true, empresaId: true, numero: true, clienteId: true, data: true, valorTotal: true,
      tipoResolucao: true, status: true, valorAbatidoCr: true, createdAt: true,
    },
  });
  if (!dev || dev.status === "CANCELADA") return;
  const valor = decimalToNumber(dev.valorTotal);

  // 1) Estorno da receita, contra a liquidação da devolução.
  if (valor > 0.005) {
    const [contaDev, contaCli, contaCred] = await Promise.all([
      garantirContaDevolucaoVendas(dev.empresaId),
      garantirContaClienteReceber(dev.empresaId, dev.clienteId),
      garantirContaCreditosClientes(dev.empresaId),
    ]);
    if (contaDev) {
      const partidas: PartidaIn[] = [{ contaId: contaDev.id, tipo: "DEBITO", valor, clienteId: dev.clienteId }];
      let coberto = 0;
      const abatido = Math.min(r2(decimalToNumber(dev.valorAbatidoCr ?? 0)), valor);
      if (abatido > 0.005 && contaCli) {
        partidas.push({ contaId: contaCli.id, tipo: "CREDITO", valor: abatido, clienteId: dev.clienteId });
        coberto = abatido;
      }
      // Dinheiro devolvido: pelas contas bancárias reais das saídas de caixa da devolução.
      const saidas = await prismaSemEscopo.lancamentoFinanceiro.findMany({
        where: { devolucaoId: dev.id, tipo: "DESPESA" }, select: { contaBancariaId: true, valor: true },
      });
      const porBanco = new Map<string, number>();
      for (const lf of saidas) porBanco.set(lf.contaBancariaId, (porBanco.get(lf.contaBancariaId) ?? 0) + decimalToNumber(lf.valor));
      for (const [cbId, v] of Array.from(porBanco.entries())) {
        const cb = await contaDoBanco(dev.empresaId, cbId);
        if (!cb) continue;
        const vv = Math.min(r2(v), r2(valor - coberto));
        if (vv <= 0.005) continue;
        partidas.push({ contaId: cb.id, tipo: "CREDITO", valor: vv });
        coberto = r2(coberto + vv);
      }
      // Resíduo vira vale do cliente (resolução CRÉDITO/TROCA).
      const residuo = r2(valor - coberto);
      if (residuo > 0.005 && contaCred) partidas.push({ contaId: contaCred.id, tipo: "CREDITO", valor: residuo, clienteId: dev.clienteId });
      if (partidas.length >= 2) {
        await registrarLancamento({
          empresaId: dev.empresaId, data: dev.data ?? dev.createdAt,
          historico: `Devolução de venda — ${dev.numero}`,
          origemTipo: "DEVOLUCAO", origemId: dev.id, partidas,
        });
      }
    }
  }

  // 2) Retorno do estoque ao custo (reverte CPV/CMV da venda).
  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: { empresaId: dev.empresaId, devolucaoId: dev.id, tipo: "ENTRADA", localEstoqueId: { not: null }, clienteDonoId: null },
    select: { itemId: true, localEstoqueId: true, quantidade: true, valorUnitario: true, item: { select: { categoriaEstoque: true } } },
  });
  if (movs.length === 0) return;
  const empresa = await prismaSemEscopo.empresa.findUnique({ where: { id: dev.empresaId }, select: { industrializa: true } });
  const usaCpv = empresa?.industrializa ?? false;
  const debLocal = new Map<string, number>();
  let totCmv = 0, totCpv = 0;
  for (const m of movs) {
    if (!m.localEstoqueId) continue;
    const custo = m.valorUnitario != null ? decimalToNumber(m.valorUnitario) : 0;
    const v = decimalToNumber(m.quantidade) * custo;
    if (v <= 0) continue;
    debLocal.set(m.localEstoqueId, (debLocal.get(m.localEstoqueId) ?? 0) + v);
    if (usaCpv && m.item?.categoriaEstoque === "PRODUTO_ACABADO") totCpv += v; else totCmv += v;
  }
  if (totCmv + totCpv <= 0.005) return;
  const partidas: PartidaIn[] = [];
  for (const [localId, v] of Array.from(debLocal.entries())) {
    const cl = await contaDoLocal(dev.empresaId, localId);
    if (!cl) return; // sem conta de local → aborta (não desbalancear)
    partidas.push({ contaId: cl.id, tipo: "DEBITO", valor: v });
  }
  if (totCmv > 0.005) {
    const c = await garantirContaCmv(dev.empresaId);
    if (!c) return;
    partidas.push({ contaId: c.id, tipo: "CREDITO", valor: totCmv });
  }
  if (totCpv > 0.005) {
    const c = await garantirContaCpv(dev.empresaId);
    if (!c) return;
    partidas.push({ contaId: c.id, tipo: "CREDITO", valor: totCpv });
  }
  await registrarLancamento({
    empresaId: dev.empresaId, data: dev.data ?? dev.createdAt,
    historico: `Devolução de venda (retorno ao estoque) — ${dev.numero}`,
    origemTipo: "DEVOLUCAO", origemId: `${dev.id}#custo`, partidas,
  });
}

export async function recontabilizarDevolucao(devolucaoId: string) {
  await apagarLancamentosContabeis({ origemTipo: "DEVOLUCAO", origemId: { in: [devolucaoId, `${devolucaoId}#custo`] } });
  await contabilizarDevolucao(devolucaoId).catch(() => null);
}

// ── Movimentos de estoque não-comerciais (produção/consumo/ajuste/transferência) ──
// Núcleo compartilhado: valora os movimentos ao CMPM, agrega a variação por local
// e monta um lançamento balanceado. A perna de estoque (1.1.3 do local) recebe
// débito quando o saldo sobe e crédito quando desce; a contrapartida vai para a
// conta de resultado indicada (positivo = estoque subiu; negativo = estoque desceu).
// Em transferência (`semContrapartida`), as pernas de estoque se balanceiam sozinhas.

type MovIn = { itemId: string; localEstoqueId: string | null; tipo: string; quantidade: unknown; saldoAntes?: unknown; saldoDepois?: unknown; clienteDonoId?: string | null };

async function postMovimentosEstoque(opts: {
  empresaId: string;
  data: Date;
  historico: string;
  origemTipo: OrigemIn;
  origemId: string;
  movs: MovIn[];
  contaPositivoId?: string | null; // creditada quando o estoque sobe
  contaNegativoId?: string | null; // debitada quando o estoque desce
  naturezaContrapartidaId?: string | null; // dimensão natureza na contrapartida (ex.: CIF)
  semContrapartida?: boolean; // transferência: estoque ↔ estoque
  // Locais de PCP (Produto Acabado / WIP): a contrapartida NÃO é Sobras/Perdas de
  // inventário — produção que ENTRA capitaliza (C PEP) e baixa de acabado vira CPV
  // (D CPV). Quando informado, esses locais usam contaPcpEntrada/contaPcpSaida em
  // vez de contaPositivo/contaNegativo; os demais seguem normal. Opt-in.
  pcpLocalIds?: Set<string>;
  contaPcpEntradaId?: string | null; // creditada quando PA sobe (PEP 1.1.3.0005.0001)
  contaPcpSaidaId?: string | null;   // debitada quando PA desce (CPV 3.2.2.0001)
}) {
  const { empresaId, movs } = opts;
  // Só estoque próprio compõe o ativo (ignora estoque de terceiros).
  const proprios = movs.filter((m) => m.localEstoqueId && !m.clienteDonoId);
  if (proprios.length === 0) return;

  const itemIds = Array.from(new Set(proprios.map((m) => m.itemId)));
  const valores = await valoresEstoqueDaEmpresa(empresaId, itemIds);

  // Variação de valor (signed) por local — acabado pelo preço médio de venda, demais pelo CMPM.
  const porLocal = new Map<string, number>();
  for (const m of proprios) {
    if (!m.localEstoqueId) continue;
    const custo = valores.get(m.itemId)?.valorUnitario ?? 0;
    if (!custo) continue; // sem valor → não compõe
    // Direção do AJUSTE pelo sinal de (saldoDepois − saldoAntes); demais pelo tipo.
    let sinal = 0;
    if (m.tipo === "ENTRADA") sinal = 1;
    else if (m.tipo === "SAIDA") sinal = -1;
    else sinal = decimalToNumber(m.saldoDepois) >= decimalToNumber(m.saldoAntes) ? 1 : -1;
    const v = sinal * decimalToNumber(m.quantidade) * custo;
    porLocal.set(m.localEstoqueId, (porLocal.get(m.localEstoqueId) ?? 0) + v);
  }

  // Contrapartida agregada POR CONTA (estoque sobe → crédito; desce → débito).
  // Locais PCP usam PEP/CPV; os demais, Sobras/Perdas (ou a conta única do caller).
  const contrapCredito = new Map<string, number>();
  const contrapDebito = new Map<string, number>();
  const partidas: PartidaIn[] = [];
  for (const [localId, v] of Array.from(porLocal.entries())) {
    if (Math.abs(v) < 0.005) continue;
    const cl = await garantirContaLocalNaEmpresa(empresaId, localId);
    if (!cl) return; // sem conta de local → aborta (não desbalancear)
    const ehPcp = opts.pcpLocalIds?.has(localId) ?? false;
    if (v > 0) {
      partidas.push({ contaId: cl.id, tipo: "DEBITO", valor: v });
      if (!opts.semContrapartida) {
        const cp = ehPcp ? opts.contaPcpEntradaId : opts.contaPositivoId; // PEP ou Sobras
        if (!cp) return;
        contrapCredito.set(cp, (contrapCredito.get(cp) ?? 0) + v);
      }
    } else {
      partidas.push({ contaId: cl.id, tipo: "CREDITO", valor: -v });
      if (!opts.semContrapartida) {
        const cp = ehPcp ? opts.contaPcpSaidaId : opts.contaNegativoId; // CPV ou Perdas
        if (!cp) return;
        contrapDebito.set(cp, (contrapDebito.get(cp) ?? 0) + -v);
      }
    }
  }
  if (partidas.length === 0) return;

  if (!opts.semContrapartida) {
    for (const [contaId, val] of Array.from(contrapCredito.entries())) {
      if (val > 0.005) partidas.push({ contaId, tipo: "CREDITO", valor: val, naturezaId: opts.naturezaContrapartidaId ?? undefined });
    }
    for (const [contaId, val] of Array.from(contrapDebito.entries())) {
      if (val > 0.005) partidas.push({ contaId, tipo: "DEBITO", valor: val, naturezaId: opts.naturezaContrapartidaId ?? undefined });
    }
  }

  await registrarLancamento({
    empresaId, data: opts.data, historico: opts.historico,
    origemTipo: opts.origemTipo, origemId: opts.origemId, partidas,
  });
}

/**
 * Produção (PCP): material flui matéria-prima → PEP → produto acabado. Não toca
 * resultado (o P&L só aparece no CPV da venda). Os locais de WIP por fase rolam
 * TODOS para a conta PEP-MD (1.1.3.0005.0001): assim a TRANSIÇÃO entre estágios
 * (entra e sai do mesmo PEP) se anula e NÃO gera partida — o estágio é DIMENSÃO,
 * nunca conta. Sobra o líquido: D PA / C MP (ou D PEP-MD residual / C MP se a OP
 * não chegou ao acabado). Só ao concluir a ordem; idempotente por (empresa,
 * ESTOQUE_PRODUCAO, ordemId).
 */
export async function contabilizarProducaoOrdem(ordemId: string) {
  const ordem = await prismaSemEscopo.ordemProducao.findUnique({
    where: { id: ordemId },
    select: { id: true, numero: true, status: true, updatedAt: true, estadoAtual: true },
  });
  if (!ordem || ordem.status !== "CONCLUIDA") return;

  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: {
      ordemProducaoId: ordemId, localEstoqueId: { not: null }, clienteDonoId: null, tipo: { in: ["ENTRADA", "SAIDA"] },
      // Consumo de insumos de queima (CIF) já é contabilizado por apontarMisturaCif
      // (D CIF a Apropriar / C local) — reconsumi-lo aqui dobraria o crédito do local.
      NOT: { observacoes: { contains: "(CIF queima)" } },
    },
    select: { itemId: true, localEstoqueId: true, tipo: true, quantidade: true, empresaId: true },
  });
  if (movs.length === 0) return;
  const empresaId = movs[0].empresaId;

  // Valoração por CMPM + resolução da conta de cada local (WIP → PEP-MD).
  const itemIds = Array.from(new Set(movs.map((m) => m.itemId)));
  const localIds = Array.from(new Set(movs.map((m) => m.localEstoqueId).filter((x): x is string => !!x)));
  const [valores, locais, pepMd] = await Promise.all([
    valoresEstoqueDaEmpresa(empresaId, itemIds),
    prismaSemEscopo.localEstoque.findMany({ where: { id: { in: localIds } }, select: { id: true, categoriasAceitas: true } }),
    contaPorCodigo(empresaId, "1.1.3.0005.0001"),
  ]);
  const contaPorLocal = new Map<string, string>();
  for (const l of locais) {
    const ehWip = ((l.categoriasAceitas as string[] | null) ?? []).includes("WIP");
    const conta = ehWip ? pepMd : await garantirContaLocalNaEmpresa(empresaId, l.id);
    if (conta) contaPorLocal.set(l.id, conta.id);
  }
  const pepMdId = pepMd?.id ?? null;

  // Variação de valor por CONTA (transições intra-PEP se anulam).
  const porConta = new Map<string, number>();
  for (const m of movs) {
    if (!m.localEstoqueId) continue;
    const contaId = contaPorLocal.get(m.localEstoqueId);
    if (!contaId) continue;
    const custo = valores.get(m.itemId)?.valorUnitario ?? 0;
    if (!custo) continue;
    const v = (m.tipo === "ENTRADA" ? 1 : -1) * decimalToNumber(m.quantidade) * custo;
    porConta.set(contaId, (porConta.get(contaId) ?? 0) + v);
  }

  const partidas: PartidaIn[] = [];
  for (const [contaId, v] of Array.from(porConta.entries())) {
    if (Math.abs(v) < EPS) continue; // estágio↔estágio no mesmo PEP-MD → sem partida
    const estagio = contaId === pepMdId ? ordem.estadoAtual : undefined; // resíduo de WIP leva o estágio
    partidas.push(v > 0
      ? { contaId, tipo: "DEBITO", valor: Math.round(v * 100) / 100, estagio }
      : { contaId, tipo: "CREDITO", valor: Math.round(-v * 100) / 100, estagio });
  }
  if (partidas.length < 2) return; // nada líquido a lançar (tudo se anulou)

  await registrarLancamento({
    empresaId, data: ordem.updatedAt, historico: `Produção — ${ordem.numero}`,
    origemTipo: "ESTOQUE_PRODUCAO", origemId: ordemId, partidas,
  });
}

// ── CIF (Custos Indiretos de Fabricação) — custo REAL ──────────────────────────
// O CIF real acumula em "CIF a Apropriar" (1.1.4.0001, ativo) e, no fechamento, é
// apropriado ao PEP-CIF (1.1.3.0005.0003) com a dimensão estágio=queimado, zerando
// a conta de staging. Estágio é DIMENSÃO da partida, nunca conta.

/**
 * Consumo de combustível/insumos de queima do estoque para a produção:
 * D 1.1.4.0001 CIF a Apropriar (natureza) / C 1.1.3.0002 Estoque de Insumos.
 * `origemId` é o id do fato (requisição/baixa); idempotente por (empresa, ESTOQUE_CONSUMO, CIF-CONSUMO-<id>).
 */
export async function contabilizarConsumoCif(input: {
  empresaId: string; data: Date; valor: number; origemId: string; historico: string; naturezaId?: string | null;
}) {
  const valor = Math.round(input.valor * 100) / 100;
  if (valor <= EPS) return;
  const [cifAprop, estInsumos] = await Promise.all([
    contaPorCodigo(input.empresaId, "1.1.4.0001"),
    contaPorCodigo(input.empresaId, "1.1.3.0002"),
  ]);
  if (!cifAprop || !estInsumos) return; // contas do plano não encontradas → não lança
  await registrarLancamento({
    empresaId: input.empresaId, data: input.data, historico: input.historico,
    origemTipo: "ESTOQUE_CONSUMO", origemId: `CIF-CONSUMO-${input.origemId}`,
    partidas: [
      { contaId: cifAprop.id, tipo: "DEBITO", valor, naturezaId: input.naturezaId ?? null },
      { contaId: estInsumos.id, tipo: "CREDITO", valor },
    ],
  });
}

/**
 * Apropriação do CIF ao PEP no fechamento (CUSTO REAL): apropria o saldo devedor
 * acumulado em CIF a Apropriar, zerando-o exatamente.
 * D 1.1.3.0005.0003 PEP-CIF (estagio=queimado) / C 1.1.4.0001 CIF a Apropriar.
 * Validação: não apropriar mais que o saldo pendente.
 */
export async function apropriarCifAoPep(input: {
  empresaId: string; data: Date; periodo?: string; valor?: number; criadoPor?: string | null;
}): Promise<{ apropriado: number; pendente: number }> {
  const [cifAprop, pepCif] = await Promise.all([
    contaPorCodigo(input.empresaId, "1.1.4.0001"),
    contaPorCodigo(input.empresaId, "1.1.3.0005.0003"),
  ]);
  if (!cifAprop || !pepCif) throw new Error("Contas de CIF (1.1.4.0001 / 1.1.3.0005.0003) não encontradas.");

  // Saldo devedor pendente em CIF a Apropriar (débito − crédito).
  const grupos = await prismaSemEscopo.partidaContabil.groupBy({ by: ["tipo"], where: { contaId: cifAprop.id }, _sum: { valor: true } });
  let pendente = 0;
  for (const g of grupos) pendente += g.tipo === "DEBITO" ? decimalToNumber(g._sum.valor ?? 0) : -decimalToNumber(g._sum.valor ?? 0);
  pendente = Math.round(pendente * 100) / 100;

  const valor = input.valor != null ? Math.round(input.valor * 100) / 100 : pendente;
  if (valor <= EPS) return { apropriado: 0, pendente };
  if (valor > pendente + EPS) throw new Error(`Apropriação (R$ ${valor.toFixed(2)}) maior que o saldo de CIF a Apropriar (R$ ${pendente.toFixed(2)}).`);

  const periodo = input.periodo ?? "";
  await registrarLancamento({
    empresaId: input.empresaId, data: input.data, criadoPor: input.criadoPor ?? null,
    historico: `Apropriação de CIF ao PEP${periodo ? ` — ${periodo}` : ""}`,
    origemTipo: "ESTOQUE_PRODUCAO", origemId: `CIF-APROP-${periodo}-${input.data.getTime()}`,
    partidas: [
      { contaId: pepCif.id, tipo: "DEBITO", valor, estagio: "QUEIMADO" },
      { contaId: cifAprop.id, tipo: "CREDITO", valor },
    ],
  });
  return { apropriado: valor, pendente };
  // EXTENSÃO (predeterminado — NÃO implementado): em vez do saldo real, lançar
  // D PEP-CIF / C 1.1.4.0002 CIF Aplicado pela taxa × base e tratar a variação
  // (real − aplicado) no fechamento.
}

/**
 * ABSORÇÃO de conversão (MOD + CIF) ao estoque produzido — "apropriar os custos"
 * ao WIP/PA no fechamento da competência. Move os pools REAIS de PEP-MOD
 * (1.1.3.0005.0002) e PEP-CIF (1.1.3.0005.0003) para dentro do custo dos itens
 * produzidos no mês, por rateio de volume ANCORADO nas bases dos pools (não % linear):
 *  - Térmico (biomassa+combustível+energia, fração vinda do ParametroCusteio) → só
 *    seco+queimado (o que passou pela secagem/queima); WIP úmido NÃO carrega térmico.
 *  - CIF geral (MOI+depreciação) e MOD → volume total produzido.
 * Sobe o CMPM de cada item (material → material+conversão) e lança
 * D estoque (PEP-MD p/ WIP, PA p/ acabado) / C PEP-MOD + C PEP-CIF, zerando os pools.
 * Idempotente por (empresa, ESTOQUE_PRODUCAO, ABSORCAO-<competencia>).
 */
export async function absorverConversaoAoEstoque(input: {
  empresaId: string; data: Date; competencia: Date; criadoPor?: string | null;
}): Promise<{ modAbsorvido: number; cifAbsorvido: number; volumeTotal: number; volumeSecoQueimado: number }> {
  const { empresaId } = input;
  const vazio = { modAbsorvido: 0, cifAbsorvido: 0, volumeTotal: 0, volumeSecoQueimado: 0 };
  const [pepMod, pepCif, pepMd, contaPA] = await Promise.all([
    contaPorCodigo(empresaId, "1.1.3.0005.0002"),
    contaPorCodigo(empresaId, "1.1.3.0005.0003"),
    contaPorCodigo(empresaId, "1.1.3.0005.0001"),
    contaPorCodigo(empresaId, "1.1.3.0003"),
  ]);
  if (!pepMod || !pepCif || !pepMd || !contaPA) throw new Error("Contas de PEP/PA não encontradas.");

  const ini = new Date(Date.UTC(input.competencia.getUTCFullYear(), input.competencia.getUTCMonth(), 1));
  const fim = new Date(Date.UTC(input.competencia.getUTCFullYear(), input.competencia.getUTCMonth() + 1, 1));

  // Pool de conversão APROPRIADO na competência = Σ dos DÉBITOS datados no mês em
  // PEP-MOD/PEP-CIF (folha do mês + apropriação de CIF do mês). Não usa o saldo
  // total acumulado (misturaria meses); os créditos (as próprias absorções) não
  // entram → idempotente por mês mesmo re-rodando.
  const poolDebMes = async (contaId: string) => {
    const g = await prismaSemEscopo.partidaContabil.aggregate({
      _sum: { valor: true },
      where: { contaId, tipo: "DEBITO", lancamento: { data: { gte: ini, lt: fim } } },
    });
    return Math.round(decimalToNumber(g._sum.valor ?? 0) * 100) / 100;
  };
  const poolMod = await poolDebMes(pepMod.id);
  const poolCifTotal = await poolDebMes(pepCif.id);
  if (poolMod <= EPS && poolCifTotal <= EPS) return vazio;

  // Fração térmica do CIF pela composição do ParametroCusteio (não inventa %).
  const params = await prismaSemEscopo.parametroCusteio.findFirst({ where: { empresaId, competencia: ini } });
  const dias = params?.diasTrabalhados ?? DIAS_TRABALHADOS_DEFAULT;
  const termicoBase = decimalToNumber(params?.biomassaDia ?? 0) * dias + decimalToNumber(params?.combustivelDia ?? 0) * dias + decimalToNumber(params?.energiaMes ?? 0);
  const geralBase = decimalToNumber(params?.folhaMoiMes ?? 0) + decimalToNumber(params?.depreciacaoMes ?? 0);
  const cifBase = termicoBase + geralBase;
  const fracTermico = cifBase > 0 ? termicoBase / cifBase : 0;
  const cifTermico = Math.round(poolCifTotal * fracTermico * 100) / 100;
  const cifGeral = Math.round((poolCifTotal - cifTermico) * 100) / 100;

  // Volumes produzidos na competência — considera AS DUAS formas de lançar produção:
  //  (1) manual: ENTRADA de PRODUTO_ACABADO num local de PA, sem OP;
  //  (2) por OP: ENTRADA com ordemProducaoId — mas uma OP gera ENTRADA em CADA
  //      estágio (úmido→seco→queimado→acabado): contar todas multiplicaria a mesma
  //      peça física por estágio e debitaria conversão em WIP já consumido dentro
  //      do próprio mês (resíduo permanente em PEP-MD + CMPM do WIP corrompido).
  //      Conta SÓ a entrada do estágio MAIS AVANÇADO que cada OP atingiu no mês.
  const locaisPA = await prismaSemEscopo.localEstoque.findMany({ where: { categoriasAceitas: { has: "PRODUTO_ACABADO" } }, select: { id: true } });
  const paLocalIds = locaisPA.map((l) => l.id);
  const entradas = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: {
      empresaId, tipo: "ENTRADA", clienteDonoId: null, createdAt: { gte: ini, lt: fim },
      OR: [
        { ordemProducaoId: { not: null } },
        { ordemProducaoId: null, localEstoqueId: { in: paLocalIds }, item: { categoriaEstoque: "PRODUTO_ACABADO" } },
      ],
    },
    select: { itemId: true, quantidade: true, ordemProducaoId: true, item: { select: { codigo: true, categoriaEstoque: true } } },
  });
  // Estágio da entrada: acabado(3) > queimado(2) > seco(1) > úmido/outros(0).
  const estagioDe = (cod: string, acabado: boolean) =>
    acabado ? 3 : /-QUEIMADO$/i.test(cod) ? 2 : /-SECO$/i.test(cod) ? 1 : 0;
  const maxEstagioPorOp = new Map<string, number>();
  for (const m of entradas) {
    if (!m.ordemProducaoId) continue;
    const e = estagioDe(m.item?.codigo ?? "", m.item?.categoriaEstoque === "PRODUTO_ACABADO");
    maxEstagioPorOp.set(m.ordemProducaoId, Math.max(maxEstagioPorOp.get(m.ordemProducaoId) ?? 0, e));
  }
  const consideradas = entradas.filter((m) => {
    if (!m.ordemProducaoId) return true; // manual: entra sempre
    const e = estagioDe(m.item?.codigo ?? "", m.item?.categoriaEstoque === "PRODUTO_ACABADO");
    return e === (maxEstagioPorOp.get(m.ordemProducaoId) ?? 0);
  });
  type Prod = { itemId: string; qtd: number; secoQueimado: boolean; acabado: boolean };
  const porItem = new Map<string, Prod>();
  for (const m of consideradas) {
    const cod = m.item?.codigo ?? "";
    const acabado = m.item?.categoriaEstoque === "PRODUTO_ACABADO";
    // Acabado e WIP seco/queimado passaram pela queima → carregam térmico.
    const secoQ = acabado || /-(SECO|QUEIMADO)$/i.test(cod);
    const p = porItem.get(m.itemId) ?? { itemId: m.itemId, qtd: 0, secoQueimado: secoQ, acabado };
    p.qtd += decimalToNumber(m.quantidade);
    porItem.set(m.itemId, p);
  }
  const prods = Array.from(porItem.values()).filter((p) => p.qtd > 0);
  const volumeTotal = prods.reduce((s, p) => s + p.qtd, 0);
  const volumeSecoQueimado = prods.filter((p) => p.secoQueimado).reduce((s, p) => s + p.qtd, 0);
  if (volumeTotal <= 0) return vazio;

  // Taxas por unidade (ancoradas nas bases dos pools).
  const modRate = poolMod / volumeTotal;
  const geralRate = cifGeral / volumeTotal;
  const termicoRate = volumeSecoQueimado > 0 ? cifTermico / volumeSecoQueimado : 0;

  // Aplica CMPM por item e lança o contábil NA MESMA transação: se o lançamento
  // falhar (ex.: período fechado), o CMPM não fica aplicado sem contrapartida.
  let credMod = 0, credCif = 0;
  await prismaSemEscopo.$transaction(async (tx) => {
    const debPorConta = new Map<string, number>();
    let modAbs = 0, cifAbs = 0;
    for (const p of prods) {
      const modV = modRate * p.qtd;
      const cifV = geralRate * p.qtd + (p.secoQueimado ? termicoRate * p.qtd : 0);
      const convV = modV + cifV;
      if (convV <= 0.005) continue;
      await aplicarCmpmEmpresa(tx, empresaId, p.itemId, p.qtd, convV / p.qtd, { incluirAcabado: true });
      const contaId = p.acabado ? contaPA.id : pepMd.id;
      debPorConta.set(contaId, (debPorConta.get(contaId) ?? 0) + convV);
      modAbs += modV; cifAbs += cifV;
    }

    // Contábil: D estoque produzido / C PEP-MOD + C PEP-CIF (o arredondamento e o
    // fechamento do resíduo agora são do próprio registrarLancamento).
    const partidas: PartidaIn[] = [];
    for (const [contaId, v] of Array.from(debPorConta.entries())) {
      const r = r2(v);
      if (r > 0.005) partidas.push({ contaId, tipo: "DEBITO", valor: r, estagio: contaId === contaPA.id ? "ACABADO" : undefined });
    }
    credMod = r2(modAbs);
    credCif = r2(cifAbs);
    if (credMod > 0.005) partidas.push({ contaId: pepMod.id, tipo: "CREDITO", valor: credMod });
    if (credCif > 0.005) partidas.push({ contaId: pepCif.id, tipo: "CREDITO", valor: credCif });
    if (partidas.length >= 2) {
      const compStr = ini.toISOString().slice(0, 7);
      await registrarLancamento({
        empresaId, data: input.data, criadoPor: input.criadoPor ?? null,
        historico: `Absorção de MOD+CIF ao estoque produzido — ${compStr}`,
        origemTipo: "ESTOQUE_PRODUCAO", origemId: `ABSORCAO-${compStr}`,
        partidas,
      }, tx);
    }
  });
  return { modAbsorvido: credMod, cifAbsorvido: credCif, volumeTotal, volumeSecoQueimado };
}

/**
 * Requisição/devolução de materiais. O destino contábil de CADA item é roteado
 * por `rotearDestinoRequisicao` (o que é o item × onde é consumido):
 *  - PEP_MD  → absorve no PEP-MD (1.1.3.0005.0001) — material direto que compõe o produto;
 *  - CIF     → CIF a Apropriar (1.1.4.0001) — indireto fabril (natureza.cif OU item.fabril em centro fabril);
 *  - DESPESA → Consumo de Materiais (3.3.9001) — default.
 * Item indireto sem centro de custo (destino INDEFINIDO) cai em Despesa e é sinalizado
 * (não trava o backfill). Posta um lançamento por destino, com origemId distinto;
 * `registrarLancamento` (gerarPartidas) NÃO é alterado. Idempotente por
 * (empresa, ESTOQUE_CONSUMO, origemId).
 */
/**
 * Conta de ativo do BEM (1.2.1.NNNN) onde o capex é capitalizado. Usa
 * `Imobilizado.contaAtivoId`; se faltar, cria a analítica do bem e persiste.
 * Retorna null se o bem não existir ou o plano não estiver semeado.
 */
async function contaAtivoDoBem(imobilizadoId: string): Promise<string | null> {
  const bem = await prismaSemEscopo.imobilizado.findUnique({
    where: { id: imobilizadoId },
    select: { empresaId: true, descricao: true, contaAtivoId: true },
  });
  if (!bem) return null;
  if (bem.contaAtivoId) return bem.contaAtivoId;
  const conta = await garantirContaImobilizadoBem(bem.empresaId, bem.descricao);
  if (!conta) return null;
  await prismaSemEscopo.imobilizado.update({ where: { id: imobilizadoId }, data: { contaAtivoId: conta.id } }).catch(() => null);
  return conta.id;
}

/**
 * Baixa do componente velho numa TROCA (CPC 27, abordagem por componente):
 * D Depreciação Acumulada (o já depreciado) + D Perda na Baixa (valor contábil
 * líquido residual) / C Imobilizado do bem (custo bruto). Idempotente por
 * (empresa, BAIXA_IMOBILIZADO, `${requisicaoId}#baixa-${componenteId}`). Marca o
 * bem como BAIXADO. Guardado: pula se faltar conta do bem ou custo <= 0.
 */
async function baixarComponenteSubstituido(componenteId: string, requisicaoId: string, data: Date) {
  const bem = await prismaSemEscopo.imobilizado.findUnique({
    where: { id: componenteId },
    select: { id: true, empresaId: true, status: true, valorAquisicao: true, contaAtivoId: true, contaDepreciacaoAcumuladaId: true },
  });
  if (!bem) return;
  const bruto = decimalToNumber(bem.valorAquisicao);
  if (bruto <= 0.005) return;

  const contaBemId = bem.contaAtivoId ?? (await contaAtivoDoBem(componenteId));
  if (!contaBemId) return; // sem conta do bem → não desbalancear
  const { deprAcumId } = await garantirContasImobilizado(bem.empresaId);
  const contaDeprAcumId = bem.contaDepreciacaoAcumuladaId ?? deprAcumId;
  const contaPerda = await garantirContaPerdaBaixaImobilizado(bem.empresaId);
  if (!contaDeprAcumId || !contaPerda) return;

  // Depreciação acumulada real do bem; resíduo = valor contábil líquido.
  const ja = await prismaSemEscopo.depreciacaoLancamento.aggregate({ where: { imobilizadoId: componenteId }, _sum: { valor: true } });
  const acumulado = Math.min(decimalToNumber(ja._sum.valor ?? 0), bruto);
  const residuo = Math.round((bruto - acumulado) * 100) / 100;

  const partidas: PartidaIn[] = [{ contaId: contaBemId, tipo: "CREDITO", valor: bruto }];
  if (acumulado > 0.005) partidas.unshift({ contaId: contaDeprAcumId, tipo: "DEBITO", valor: acumulado });
  if (residuo > 0.005) partidas.unshift({ contaId: contaPerda.id, tipo: "DEBITO", valor: residuo });
  if (partidas.length < 2) return; // nada a debitar (bruto ~ 0)

  await registrarLancamento({
    empresaId: bem.empresaId, data,
    historico: `Baixa de componente substituído (troca) — ${requisicaoId.slice(-8)}`,
    origemTipo: "BAIXA_IMOBILIZADO", origemId: `${requisicaoId}#baixa-${componenteId}`,
    partidas,
  });
  if (bem.status !== "BAIXADO") {
    await prismaSemEscopo.imobilizado.update({ where: { id: componenteId }, data: { status: "BAIXADO" } }).catch(() => null);
  }
}

export async function contabilizarRequisicao(requisicaoId: string) {
  const req = await prismaSemEscopo.requisicaoMaterial.findUnique({
    where: { id: requisicaoId },
    select: {
      id: true, numero: true, status: true, updatedAt: true, localDestinoId: true,
      naturezaFinanceiraId: true, naturezaFinanceira: { select: { cif: true } },
      centroCusto: { select: { fabril: true } },
      itens: { select: { itemId: true, centroCusto: { select: { fabril: true } }, naturezaFinanceiraId: true, destinoManual: true, capitaliza: true, imobilizadoId: true, componenteSubstituidoId: true, compoeCusto: true } },
    },
  });
  if (!req || req.status !== "ATENDIDA") return;
  // Requisição de TRANSFERÊNCIA (libera p/ outro local): não é consumo/despesa — o
  // contábil (D destino / C origem) é feito pelo lote de movimentação. Limpa qualquer
  // lançamento de consumo de reprocessos anteriores e sai.
  if (req.localDestinoId) {
    for (const oid of [requisicaoId, `${requisicaoId}#pep`, `${requisicaoId}#cif`]) {
      await apagarLancamentosContabeis({ origemTipo: "ESTOQUE_CONSUMO", origemId: oid });
    }
    // Capex por bem (`#imob`/`#imob-<id>`) e baixas de componente também saem.
    const orfaos = await prismaSemEscopo.lancamentoContabil.findMany({
      where: { origemTipo: { in: ["ESTOQUE_CONSUMO", "BAIXA_IMOBILIZADO"] }, origemId: { startsWith: `${requisicaoId}#` } },
      select: { origemId: true, origemTipo: true },
    });
    for (const o of orfaos) if (o.origemId) await apagarLancamentosContabeis({ origemTipo: o.origemTipo as OrigemIn, origemId: o.origemId });
    return;
  }

  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: { documento: req.numero, localEstoqueId: { not: null }, clienteDonoId: null, tipo: { in: ["ENTRADA", "SAIDA"] } },
    select: { itemId: true, localEstoqueId: true, tipo: true, quantidade: true, empresaId: true, valorUnitario: true,
      item: { select: { descricao: true, categoriaEstoque: true, compoeCusto: true, fabril: true, capitaliza: true } } },
  });
  if (movs.length === 0) return;
  const empresaId = movs[0].empresaId;

  // Centro, destino manual e natureza POR ITEM (item-level vence o cabeçalho).
  // O destino vem das FLAGS + centro (+ destinoManual como escape); a natureza é só
  // dimensão gerencial nas partidas — NÃO roteia.
  const centroFabrilPorItem = new Map<string, boolean | null>();
  const destinoManualPorItem = new Map<string, DestinoConsumo | null>();
  const naturezaIdPorItem = new Map<string, string | null>();
  // Capitaliza da LINHA (null = herda item.capitaliza), o bem e o componente velho.
  const capitalizaLinhaPorItem = new Map<string, boolean | null>();
  const compoeCustoLinhaPorItem = new Map<string, boolean | null>();
  const imobilizadoIdPorItem = new Map<string, string | null>();
  const componenteIdPorItem = new Map<string, string | null>();
  for (const it of req.itens) {
    centroFabrilPorItem.set(it.itemId, it.centroCusto?.fabril ?? req.centroCusto?.fabril ?? null);
    destinoManualPorItem.set(it.itemId, (it.destinoManual as DestinoConsumo | null) ?? null);
    naturezaIdPorItem.set(it.itemId, it.naturezaFinanceiraId ?? req.naturezaFinanceiraId ?? null);
    capitalizaLinhaPorItem.set(it.itemId, it.capitaliza ?? null);
    compoeCustoLinhaPorItem.set(it.itemId, it.compoeCusto ?? null);
    imobilizadoIdPorItem.set(it.itemId, it.imobilizadoId ?? null);
    componenteIdPorItem.set(it.itemId, it.componenteSubstituidoId ?? null);
  }

  // Contas de destino (resolvidas uma vez).
  const [consumo, pepMd, cifAprop, imobAndamento] = await Promise.all([
    garantirContasSistemaEstoque(empresaId),
    contaPorCodigo(empresaId, "1.1.3.0005.0001"),
    contaPorCodigo(empresaId, "1.1.4.0001"),
    garantirContaImobilizadoEmAndamento(empresaId),
  ]);
  const consumoId = consumo.consumoId;

  // Agrupa os movimentos por destino roteado. Contas ausentes caem no consumo (default seguro).
  const buckets = { PEP_MD: [] as typeof movs, IMOBILIZADO: [] as typeof movs, CIF: [] as typeof movs, DESPESA: [] as typeof movs };
  const indefinidos: string[] = [];
  for (const m of movs) {
    // Flags da LINHA vencem o cadastro do item (null = herda o item). O TES preenche
    // essas flags na linha; a precedência lê a linha, nunca o TES.
    const capitalizaEfetivo = capitalizaLinhaPorItem.get(m.itemId) ?? (m.item?.capitaliza ?? false);
    const compoeCustoEfetivo = compoeCustoLinhaPorItem.get(m.itemId) ?? (m.item?.compoeCusto ?? false);
    let destino = rotearDestinoRequisicao({
      item: { categoriaEstoque: m.item?.categoriaEstoque ?? null, compoeCusto: compoeCustoEfetivo, fabril: m.item?.fabril ?? false, capitaliza: capitalizaEfetivo },
      destinoManual: destinoManualPorItem.get(m.itemId) ?? null,
      centroFabril: centroFabrilPorItem.get(m.itemId) ?? null,
    });
    if (destino === "PEP_MD" && !pepMd) destino = "DESPESA";
    if (destino === "IMOBILIZADO" && !imobAndamento) destino = "DESPESA";
    if (destino === "CIF" && !cifAprop) destino = "DESPESA";
    if (destino === "INDEFINIDO") { indefinidos.push(m.item?.descricao ?? m.itemId); destino = "DESPESA"; }
    buckets[destino].push(m);
  }
  if (indefinidos.length > 0) {
    console.warn(`[contabilizarRequisicao] ${req.numero}: ${indefinidos.length} item(ns) indireto(s) sem centro de custo (lançados como Despesa): ${indefinidos.join(", ")}`);
  }

  // Dimensão natureza no CIF: usa a natureza quando todos os itens-CIF compartilham uma só
  // (caso comum); se misturam naturezas distintas, fica null (o CIF fabril normalmente não tem natureza).
  const cifNats = new Set(buckets.CIF.map((m) => naturezaIdPorItem.get(m.itemId)).filter((x): x is string => !!x));
  const cifNatId = cifNats.size === 1 ? Array.from(cifNats)[0] : null;

  // DESPESA/PEP_MD/CIF → um lançamento por destino (origemId distinto). Bucket vazio
  // → limpa órfão de reprocesso anterior. IMOBILIZADO é tratado à parte (por bem).
  const planos: Array<{ destino: keyof typeof buckets; origemId: string; contaId: string | null | undefined; rotulo: string; natId: string | null }> = [
    { destino: "DESPESA", origemId: requisicaoId, contaId: consumoId, rotulo: "", natId: null },
    { destino: "PEP_MD", origemId: `${requisicaoId}#pep`, contaId: pepMd?.id, rotulo: " (PEP-MD)", natId: null },
    { destino: "CIF", origemId: `${requisicaoId}#cif`, contaId: cifAprop?.id, rotulo: " (CIF)", natId: cifNatId },
  ];
  for (const plano of planos) {
    const bucket = buckets[plano.destino];
    if (bucket.length === 0 || !plano.contaId) {
      await apagarLancamentosContabeis({ empresaId, origemTipo: "ESTOQUE_CONSUMO", origemId: plano.origemId });
      continue;
    }
    const det = agruparItensParaDetalhe(bucket);
    await postMovimentosEstoque({
      empresaId, data: req.updatedAt, historico: `Requisição — ${req.numero}${plano.rotulo}${det ? ` — ${det}` : ""}`,
      origemTipo: "ESTOQUE_CONSUMO", origemId: plano.origemId,
      movs: bucket, contaPositivoId: plano.contaId, contaNegativoId: plano.contaId,
      naturezaContrapartidaId: plano.natId,
    });
  }

  // ── CAPEX (IMOBILIZADO) — por BEM ────────────────────────────────────────────
  // Cada linha capex vai para a conta do SEU bem (Imobilizado.contaAtivoId); sem
  // bem informado, cai no genérico "Imobilizado em Andamento" (1.2.4). Um lançamento
  // por conta-destino (origemId `#imob-<bemId>` ou `#imob`). Idempotente + limpa os
  // órfãos de reprocessos anteriores (bens que saíram do conjunto).
  const capexPorOrigem = new Map<string, { contaId: string; movs: typeof movs; rotulo: string }>();
  for (const m of buckets.IMOBILIZADO) {
    const imobId = imobilizadoIdPorItem.get(m.itemId) ?? null;
    let contaId: string | null = null;
    let origemId = `${requisicaoId}#imob`;
    let rotulo = " (Imobilizado em Andamento)";
    if (imobId) {
      contaId = await contaAtivoDoBem(imobId);
      if (contaId) { origemId = `${requisicaoId}#imob-${imobId}`; rotulo = " (Imobilizado)"; }
    }
    if (!contaId) contaId = imobAndamento?.id ?? null; // sem bem/conta → genérico 1.2.4
    if (!contaId) continue; // sem destino → não desbalancear (fica no estoque)
    const g = capexPorOrigem.get(origemId) ?? { contaId, movs: [] as typeof movs, rotulo };
    g.movs.push(m);
    capexPorOrigem.set(origemId, g);
  }
  // Limpa lançamentos de capex de reprocessos anteriores que não estão mais no conjunto.
  const manterImob = new Set(capexPorOrigem.keys());
  const imobExistentes = await prismaSemEscopo.lancamentoContabil.findMany({
    where: { empresaId, origemTipo: "ESTOQUE_CONSUMO", origemId: { startsWith: `${requisicaoId}#imob` } },
    select: { origemId: true },
  });
  for (const e of imobExistentes) {
    if (e.origemId && !manterImob.has(e.origemId)) await apagarLancamentosContabeis({ empresaId, origemTipo: "ESTOQUE_CONSUMO", origemId: e.origemId });
  }
  for (const [origemId, g] of Array.from(capexPorOrigem.entries())) {
    const det = agruparItensParaDetalhe(g.movs);
    await postMovimentosEstoque({
      empresaId, data: req.updatedAt, historico: `Requisição — ${req.numero}${g.rotulo}${det ? ` — ${det}` : ""}`,
      origemTipo: "ESTOQUE_CONSUMO", origemId,
      movs: g.movs, contaPositivoId: g.contaId, contaNegativoId: g.contaId,
    });
  }

  // Baixa do componente velho (CPC 27) nas linhas capex que são TROCA. Distinto por bem.
  const componentesBaixa = new Set(
    buckets.IMOBILIZADO.map((m) => componenteIdPorItem.get(m.itemId)).filter((x): x is string => !!x)
  );
  for (const compId of Array.from(componentesBaixa)) {
    await baixarComponenteSubstituido(compId, requisicaoId, req.updatedAt).catch(() => null);
  }
}

/**
 * Inventário (acerto de contagem): sobra D Estoque / C Sobras (3.1.9001); perda
 * D Perdas (3.3.9002) / C Estoque. Idempotente por (empresa, ESTOQUE_AJUSTE, inventarioId).
 */
export async function contabilizarInventario(inventarioId: string) {
  const inv = await prismaSemEscopo.inventarioMaterial.findUnique({
    where: { id: inventarioId },
    select: { id: true, numero: true, status: true, empresaId: true, updatedAt: true },
  });
  if (!inv || inv.status !== "CONCLUIDO") return;

  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: { documento: inv.numero, tipo: "AJUSTE", localEstoqueId: { not: null }, clienteDonoId: null },
    select: { itemId: true, localEstoqueId: true, tipo: true, quantidade: true, saldoAntes: true, saldoDepois: true, empresaId: true },
  });
  if (movs.length === 0) return;
  const empresaId = movs[0].empresaId ?? inv.empresaId;
  const { sobrasId, perdasId } = await garantirContasSistemaEstoque(empresaId);

  await postMovimentosEstoque({
    empresaId, data: inv.updatedAt, historico: `Inventário — ${inv.numero}`,
    origemTipo: "ESTOQUE_AJUSTE", origemId: inventarioId,
    movs, contaPositivoId: sobrasId, contaNegativoId: perdasId,
  });
}

// Categorias governadas pelo PCP (custo por absorção): ficam de fora da
// reconciliação ao físico — o valor delas é construído pelas transformações
// (matéria-prima → WIP → produto acabado), não pelo CMPM.
const CATEGORIAS_PCP = new Set(["PRODUTO_ACABADO", "WIP"]);

export type ReconciliacaoEstoqueLocal = {
  localId: string;
  localNome: string;
  fisico: number;
  contabilAntes: number;
  ajuste: number; // diff aplicado (físico − contábil); 0 = nada a fazer
  // "revisar" = divergência acima do limite automático (não lançada — sinalizada
  // para conferência humana; em geral indica deslocação/erro estrutural, não drift).
  tipo: "sobra" | "perda" | "ok" | "revisar";
};

/**
 * Reconcilia o saldo CONTÁBIL de cada local de estoque ao FÍSICO (Σ qtd × CMPM),
 * postando um ESTOQUE_AJUSTE por local: sobra D Estoque / C Sobras (3.1.9001);
 * perda D Perdas (3.3.9002) / C Estoque. Locais de Produto Acabado / WIP ficam de
 * fora (custeio por absorção via PCP). Idempotente por dia (origemId com a data):
 * re-rodar no mesmo dia não duplica; após nova divergência, re-sincroniza o delta.
 */
export async function reconciliarEstoqueAoFisico(
  empresaId: string,
  opts?: { soLocalId?: string; data?: Date; criadoPor?: string | null; limiteAuto?: number },
): Promise<ReconciliacaoEstoqueLocal[]> {
  const data = opts?.data ?? new Date();
  const ymd = `${data.getFullYear()}${String(data.getMonth() + 1).padStart(2, "0")}${String(data.getDate()).padStart(2, "0")}`;

  const locais = await prismaSemEscopo.localEstoque.findMany({
    where: { empresaId, ativo: true, ...(opts?.soLocalId ? { id: opts.soLocalId } : {}) },
    select: { id: true, nome: true, categoriasAceitas: true },
  });
  if (locais.length === 0) return [];

  const contas = await prismaSemEscopo.contaContabil.findMany({
    where: { empresaId, localEstoqueId: { in: locais.map((l) => l.id) } },
    select: { id: true, localEstoqueId: true },
  });
  const contaPorLocal = new Map(contas.map((c) => [c.localEstoqueId!, c.id]));
  const { sobrasId, perdasId } = await garantirContasSistemaEstoque(empresaId);

  const resultados: ReconciliacaoEstoqueLocal[] = [];
  for (const local of locais) {
    const contaId = contaPorLocal.get(local.id);
    if (!contaId) continue; // sem conta vinculada → não reconcilia
    // Pula locais governados pelo PCP (Produto Acabado / WIP).
    if (local.categoriasAceitas.some((c) => CATEGORIAS_PCP.has(c))) continue;

    // Físico = Σ qtd × valor unitário (custo); ignora itens de categoria PCP.
    const estoques = await prismaSemEscopo.estoqueItem.findMany({
      where: { empresaId, localEstoqueId: local.id, clienteDonoId: null },
      select: { itemId: true, quantidadeAtual: true },
    });
    const valores = await valoresEstoqueDaEmpresa(empresaId, estoques.map((e) => e.itemId));
    let fisico = 0;
    for (const e of estoques) {
      const vi = valores.get(e.itemId);
      if (!vi || (vi.categoria && CATEGORIAS_PCP.has(vi.categoria))) continue;
      fisico += decimalToNumber(e.quantidadeAtual) * vi.valorUnitario;
    }
    fisico = Math.round(fisico * 100) / 100;

    // Contábil = saldo atual da conta (débito − crédito).
    const grupos = await prismaSemEscopo.partidaContabil.groupBy({
      by: ["tipo"], where: { contaId }, _sum: { valor: true },
    });
    let contabil = 0;
    for (const g of grupos) {
      const v = decimalToNumber(g._sum.valor ?? 0);
      contabil += g.tipo === "DEBITO" ? v : -v;
    }
    contabil = Math.round(contabil * 100) / 100;

    const diff = Math.round((fisico - contabil) * 100) / 100;
    if (Math.abs(diff) <= 0.01) {
      resultados.push({ localId: local.id, localNome: local.nome, fisico, contabilAntes: contabil, ajuste: 0, tipo: "ok" });
      continue;
    }
    // Trava do modo automático: divergência grande não é lançada às cegas —
    // costuma ser deslocação/erro estrutural (ex.: valor na conta errada), não
    // drift de custeio. Sinaliza p/ revisão humana.
    if (opts?.limiteAuto != null && Math.abs(diff) > opts.limiteAuto) {
      resultados.push({ localId: local.id, localNome: local.nome, fisico, contabilAntes: contabil, ajuste: diff, tipo: "revisar" });
      continue;
    }

    // Sobra (físico > contábil): D Estoque / C Sobras. Perda: D Perdas / C Estoque.
    if (diff > 0 && !sobrasId) continue;
    if (diff < 0 && !perdasId) continue;
    const partidas: PartidaIn[] = diff > 0
      ? [{ contaId, tipo: "DEBITO", valor: diff }, { contaId: sobrasId!, tipo: "CREDITO", valor: diff }]
      : [{ contaId: perdasId!, tipo: "DEBITO", valor: -diff }, { contaId, tipo: "CREDITO", valor: -diff }];

    await registrarLancamento({
      empresaId, data,
      historico: `Reconciliação do estoque ao físico — ${local.nome} (${diff > 0 ? "sobra" : "perda"} de R$ ${Math.abs(diff).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`,
      origemTipo: "ESTOQUE_AJUSTE", origemId: `reconc-estoque-${local.id}-${ymd}`,
      criadoPor: opts?.criadoPor ?? null,
      partidas,
    });
    resultados.push({ localId: local.id, localNome: local.nome, fisico, contabilAntes: contabil, ajuste: diff, tipo: diff > 0 ? "sobra" : "perda" });
  }
  return resultados;
}

/**
 * Lote de movimentação manual: ENTRADA → sobra (C 3.1.9001); SAIDA → perda
 * (D 3.3.9002); lote TRANSFERENCIA → entre contas de local (sem resultado).
 * Idempotente por (empresa, origem, loteId).
 */
export async function contabilizarLoteMovimentacao(loteId: string) {
  const lote = await prismaSemEscopo.loteMovimentacao.findUnique({
    where: { id: loteId },
    select: { id: true, numero: true, tipo: true, createdAt: true, empresaId: true, documento: true, observacoes: true },
  });
  if (!lote) return;
  // Histórico que revela a ORIGEM real (liberação de RM, etc.) em vez do genérico
  // "Movimentação manual". `observacoes` já traz "Liberação de Material RM-XXXX".
  const historico = lote.observacoes?.trim()
    || (lote.documento?.trim() ? `Movimentação — ${lote.documento.trim()}` : `Movimentação manual — ${lote.numero}`);
  const ehTransferencia = lote.tipo === "TRANSFERENCIA";
  const origemTipo = ehTransferencia ? "ESTOQUE_TRANSFERENCIA" : "ESTOQUE_AJUSTE";

  const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
    where: {
      loteId, localEstoqueId: { not: null }, clienteDonoId: null, tipo: { in: ["ENTRADA", "SAIDA"] },
      // Movimentos já contabilizados pela ORIGEM (venda → minuta CMV/CPV; compra →
      // conferência de entrada; abertura → saldo inicial de estoque) não entram
      // aqui, senão o lançamento dobra. O lote só contabiliza movimento manual
      // genuíno (produção, ajuste, transferência). OBS: `{ not: "SALDO-INICIAL" }`
      // sozinho descartaria os movimentos com documento NULL (produção) — por isso
      // o OR explícito que preserva os nulos.
      pedidoVendaItemId: null, conferenciaItemId: null,
      // Movimentos de produção (ordemProducaoId) já são contabilizados por
      // contabilizarProducaoOrdem; se a OP também agrupa num lote, o lote NÃO pode
      // recontabilizar (senão dobra D PEP / C origem — virava "perda" na reconciliação).
      ordemProducaoId: null,
      OR: [{ documento: null }, { documento: { not: "SALDO-INICIAL" } }],
    },
    select: { itemId: true, localEstoqueId: true, tipo: true, quantidade: true, empresaId: true },
  });
  // Lote 100% venda/conferência (nada manual sobrou) → remove lançamento órfão de
  // reprocessos anteriores e sai. Sem isso, a dupla contagem antiga persistiria.
  if (movs.length === 0) {
    await apagarLancamentosContabeis({ empresaId: lote.empresaId, origemTipo, origemId: loteId });
    return;
  }
  const empresaId = movs[0].empresaId;

  // Locais de PCP (Produto Acabado / WIP): a entrada de produção capitaliza (C PEP)
  // e a baixa de acabado vira CPV (D CPV) — modelo de absorção. Os demais locais
  // seguem o ajuste de inventário (Sobras/Perdas).
  const localIds = Array.from(new Set(movs.map((m) => m.localEstoqueId).filter((x): x is string => !!x)));
  const locais = await prismaSemEscopo.localEstoque.findMany({
    where: { id: { in: localIds } }, select: { id: true, categoriasAceitas: true },
  });
  const pcpLocalIds = new Set(
    locais.filter((l) => ((l.categoriasAceitas as string[] | null) ?? []).some((c) => CATEGORIAS_PCP.has(c))).map((l) => l.id),
  );

  const { sobrasId, perdasId } = ehTransferencia
    ? { sobrasId: null, perdasId: null }
    : await garantirContasSistemaEstoque(empresaId);
  const [pep, cpv] = ehTransferencia || pcpLocalIds.size === 0
    ? [null, null]
    : await Promise.all([contaPorCodigo(empresaId, "1.1.3.0005.0001"), garantirContaCpv(empresaId)]);

  await postMovimentosEstoque({
    empresaId, data: lote.createdAt, historico,
    origemTipo, origemId: loteId,
    movs, contaPositivoId: sobrasId, contaNegativoId: perdasId, semContrapartida: ehTransferencia,
    pcpLocalIds, contaPcpEntradaId: pep?.id ?? null, contaPcpSaidaId: cpv?.id ?? null,
  });
}

// ── Depreciação do imobilizado ────────────────────────────────────────────────
/** Normaliza uma data para o 1º dia do mês (00:00 UTC) — competência. */
function primeiroDiaDoMes(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/**
 * Depreciação linear de um bem para uma competência (mês). Idempotente por
 * (imobilizado, competência) via DepreciacaoLancamento e por (empresa,
 * DEPRECIACAO, depreciacaoId) no lançamento. D Despesa de Depreciação (3.3.9003)
 * / C Depreciação Acumulada (1.2.2). Retorna o valor depreciado (0 se nada).
 */
export async function contabilizarDepreciacaoMes(imobilizadoId: string, competenciaIn: Date): Promise<number> {
  const bem = await prismaSemEscopo.imobilizado.findUnique({
    where: { id: imobilizadoId },
    select: {
      id: true, empresaId: true, status: true, deprecia: true, dataAquisicao: true,
      valorAquisicao: true, valorResidual: true, vidaUtilMeses: true,
      contaDepreciacaoAcumuladaId: true, contaDespesaId: true,
    },
  });
  if (!bem || bem.status !== "ATIVO" || !bem.deprecia || bem.vidaUtilMeses <= 0) return 0;

  const competencia = primeiroDiaDoMes(competenciaIn);
  // Não deprecia antes do mês de aquisição.
  if (competencia < primeiroDiaDoMes(bem.dataAquisicao)) return 0;

  const valorDepreciavel = decimalToNumber(bem.valorAquisicao) - decimalToNumber(bem.valorResidual);
  if (valorDepreciavel <= 0) return 0;

  // Já depreciado acumulado.
  const ja = await prismaSemEscopo.depreciacaoLancamento.aggregate({
    where: { imobilizadoId }, _sum: { valor: true },
  });
  const acumulado = decimalToNumber(ja._sum.valor ?? 0);
  const restante = valorDepreciavel - acumulado;
  if (restante <= 0.005) return 0;

  // Já existe registro para esta competência? (idempotência por mês)
  const existente = await prismaSemEscopo.depreciacaoLancamento.findUnique({
    where: { imobilizadoId_competencia: { imobilizadoId, competencia } },
    select: { id: true },
  });
  if (existente) return 0;

  const mensal = Math.min(Math.round((valorDepreciavel / bem.vidaUtilMeses) * 100) / 100, restante);
  if (mensal <= 0.005) return 0;

  // Resolve contas (campos do bem; fallback para as compartilhadas semeadas).
  let contaDespesaId = bem.contaDespesaId;
  let contaDeprAcumId = bem.contaDepreciacaoAcumuladaId;
  if (!contaDespesaId || !contaDeprAcumId) {
    const c = await garantirContasImobilizado(bem.empresaId);
    contaDespesaId = contaDespesaId ?? c.despesaId;
    contaDeprAcumId = contaDeprAcumId ?? c.deprAcumId;
  }
  if (!contaDespesaId || !contaDeprAcumId) return 0;

  const depr = await prismaSemEscopo.depreciacaoLancamento.create({
    data: { empresaId: bem.empresaId, imobilizadoId, competencia, valor: mensal },
    select: { id: true },
  });

  const lanc = await registrarLancamento({
    empresaId: bem.empresaId, data: competencia,
    historico: `Depreciação — competência ${competencia.toISOString().slice(0, 7)}`,
    origemTipo: "DEPRECIACAO", origemId: depr.id,
    partidas: [
      { contaId: contaDespesaId, tipo: "DEBITO", valor: mensal },
      { contaId: contaDeprAcumId, tipo: "CREDITO", valor: mensal },
    ],
  });
  await prismaSemEscopo.depreciacaoLancamento.update({ where: { id: depr.id }, data: { lancamentoContabilId: lanc.id } });
  return mensal;
}

/** Processa a depreciação de uma competência para todos os bens ATIVO de uma empresa. */
export async function processarDepreciacaoEmpresa(empresaId: string, competencia: Date) {
  const bens = await prismaSemEscopo.imobilizado.findMany({
    where: { empresaId, status: "ATIVO", deprecia: true }, select: { id: true },
  });
  let processados = 0;
  let total = 0;
  for (const b of bens) {
    const v = await contabilizarDepreciacaoMes(b.id, competencia).catch(() => 0);
    if (v > 0) { processados++; total += v; }
  }
  return { processados, total, bens: bens.length };
}

// ── Encerramento do exercício (Fase G parte 2) ────────────────────────────────
function fimDoExercicio(ano: number): Date { return new Date(Date.UTC(ano, 11, 31, 23, 59, 59, 999)); }
function inicioDoExercicio(ano: number): Date { return new Date(Date.UTC(ano, 0, 1)); }

/**
 * Apura o resultado de um exercício: por analítica de Resultado (grupo RESULTADO,
 * aceitaLancamento), net = Σcrédito − Σdébito das partidas no período. Retorna as
 * partidas que zeram cada conta + o resultado (lucro+/prejuízo−).
 */
async function apurarResultadoExercicio(empresaId: string, dataInicio: Date, dataFim: Date) {
  // Toda conta de Resultado com partidas próprias — inclusive sintéticas onde o
  // motor lança (CMV cai em 3.2; receita/despesa sem natureza caem em 3.1/3.3).
  const contas = await prismaSemEscopo.contaContabil.findMany({
    where: { empresaId, grupo: "RESULTADO" },
    select: { id: true },
  });
  if (contas.length === 0) return { partidas: [] as PartidaIn[], resultado: 0 };
  const contaIds = contas.map((c) => c.id);
  const grupos = await prismaSemEscopo.partidaContabil.groupBy({
    by: ["contaId", "tipo"],
    where: { empresaId, contaId: { in: contaIds }, lancamento: { data: { gte: dataInicio, lte: dataFim } } },
    _sum: { valor: true },
  });
  const deb = new Map<string, number>();
  const cred = new Map<string, number>();
  for (const g of grupos) {
    const v = decimalToNumber(g._sum.valor);
    if (g.tipo === "DEBITO") deb.set(g.contaId, v); else cred.set(g.contaId, v);
  }
  const partidas: PartidaIn[] = [];
  let resultado = 0;
  for (const c of contas) {
    const net = r2((cred.get(c.id) ?? 0) - (deb.get(c.id) ?? 0));
    if (Math.abs(net) < EPS) continue;
    if (net > 0) partidas.push({ contaId: c.id, tipo: "DEBITO", valor: net });
    else partidas.push({ contaId: c.id, tipo: "CREDITO", valor: -net });
    resultado += net;
  }
  return { partidas, resultado: r2(resultado) };
}

/** Apuração (sem gravar) do resultado de um exercício — usado no preview. */
export async function previewEncerramento(empresaId: string, exercicio: number) {
  const { resultado } = await apurarResultadoExercicio(empresaId, inicioDoExercicio(exercicio), fimDoExercicio(exercicio));
  const jaFechado = await prismaSemEscopo.fechamentoContabil.findFirst({ where: { empresaId, exercicio, status: "FECHADO" }, select: { id: true } });
  const maior = await prismaSemEscopo.fechamentoContabil.aggregate({ where: { empresaId, status: "FECHADO" }, _max: { exercicio: true } });
  const podeFechar = !jaFechado && (maior._max.exercicio == null || exercicio > maior._max.exercicio);
  return { exercicio, resultado, jaFechado: !!jaFechado, podeFechar };
}

/**
 * Encerra um exercício: zera as contas de Resultado contra o PL (2.3.2.0001) com
 * um lançamento ENCERRAMENTO datado em 31/dez, e trava lançamentos do período.
 * Sequencial: só fecha exercício posterior ao último fechado.
 */
export async function fecharExercicio(empresaId: string, exercicio: number) {
  const jaFechado = await prismaSemEscopo.fechamentoContabil.findFirst({ where: { empresaId, exercicio, status: "FECHADO" }, select: { id: true } });
  if (jaFechado) throw new Error(`Exercício ${exercicio} já está encerrado`);
  const maior = await prismaSemEscopo.fechamentoContabil.aggregate({ where: { empresaId, status: "FECHADO" }, _max: { exercicio: true } });
  if (maior._max.exercicio != null && exercicio <= maior._max.exercicio) {
    throw new Error(`Há exercício posterior já encerrado (${maior._max.exercicio}); encerre em ordem`);
  }

  const dataInicio = inicioDoExercicio(exercicio);
  const dataFim = fimDoExercicio(exercicio);
  const { partidas, resultado } = await apurarResultadoExercicio(empresaId, dataInicio, dataFim);

  // Registra o fechamento (mesmo com resultado 0 — período fica travado).
  const fechamento = await prismaSemEscopo.fechamentoContabil.upsert({
    where: { empresaId_exercicio: { empresaId, exercicio } },
    update: { status: "FECHADO", reabertoEm: null, dataInicio, dataFim, resultado },
    create: { empresaId, exercicio, dataInicio, dataFim, resultado, status: "FECHADO" },
    select: { id: true },
  });
  limparCacheExercicioFechado(empresaId); // período mudou → invalida o cache

  if (partidas.length > 0) {
    const plConta = await garantirContaResultadoAcumulado(empresaId);
    if (!plConta) throw new Error("Conta 2.3.2.0001 (Lucros/Prejuízos Acumulados) não encontrada");
    const todas = [...partidas];
    if (resultado > EPS) todas.push({ contaId: plConta.id, tipo: "CREDITO", valor: r2(resultado) });
    else if (resultado < -EPS) todas.push({ contaId: plConta.id, tipo: "DEBITO", valor: r2(-resultado) });
    const lanc = await registrarLancamento({
      empresaId, data: dataFim, historico: `Encerramento do exercício ${exercicio}`,
      origemTipo: "ENCERRAMENTO", origemId: fechamento.id, partidas: todas,
    });
    await prismaSemEscopo.fechamentoContabil.update({ where: { id: fechamento.id }, data: { lancamentoId: lanc.id } });
  }
  return { id: fechamento.id, exercicio, resultado };
}

/**
 * Reabre o exercício mais recente fechado: remove o lançamento de encerramento
 * (partidas primeiro — sem FK cascade no banco) e destrava o período. O controle
 * fica registrado no próprio FechamentoContabil (status REABERTO + reabertoEm),
 * e o encerramento é regenerado do zero num eventual novo fechamento.
 */
export async function reabrirExercicio(empresaId: string, exercicio: number) {
  const fechamento = await prismaSemEscopo.fechamentoContabil.findFirst({
    where: { empresaId, exercicio, status: "FECHADO" },
    select: { id: true, lancamentoId: true },
  });
  if (!fechamento) throw new Error(`Exercício ${exercicio} não está encerrado`);
  const maior = await prismaSemEscopo.fechamentoContabil.aggregate({ where: { empresaId, status: "FECHADO" }, _max: { exercicio: true } });
  if (maior._max.exercicio != null && exercicio < maior._max.exercicio) {
    throw new Error(`Só o último exercício encerrado (${maior._max.exercicio}) pode ser reaberto`);
  }
  if (fechamento.lancamentoId) {
    await prismaSemEscopo.partidaContabil.deleteMany({ where: { lancamentoId: fechamento.lancamentoId } });
    await prismaSemEscopo.lancamentoContabil.delete({ where: { id: fechamento.lancamentoId } }).catch(() => null);
  }
  await prismaSemEscopo.fechamentoContabil.update({
    where: { id: fechamento.id }, data: { status: "REABERTO", reabertoEm: new Date(), lancamentoId: null },
  });
  limparCacheExercicioFechado(empresaId); // período destravou → invalida o cache
  return { id: fechamento.id, exercicio };
}

