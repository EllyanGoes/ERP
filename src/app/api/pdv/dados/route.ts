export const dynamic = "force-dynamic";
// Pacote que o balcão guarda no aparelho para vender sem internet.
import { recebeNoAto } from "@/lib/formas-recebimento";
import { NextRequest, NextResponse } from "next/server";
import { getUserModulos, temPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { whereClientesDasEmpresas } from "@/lib/clientes-escopo";
import { decimalToNumber } from "@/lib/utils";
import { round2 } from "@/lib/pdv/calculo";
import { centralDaLoja, empresaDaSessao, limiteDesconto, precosDoBalcao, requireUmaDe, terminalDaSessao, USA_O_APARELHO, whereTabelasVigentes } from "@/lib/pdv/servidor";
import { vendidoAEntregar } from "@/lib/pdv/estoque-app";
import { filaDoCaixa } from "@/lib/pdv/fila";
import type { PdvCaixa, PdvDados } from "@/lib/pdv/tipos";

export async function GET(req: NextRequest) {
  const auth = await requireUmaDe(USA_O_APARELHO);
  if (!auth.ok) return auth.response;
  const t = await terminalDaSessao(auth.session, new URL(req.url).searchParams.get("terminalId") ?? "");
  if (!t.ok) return t.response;
  const { empresaId } = t.terminal;

  const config = await db.pdvConfig.findUnique({ where: { empresaId } });
  const condIds = [config?.condicaoVistaId, config?.condicaoPrazoId].filter((v): v is string => !!v);
  const permiteCredito = config?.permiteCredito ?? true;
  const [vendedores, tabela, vigentes] = await Promise.all([
    db.vendedor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    config?.tabelaPrecoId ? db.tabelaPreco.findUnique({ where: { id: config.tabelaPrecoId }, select: { codigo: true, descricao: true } }) : null,
    db.tabelaPreco.findMany({ where: whereTabelasVigentes(empresaId), orderBy: { descricao: "asc" }, select: { id: true, codigo: true, descricao: true, updatedAt: true, itens: { orderBy: { updatedAt: "desc" }, take: 1, select: { updatedAt: true } } } }),
  ]);
  // Preços de cada tabela vigente: o pedido troca de tabela mesmo sem internet.
  const tabelas = await Promise.all(vigentes.map(async (tb) => ({
    id: tb.id, nome: tb.descricao || tb.codigo,
    // Última mudança na tabela ou em algum preço dela.
    atualizadaEm: new Date(Math.max(tb.updatedAt.getTime(), tb.itens[0]?.updatedAt.getTime() ?? 0)).toISOString(),
    precos: Object.fromEntries(await precosDoBalcao(tb.id)),
  })));
  const [empresa, vendedor, condicoes, formas, itens, clientes, precos, creditos, estoques, locais, vendidos, devem] = await Promise.all([
    db.empresa.findUniqueOrThrow({ where: { id: empresaId } }),
    db.vendedor.findUnique({ where: { usuarioId: auth.session.sub }, select: { id: true, nome: true } }),
    // À vista do balcão + (se permitido) as condições a prazo ativas do ERP.
    db.condicaoPagamento.findMany({
      where: config?.permitePrazo ? { OR: [{ id: { in: condIds } }, { ativo: true, pagamentoAntecipado: false }] } : { id: { in: condIds } },
      orderBy: { nome: "asc" }, select: { id: true, nome: true },
    }),
    db.formaPagamento.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { nome: true, tipo: true } }),
    db.item.findMany({
      where: { ativo: true, vendavel: true },
      orderBy: { descricao: "asc" },
      select: {
        id: true, codigo: true, descricao: true, precoVenda: true, unidadeMedida: true, estoqueMinimo: true,
        unidade: { select: { sigla: true } },
        itemUnidades: { where: { isPrincipal: false }, select: { fatorConversao: true, unidade: { select: { sigla: true } } } },
      },
    }),
    db.cliente.findMany({
      where: { AND: [{ status: "ATIVO" }, whereClientesDasEmpresas([empresaId])] },
      orderBy: { razaoSocial: "asc" },
      select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, celular: true, telefone: true, tipoCliente: true },
    }),
    precosDoBalcao(config?.tabelaPrecoId ?? null),
    db.creditoCliente.groupBy({ by: ["clienteId"], where: { empresaId, status: "ATIVO" }, _sum: { valor: true, valorUsado: true } }),
    // Saldo próprio nos locais ativos (material de terceiros não é vendável).
    db.estoqueItem.groupBy({ by: ["itemId", "localEstoqueId"], where: { empresaId, clienteDonoId: null, localEstoque: { ativo: true } }, _sum: { quantidadeAtual: true } }),
    db.localEstoque.findMany({ where: { empresaId, ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    vendidoAEntregar(empresaId),
    // Quanto cada cliente já deve e desde quando: só informa o vendedor.
    db.contaReceber.groupBy({ by: ["clienteId"], where: { empresaId, clienteId: { not: null }, status: { in: ["ABERTA", "PARCIAL", "VENCIDA"] } }, _sum: { valorOriginal: true, valorPago: true }, _min: { createdAt: true } }),
  ]);
  const deveDe = new Map(devem.map((d) => [d.clienteId!, { valor: round2(decimalToNumber(d._sum.valorOriginal) - decimalToNumber(d._sum.valorPago)), desde: d._min.createdAt?.toISOString() ?? null }]));
  // Última tabela usada por cliente nesta empresa (pedido não cancelado).
  const ultimas = await db.$queryRaw<{ clienteId: string; tabelaPrecoId: string | null; em: Date }[]>`
    SELECT DISTINCT ON ("clienteId") "clienteId", "tabelaPrecoId", "dataEmissao" AS em
    FROM "PedidoVenda"
    WHERE "empresaId" = ${empresaId} AND status::text <> 'CANCELADO'
    ORDER BY "clienteId", "dataEmissao" DESC`;
  const tabelaDe = new Map(ultimas.map((u) => [u.clienteId, u]));
  const locaisDe = new Map<string, Record<string, number>>();
  for (const e of estoques) if (e.localEstoqueId) locaisDe.set(e.itemId, { ...locaisDe.get(e.itemId), [e.localEstoqueId]: decimalToNumber(e._sum.quantidadeAtual) });
  const saldoDoItem = (id: string) => { const l = locaisDe.get(id); return l ? Math.round(Object.values(l).reduce((s, v) => s + v, 0) * 1000) / 1000 : null; };
  const saldoDe = new Map(creditos.map((c) => [c.clienteId, round2(decimalToNumber(c._sum.valor) - decimalToNumber(c._sum.valorUsado))]));
  await db.pdvTerminal.update({ where: { id: t.terminal.id }, data: { ultimoAcessoEm: new Date() } });

  const recebe = auth.session.perfil === "ADMIN" || (await temPermissao(auth.session.sub, "pdv.caixa.inserir"));
  const caixa: PdvCaixa | null = recebe ? await dadosDoCaixa(empresaId, auth.session.nome, formas) : null;

  // A combinar primeiro, depois a padrão a prazo e "Receber na entrega".
  const ordemCondicao = (id: string) => (id === config?.condicaoCombinarId ? 3 : id === config?.condicaoPrazoId ? 2 : id === config?.condicaoEntregaId ? 1 : 0);
  const condicao = (id: string | null | undefined) => condicoes.find((c) => c.id === id)?.nome ?? null;
  const data: PdvDados = {
    usuario: { id: auth.session.sub, nome: auth.session.nome, perfil: auth.session.perfil, modulos: await getUserModulos(auth.session.sub) },
    empresaId, empresaAtiva: empresaDaSessao(auth.session) === empresaId,
    locais,
    fila: caixa ? await filaDoCaixa(empresaId) : [],
    central: await centralDaLoja(empresaId),
    terminal: { id: t.terminal.id, numero: t.terminal.numero, nome: t.terminal.nome },
    empresa: {
      id: empresa.id, razaoSocial: empresa.razaoSocial, nomeFantasia: empresa.nomeFantasia, cnpj: empresa.cnpj,
      logradouro: empresa.logradouro, numero: empresa.numero, bairro: empresa.bairro,
      cidade: empresa.cidade, estado: empresa.estado, telefone: empresa.telefone,
    },
    vendedor: vendedor?.nome ?? null,
    vendedores,
    vendedorId: vendedor?.id ?? null,
    tabelaPreco: tabela ? tabela.descricao || tabela.codigo : null,
    tabelaPrecoId: config?.tabelaPrecoId ?? null,
    tabelas,
    configurado: !!config?.naturezaFinanceiraId && !!condicao(config.condicaoVistaId),
    permitePrazo: !!config?.permitePrazo && !!condicao(config.condicaoPrazoId),
    financeiroNoErp: !!config?.financeiroNoErp, notaNoErp: !!config?.notaNoErp,
    permiteCredito,
    condicaoCombinarId: config?.permitePrazo ? config.condicaoCombinarId : null,
    condicaoEntregaId: config?.permitePrazo ? config.condicaoEntregaId : null,
    podeCadastrar: auth.session.perfil === "ADMIN" || (await temPermissao(auth.session.sub, "pdv.clientes.inserir")),
    descontoMaxPct: await limiteDesconto(auth.session, config),
    condicaoVista: condicao(config?.condicaoVistaId),
    condicaoPrazo: condicao(config?.condicaoPrazoId),
    formas: formas.map((f) => f.nome),
    formasInfo: formas.map((f) => ({ nome: f.nome, tipo: f.tipo })),
    condicoes: [
      ...condicoes.filter((c) => c.id === config?.condicaoVistaId).map((c) => ({ ...c, prazo: false })),
      ...(config?.permitePrazo ? condicoes.filter((c) => c.id !== config?.condicaoVistaId)
        .sort((a, b) => ordemCondicao(b.id) - ordemCondicao(a.id))
        .map((c) => ({ ...c, prazo: true })) : []),
    ],
    caixa,
    produtos: itens.map((i) => ({
      id: i.id, codigo: i.codigo, descricao: i.descricao,
      ...(precos.get(i.id) ?? { preco: decimalToNumber(i.precoVenda), descontoPct: 0 }),
      precoCadastro: decimalToNumber(i.precoVenda),
      estoque: saldoDoItem(i.id), vendido: vendidos.get(i.id) ?? 0, locais: locaisDe.get(i.id), minimo: i.estoqueMinimo == null ? null : decimalToNumber(i.estoqueMinimo),
      unidades: [
        { sigla: i.unidade?.sigla ?? i.unidadeMedida, fator: 1 },
        ...i.itemUnidades
          .map((u) => ({ sigla: u.unidade.sigla, fator: decimalToNumber(u.fatorConversao) }))
          .filter((u) => u.fator > 0 && u.fator !== 1),
      ],
    })),
    // Só o fim do documento: o aparelho não precisa guardar CPF/CNPJ inteiro.
    clientes: clientes.map((c) => ({
      id: c.id, nome: c.nomeFantasia || c.razaoSocial,
      doc: c.cpfCnpj ? c.cpfCnpj.replace(/\D/g, "").slice(-4) || null : null,
      busca: [c.razaoSocial, c.nomeFantasia, c.cpfCnpj?.replace(/\D/g, "")].filter(Boolean).join(" "),
      credito: saldoDe.get(c.id) ?? 0, deve: deveDe.get(c.id)?.valor || undefined, deveDesde: deveDe.get(c.id)?.desde ?? undefined,
      fone: c.celular || c.telefone || null,
      tipo: c.tipoCliente === "REVENDEDOR" ? "REVENDEDOR" as const : null,
      ...(tabelaDe.has(c.id) ? { tabelaPrecoId: tabelaDe.get(c.id)!.tabelaPrecoId, tabelaEm: tabelaDe.get(c.id)!.em.toISOString() } : {}),
    })),
    atualizadoEm: new Date().toISOString(),
  };
  return NextResponse.json({ data });
}

async function dadosDoCaixa(empresaId: string, operador: string, formas: { nome: string; tipo: string }[]): Promise<PdvCaixa> {
  const [contas, maquinetas, locais] = await Promise.all([
    db.contaBancaria.findMany({ where: { empresaId, ativo: true, compensacao: false }, orderBy: { nome: "asc" }, select: { id: true, nome: true, tipo: true } }),
    db.maquineta.findMany({
      where: { empresaId, ativo: true, administradora: { ativo: true } }, orderBy: { nome: "asc" },
      select: { id: true, nome: true, taxas: { select: { tipoForma: true } } },
    }),
    // Só estoques de onde se vende: aceitam mercadoria/acabado ou têm produto
    // vendável com saldo. Argila, combustível, resíduos e processo ficam fora.
    db.localEstoque.findMany({
      where: { empresaId, ativo: true, OR: [
        { categoriasAceitas: { hasSome: ["MERCADORIA", "PRODUTO_ACABADO"] } },
        { estoqueItens: { some: { quantidadeAtual: { gt: 0 }, item: { vendavel: true } } } },
      ] },
      orderBy: { nome: "asc" }, select: { id: true, nome: true },
    }),
  ]);
  return {
    empresaId, operador,
    // Boleto e permuta não são recebimento no caixa: faturam a prazo.
    formas: formas.filter((f) => recebeNoAto(f.tipo)).map((f) => ({ nome: f.nome, tipo: f.tipo })), contas, locais,
    maquinetas: maquinetas.map((m) => ({ id: m.id, nome: m.nome, tipos: m.taxas.map((t) => String(t.tipoForma)) })),
  };
}
