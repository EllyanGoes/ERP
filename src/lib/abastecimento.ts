// Gestão de combustível — regras do abastecimento.
//
//  • POSTO à vista  → título a pagar próprio (natureza 2.03, centro do
//    abastecimento); com `pagar` informado já sai baixado (data/conta/forma).
//  • POSTO faturado → fica "a faturar"; a fatura agrupa N abastecimentos do
//    mesmo posto num único título (criarFatura).
//  • TANQUE próprio → requisição de material ATENDIDA do "Estoque de
//    combustível" (reusa a baixa de estoque + CMPM + contábil da requisição);
//    o valor do abastecimento é o custo médio da saída.
import { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo } from "@/lib/prisma";
import { generateSimpleDocNumber } from "@/lib/utils";
import { baixarTitulo } from "@/lib/baixa-titulo";
import { recontabilizarTituloPagar, apagarLancamentosContabeis } from "@/lib/contabilidade";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (d: unknown) => (d == null ? 0 : Number(d));

export type PagamentoAvista = { forma: string; contaBancariaId: string; data?: string };

export type AbastecimentoInput = {
  data: string;
  origem: "POSTO" | "TANQUE";
  fornecedorId?: string | null;
  ativoId?: string | null;
  veiculo?: string | null;
  itemId?: string | null;
  combustivel?: string | null;
  litros?: number | null;
  valor?: number | null;
  leitura?: number | null;
  motorista?: string | null;
  centroCustoId?: string | null;
  documento?: string | null;
  pagamento?: "AVISTA" | "FATURA";
  pagar?: PagamentoAvista | null;
  observacoes?: string | null;
  dexionLancamento?: number | null;
};

export class ErroAbastecimento extends Error {
  constructor(msg: string, public status = 422) { super(msg); }
}

async function naturezaCombustivel(empresaId: string): Promise<string | null> {
  const n = await prismaSemEscopo.naturezaFinanceira.findFirst({
    where: { empresaId, ativo: true, OR: [{ codigo: "2.03" }, { nome: { contains: "ombust", mode: "insensitive" } }] },
    select: { id: true }, orderBy: { codigo: "asc" },
  });
  return n?.id ?? null;
}

export async function localTanque(empresaId: string) {
  return prismaSemEscopo.localEstoque.findFirst({
    where: { empresaId, ativo: true, categoriasAceitas: { has: "COMBUSTIVEL" } },
    select: { id: true, nome: true },
  });
}

async function proximoNumero(tx: Prisma.TransactionClient, empresaId: string, prefixo: string) {
  const seq = await tx.sequencia.upsert({
    where: { empresaId_prefixo: { empresaId, prefixo } },
    create: { empresaId, prefixo, ultimo: 1 },
    update: { ultimo: { increment: 1 } },
  });
  return generateSimpleDocNumber(prefixo, seq.ultimo);
}

function rotuloVeiculo(a: { veiculo?: string | null }, ativo?: { tag: string; nome: string } | null) {
  return ativo ? `${ativo.tag} ${ativo.nome}` : (a.veiculo || "veículo não informado");
}

/** Cria o título a pagar (aberto) de um ou mais abastecimentos. */
async function criarTitulo(tx: Prisma.TransactionClient, opts: {
  empresaId: string; fornecedorId: string | null; valor: number; venc: Date; descricao: string;
  centroCustoId: string | null; documento: string | null; usuario: string | null;
}) {
  const natureza = await naturezaCombustivel(opts.empresaId);
  const numero = await proximoNumero(tx, opts.empresaId, "CP");
  return tx.contaPagar.create({
    data: {
      empresaId: opts.empresaId, numero, fornecedorId: opts.fornecedorId, beneficiarioTipo: opts.fornecedorId ? "FORNECEDOR" : null,
      descricao: opts.descricao, valorOriginal: r2(opts.valor), dataVencimento: opts.venc, dataCompetencia: opts.venc,
      naturezaFinanceiraId: natureza, centroCustoId: opts.centroCustoId, notaFiscal: opts.documento,
      status: "ABERTA", criadoPor: opts.usuario,
      ...(natureza ? { naturezas: { create: [{ naturezaFinanceiraId: natureza, valor: r2(opts.valor) }] } } : {}),
    },
    select: { id: true, numero: true },
  });
}

/**
 * Cria um abastecimento. `req` é o pedido original — usado só no TANQUE, para
 * chamar a rotina da requisição de material com a mesma sessão.
 */
export async function criarAbastecimento(
  empresaId: string, usuario: string | null, a: AbastecimentoInput, req?: NextRequest,
) {
  const data = new Date(`${a.data.slice(0, 10)}T12:00:00.000Z`);
  if (isNaN(data.getTime())) throw new ErroAbastecimento("Data inválida.");
  if (!a.ativoId && !a.veiculo?.trim()) throw new ErroAbastecimento("Informe o veículo/máquina.");
  const litros = a.litros != null && a.litros > 0 ? a.litros : null;

  if (a.origem === "TANQUE") {
    if (!litros) throw new ErroAbastecimento("No tanque próprio, informe os litros.");
    if (!a.itemId) throw new ErroAbastecimento("Escolha o combustível (produto do estoque).");
    if (!a.centroCustoId) throw new ErroAbastecimento("Informe o centro de custo.");
    const tanque = await localTanque(empresaId);
    if (!tanque) throw new ErroAbastecimento("Não há local de estoque de combustível (categoria COMBUSTÍVEL).");
    const ativo = a.ativoId ? await prismaSemEscopo.manutAtivo.findUnique({ where: { id: a.ativoId }, select: { tag: true, nome: true } }) : null;
    const natureza = await naturezaCombustivel(empresaId);
    // Requisição de material → atendida (baixa o estoque pelo custo médio).
    const { POST: criarRM } = await import("@/app/api/suprimentos/requisicoes-materiais/route");
    const { PATCH: atenderRM } = await import("@/app/api/suprimentos/requisicoes-materiais/[id]/route");
    const base = req?.nextUrl.origin ?? "http://localhost";
    const corpoRM = {
      localEstoqueId: tanque.id, centroCustoId: a.centroCustoId, naturezaFinanceiraId: natureza,
      data: a.data, observacoes: `Abastecimento — ${rotuloVeiculo(a, ativo)}${a.motorista ? ` · ${a.motorista}` : ""}`,
      itens: [{ itemId: a.itemId, quantidade: litros, centroCustoId: a.centroCustoId, naturezaFinanceiraId: natureza }],
    };
    const r1 = await criarRM(new NextRequest(`${base}/api/suprimentos/requisicoes-materiais`, { method: "POST", body: JSON.stringify(corpoRM) }));
    const j1 = await r1.json();
    const rmId = j1.data?.id ?? j1.id;
    if (!r1.ok || !rmId) throw new ErroAbastecimento(j1.error ?? "Falha ao criar a requisição do tanque.");
    const r2_ = await atenderRM(new NextRequest(`${base}/api/suprimentos/requisicoes-materiais/${rmId}`, { method: "PATCH", body: JSON.stringify({ status: "ATENDIDA" }) }), { params: { id: rmId } });
    if (!r2_.ok) {
      const j2 = await r2_.json().catch(() => ({}));
      await prismaSemEscopo.requisicaoMaterial.delete({ where: { id: rmId } }).catch(() => {});
      throw new ErroAbastecimento(j2.error ?? "Falha ao dar baixa no tanque.");
    }
    const rm = await prismaSemEscopo.requisicaoMaterial.findUnique({ where: { id: rmId }, select: { numero: true } });
    const movs = await prismaSemEscopo.movimentacaoEstoque.findMany({
      where: { empresaId, documento: rm?.numero ?? "-", tipo: "SAIDA" }, select: { quantidade: true, valorUnitario: true },
    });
    const valor = r2(movs.reduce((s, m) => s + num(m.quantidade) * num(m.valorUnitario), 0));
    return prismaSemEscopo.$transaction(async (tx) => tx.abastecimento.create({
      data: {
        empresaId, numero: await proximoNumero(tx, empresaId, "AB"), data, origem: "TANQUE",
        ativoId: a.ativoId || null, veiculo: a.veiculo?.trim() || null, itemId: a.itemId, combustivel: a.combustivel || null,
        litros, valor, leitura: a.leitura ?? null, motorista: a.motorista?.trim() || null, centroCustoId: a.centroCustoId,
        documento: a.documento?.trim() || null, pagamento: "AVISTA", requisicaoId: rmId,
        dexionLancamento: a.dexionLancamento ?? null, observacoes: a.observacoes?.trim() || null, criadoPor: usuario,
      },
    }));
  }

  // ── POSTO ──
  const valor = r2(num(a.valor));
  if (!(valor > 0)) throw new ErroAbastecimento("Informe o valor do abastecimento.");
  const pagamento = a.pagamento === "FATURA" ? "FATURA" : "AVISTA";
  // Faturado exige o posto (a fatura é dele); à vista o posto pode ficar em branco
  // (recibo sem identificação) — o título nasce sem fornecedor, pela natureza.
  if (!a.fornecedorId && pagamento === "FATURA") throw new ErroAbastecimento("Informe o posto (fornecedor) do abastecimento faturado.");
  const ativo = a.ativoId ? await prismaSemEscopo.manutAtivo.findUnique({ where: { id: a.ativoId }, select: { tag: true, nome: true } }) : null;

  const res = await prismaSemEscopo.$transaction(async (tx) => {
    const numero = await proximoNumero(tx, empresaId, "AB");
    let contaPagarId: string | null = null;
    if (pagamento === "AVISTA") {
      const cp = await criarTitulo(tx, {
        empresaId, fornecedorId: a.fornecedorId || null, valor, venc: data, centroCustoId: a.centroCustoId || null,
        documento: a.documento?.trim() || null, usuario,
        descricao: `Abastecimento ${numero} — ${rotuloVeiculo(a, ativo)}${litros ? ` · ${litros.toLocaleString("pt-BR")} L` : ""}`,
      });
      contaPagarId = cp.id;
      if (a.pagar?.contaBancariaId && a.pagar.forma) {
        const b = await baixarTitulo(tx, {
          tipo: "PAGAR", tituloId: cp.id, dataPagamento: (a.pagar.data ?? a.data).slice(0, 10),
          linhas: [{ forma: a.pagar.forma, contaBancariaId: a.pagar.contaBancariaId, valor }],
        });
        if (b.erro) throw new ErroAbastecimento(b.erro.msg, b.erro.status);
      }
    }
    return tx.abastecimento.create({
      data: {
        empresaId, numero, data, origem: "POSTO", fornecedorId: a.fornecedorId || null, ativoId: a.ativoId || null,
        veiculo: a.veiculo?.trim() || null, itemId: a.itemId || null, combustivel: a.combustivel || null,
        litros, valor, leitura: a.leitura ?? null, motorista: a.motorista?.trim() || null,
        centroCustoId: a.centroCustoId || null, documento: a.documento?.trim() || null, pagamento, contaPagarId,
        dexionLancamento: a.dexionLancamento ?? null, observacoes: a.observacoes?.trim() || null, criadoPor: usuario,
      },
    });
  }, { maxWait: 10_000, timeout: 30_000 });
  if (res.contaPagarId) await recontabilizarTituloPagar(res.contaPagarId).catch(() => {});
  return res;
}

/** Fatura: agrupa abastecimentos faturados do mesmo posto num título. */
export async function criarFatura(empresaId: string, usuario: string | null, opts: {
  ids: string[]; vencimento: string; documento?: string | null; pagar?: PagamentoAvista | null;
}) {
  const abs = await prismaSemEscopo.abastecimento.findMany({
    where: { id: { in: opts.ids }, empresaId, origem: "POSTO", pagamento: "FATURA", contaPagarId: null },
    select: { id: true, numero: true, valor: true, fornecedorId: true, centroCustoId: true, data: true },
    orderBy: { data: "asc" },
  });
  if (abs.length === 0) throw new ErroAbastecimento("Nenhum abastecimento faturado em aberto foi selecionado.");
  const postos = new Set(abs.map((x) => x.fornecedorId));
  if (postos.size > 1) throw new ErroAbastecimento("A fatura deve ter abastecimentos de um único posto.");
  const total = r2(abs.reduce((s, x) => s + num(x.valor), 0));
  // Centro do título: o de maior valor (o detalhe por centro fica nos abastecimentos).
  const porCentro = new Map<string, number>();
  for (const x of abs) if (x.centroCustoId) porCentro.set(x.centroCustoId, (porCentro.get(x.centroCustoId) ?? 0) + num(x.valor));
  const centro = Array.from(porCentro.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const venc = new Date(`${opts.vencimento.slice(0, 10)}T12:00:00.000Z`);
  const fmt = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");
  const cp = await prismaSemEscopo.$transaction(async (tx) => {
    const t = await criarTitulo(tx, {
      empresaId, fornecedorId: abs[0].fornecedorId!, valor: total, venc, centroCustoId: centro,
      documento: opts.documento?.trim() || null, usuario,
      descricao: `Fatura de combustível — ${abs.length} abastecimento(s) de ${fmt(abs[0].data)} a ${fmt(abs[abs.length - 1].data)}`,
    });
    await tx.abastecimento.updateMany({ where: { id: { in: abs.map((x) => x.id) } }, data: { contaPagarId: t.id, atualizadoPor: usuario } });
    if (opts.pagar?.contaBancariaId && opts.pagar.forma) {
      const b = await baixarTitulo(tx, {
        tipo: "PAGAR", tituloId: t.id, dataPagamento: (opts.pagar.data ?? opts.vencimento).slice(0, 10),
        linhas: [{ forma: opts.pagar.forma, contaBancariaId: opts.pagar.contaBancariaId, valor: total }],
      });
      if (b.erro) throw new ErroAbastecimento(b.erro.msg, b.erro.status);
    }
    return t;
  }, { maxWait: 10_000, timeout: 30_000 });
  await recontabilizarTituloPagar(cp.id).catch(() => {});
  return { ...cp, total, quantidade: abs.length };
}

/** Exclui o abastecimento desfazendo o que ele gerou (título à vista sem pagamento / requisição do tanque). */
export async function excluirAbastecimento(empresaId: string, id: string, req?: NextRequest) {
  const a = await prismaSemEscopo.abastecimento.findFirst({
    where: { id, empresaId },
    select: { id: true, origem: true, pagamento: true, contaPagarId: true, requisicaoId: true,
      contaPagar: { select: { numero: true, valorPago: true, _count: { select: { abastecimentos: true } } } } },
  });
  if (!a) throw new ErroAbastecimento("Abastecimento não encontrado.", 404);
  if (a.contaPagar && num(a.contaPagar.valorPago) > 0) {
    throw new ErroAbastecimento(`O título ${a.contaPagar.numero} já tem pagamento — estorne no Contas a Pagar antes de excluir.`, 409);
  }
  if (a.pagamento === "FATURA" && a.contaPagarId && (a.contaPagar?._count.abastecimentos ?? 0) > 1) {
    throw new ErroAbastecimento(`Este abastecimento está na fatura ${a.contaPagar?.numero} — exclua a fatura primeiro.`, 409);
  }
  if (a.requisicaoId) {
    const { DELETE: excluirRM } = await import("@/app/api/suprimentos/requisicoes-materiais/[id]/route");
    const base = req?.nextUrl.origin ?? "http://localhost";
    const r = await excluirRM(new NextRequest(`${base}/api/suprimentos/requisicoes-materiais/${a.requisicaoId}`, { method: "DELETE" }), { params: { id: a.requisicaoId } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new ErroAbastecimento(j.error ?? "Falha ao estornar o tanque.", r.status); }
  }
  await prismaSemEscopo.$transaction(async (tx) => {
    await tx.abastecimento.delete({ where: { id: a.id } });
    if (a.contaPagarId) {
      const resta = await tx.abastecimento.count({ where: { contaPagarId: a.contaPagarId } });
      if (resta === 0) {
        await apagarLancamentosContabeis({ origemTipo: { in: ["COMPRA", "PAGAMENTO"] }, origemId: a.contaPagarId }, tx);
        await tx.contaPagarNatureza.deleteMany({ where: { contaPagarId: a.contaPagarId } });
        await tx.contaPagar.delete({ where: { id: a.contaPagarId } });
      }
    }
  });
}
