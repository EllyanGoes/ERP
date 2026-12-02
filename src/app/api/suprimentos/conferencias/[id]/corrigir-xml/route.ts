export const dynamic = "force-dynamic";
// Correção de um Documento de Entrada pela NF-e (XML) — inclusive DE já
// CONCLUÍDO. Compara a nota com o documento e o financeiro e, ao aplicar:
//  • grava os dados da nota (número, série, emissão, chave);
//  • preenche o CNPJ do fornecedor quando o cadastro está sem;
//  • AJUSTA O CONTAS A PAGAR: a grade de títulos do DE passa a somar o valor
//    da entrada (o que a entrada credita ao fornecedor — líquido do documento),
//    na condição do DE, com a forma de pagamento da NF; títulos pagos ficam.
// Valores/quantidades de ITEM divergentes são só APONTADOS (mudar o valor do
// item mexe no estoque, no custo médio e no contábil da entrada — corrigir pela
// própria tela do DE). O valor da entrada vem da NF (parte dos itens casados). Uma NF pode estar dividida entre entradas de pedidos
// diferentes: a prévia lista as outras entradas com o mesmo número.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloAny } from "@/lib/permissions";
import { prismaSemEscopo as prisma } from "@/lib/prisma";
import { parseNfeXml, scoreDescricao, type NfeItemXml } from "@/lib/nfe-xml";
import { encargosConferencia } from "@/lib/pedido-compra-de";
import { ErroGrade, regerarGradeDocumento } from "@/lib/compras-regerar-grade";

const num = (d: unknown) => parseFloat(String(d ?? 0)) || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
/** "148.593" e "148593" são a mesma NF. */
const mesmaNF = (a: string | null | undefined, b: string | null | undefined) => !!digitos(a) && digitos(a).replace(/^0+/, "") === digitos(b).replace(/^0+/, "");

// tPag da NF → tipo da forma de pagamento do cadastro.
const TIPO_POR_TPAG: Record<string, string> = {
  "01": "DINHEIRO", "03": "CARTAO_CREDITO", "04": "CARTAO_DEBITO", "15": "BOLETO", "17": "PIX", "16": "TRANSFERENCIA", "18": "TRANSFERENCIA",
};

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloAny(["compras", "financeiro"]);
  if (!auth.ok) return auth.response;
  const body = await req.json().catch(() => ({}));
  const xml = typeof body?.xml === "string" ? body.xml : "";
  if (!xml.trim()) return NextResponse.json({ error: "Envie o XML da NF-e." }, { status: 400 });
  let nfe;
  try { nfe = parseNfeXml(xml); } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "XML inválido." }, { status: 400 });
  }

  const de = await prisma.conferenciaCompra.findUnique({
    where: { id: params.id },
    select: {
      id: true, numero: true, empresaId: true, status: true, numeroNF: true, serie: true, dtEmissao: true, chaveNFe: true,
      condicaoPagamentoRef: { select: { id: true, nome: true } },
      fornecedor: { select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true } },
      pedido: { select: { numero: true, fornecedor: { select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true } } } },
      empresa: { select: { cnpj: true } },
      itens: {
        where: { paiId: null },
        select: { id: true, quantidadeRecebida: true, vlrUnitario: true, vlrTotal: true, item: { select: { codigo: true, descricao: true, gtin: true, gtinTributavel: true } } },
      },
    },
  });
  if (!de) return NextResponse.json({ error: "Documento não encontrado" }, { status: 404 });
  const fornecedor = de.fornecedor ?? de.pedido?.fornecedor ?? null;
  const cnpjForn = digitos(fornecedor?.cpfCnpj);
  const avisos: string[] = [];
  if (de.empresa?.cnpj && digitos(de.empresa.cnpj) !== "" && nfe.emitente.cnpj === digitos(de.empresa.cnpj)) avisos.push("O emitente da NF é a própria empresa — confira se é uma NF de entrada.");
  if (cnpjForn && cnpjForn !== nfe.emitente.cnpj) {
    return NextResponse.json({ error: `A NF é de ${nfe.emitente.nome} (CNPJ ${nfe.emitente.cnpj}), mas o fornecedor da entrada é ${fornecedor?.nomeFantasia || fornecedor?.razaoSocial} (CNPJ ${cnpjForn}).` }, { status: 422 });
  }

  // ── Itens: cada linha do DE casa com o item da NF mais provável ────────────
  const livres = new Set(nfe.itens.map((i) => i.nItem));
  const itens = de.itens.map((li) => {
    const totDE = num(li.vlrTotal) || r2(num(li.quantidadeRecebida) * num(li.vlrUnitario));
    let melhor: { nf: NfeItemXml; score: number } | null = null;
    for (const nf of nfe.itens) {
      if (!livres.has(nf.nItem)) continue;
      // Descrição nos dois sentidos: o cadastro costuma ser curto ("THINNER")
      // e a NF longa ("THINNER 900ML ANJO 2750 81-23(C/12)") — só NF→cadastro
      // dava 1/7 e o item ficava "não encontrado".
      let score = Math.max(scoreDescricao(nf.xProd, li.item.descricao), 0.9 * scoreDescricao(li.item.descricao, nf.xProd));
      if (nf.cEAN && (nf.cEAN === li.item.gtin || nf.cEAN === li.item.gtinTributavel)) score += 2;
      // Total: exato (2 centavos) ou próximo — compra por unidade × NF por
      // caixa/pacote arredonda o preço unitário e o total difere em centavos.
      const dif = Math.abs(r2(nf.vProd - nf.vDesc) - totDE);
      if (dif <= 0.02) score += 1;
      else if (dif <= Math.max(0.5, totDE * 0.01)) score += 0.5;
      if (!melhor || score > melhor.score) melhor = { nf, score };
    }
    const nf = melhor && melhor.score >= 0.5 ? melhor.nf : null;
    if (nf) livres.delete(nf.nItem);
    const totNF = nf ? r2(nf.vProd - nf.vDesc) : null;
    return {
      id: li.id, codigo: li.item.codigo, descricao: li.item.descricao, 
      qtdDE: num(li.quantidadeRecebida), unitDE: num(li.vlrUnitario), totalDE: totDE,
      nf: nf ? { nItem: nf.nItem, descricao: nf.xProd, qtd: nf.qCom, unidade: nf.uCom, unit: nf.vUnCom, total: totNF } : null,
      divergente: !nf || Math.abs((totNF ?? 0) - totDE) > 0.02,
    };
  });
  const itensNfFora = nfe.itens.filter((i) => livres.has(i.nItem)).map((i) => ({ nItem: i.nItem, descricao: i.xProd, qtd: i.qCom, unidade: i.uCom, total: r2(i.vProd - i.vDesc) }));

  // Outras entradas com a mesma NF (nota dividida entre pedidos).
  const candidatas = await prisma.conferenciaCompra.findMany({
    where: { empresaId: de.empresaId, id: { not: de.id }, OR: [{ chaveNFe: nfe.chave ?? "__" }, { numeroNF: { contains: nfe.numero.replace(/^0+/, "").slice(-3) } }] },
    select: { id: true, numero: true, numeroNF: true, chaveNFe: true, pedido: { select: { numero: true } } },
  });
  const outras = candidatas.filter((c) => (nfe.chave && c.chaveNFe === nfe.chave) || mesmaNF(c.numeroNF, nfe.numero)).map((c) => ({ id: c.id, numero: c.numero, pedido: c.pedido?.numero ?? null }));

  // ── Financeiro: títulos do DE × valor da entrada ──────────────────────────
  // Valor desta entrada PELA NOTA: total da NF × fração dos itens casados (NF
  // dividida entre pedidos → cada entrada leva a sua parte). Substitui o líquido
  // calculado, que rateia o desconto do PEDIDO — quando o preço lançado já é o
  // da NF (com desconto), isso descontava duas vezes.
  const calculado = (await encargosConferencia(prisma, de.id)).liquido;
  const vProdCasado = nfe.itens.filter((i) => !livres.has(i.nItem)).reduce((t, i) => t + i.vProd, 0);
  const fracao = nfe.totais.vProd > 0 ? vProdCasado / nfe.totais.vProd : 0;
  const valorEntrada = fracao > 0 ? r2(nfe.totais.vNF * fracao) : calculado;
  const titulos = await prisma.contaPagar.findMany({
    where: { conferenciaId: de.id, status: { not: "CANCELADA" } },
    orderBy: { parcelaNumero: "asc" },
    select: { id: true, numero: true, status: true, valorOriginal: true, valorPago: true, dataVencimento: true, formaPagamentoPrevista: { select: { nome: true } } },
  });
  const somaTitulos = r2(titulos.reduce((s, t) => s + num(t.valorOriginal), 0));
  const pagos = titulos.filter((t) => !(t.status === "ABERTA" && num(t.valorPago) <= 0.005));
  const somaPagos = r2(pagos.reduce((s, t) => s + num(t.valorOriginal), 0));

  // Forma de pagamento da NF → forma do cadastro.
  const pag = nfe.pagamentos.find((p) => p.tPag !== "90") ?? null;
  let forma: { id: string; nome: string } | null = null;
  if (pag && TIPO_POR_TPAG[pag.tPag]) {
    forma = await prisma.formaPagamento.findFirst({ where: { ativo: true, tipo: TIPO_POR_TPAG[pag.tPag] as never }, select: { id: true, nome: true }, orderBy: { nome: "asc" } });
  }

  const previa = {
    nf: {
      chave: nfe.chave, numero: nfe.numero, serie: nfe.serie, emissao: nfe.emissao,
      emitente: nfe.emitente, total: nfe.totais.vNF, pagamento: pag ? { meio: pag.meio, valor: pag.valor } : null,
      duplicatas: nfe.duplicatas,
    },
    documento: {
      numero: de.numero, status: de.status, pedido: de.pedido?.numero ?? null,
      numeroNF: de.numeroNF, serie: de.serie, emissao: de.dtEmissao?.toISOString().slice(0, 10) ?? null, chave: de.chaveNFe,
      fornecedor: fornecedor ? { nome: fornecedor.nomeFantasia || fornecedor.razaoSocial, cnpj: cnpjForn || null } : null,
      condicao: de.condicaoPagamentoRef?.nome ?? null,
    },
    itens, itensNfFora, outrasEntradas: outras,
    financeiro: {
      valorEntrada, valorCalculadoAntes: calculado, parteDaNF: r2(fracao * 100) / 100, somaTitulos, somaPagos, diferenca: r2(valorEntrada - somaTitulos),
      titulos: titulos.map((t) => ({ numero: t.numero, status: t.status, valor: num(t.valorOriginal), pago: num(t.valorPago), vencimento: t.dataVencimento?.toISOString().slice(0, 10) ?? null, forma: t.formaPagamentoPrevista?.nome ?? null })),
      formaNF: forma,
    },
    avisos,
  };
  if (!body.aplicar) return NextResponse.json({ data: previa });

  // ── Aplicar ───────────────────────────────────────────────────────────────
  const concluido = de.status === "CONCLUIDA" || de.status === "DIVERGENCIA";
  await prisma.conferenciaCompra.update({
    where: { id: de.id },
    data: {
      numeroNF: nfe.numero, serie: nfe.serie || null, chaveNFe: nfe.chave,
      // Total desta entrada pela NF: passa a valer como valor do documento (a
      // conclusão/geração de títulos usa vrTotal antes do líquido calculado).
      ...(fracao > 0 ? { vrTotal: valorEntrada } : {}),
      ...(nfe.emissao ? { dtEmissao: new Date(`${nfe.emissao}T12:00:00.000Z`) } : {}),
      ...(forma && body.usarFormaNF !== false ? { formaPagamentoId: forma.id } : {}),
    },
  });
  if (fornecedor && !cnpjForn) await prisma.fornecedor.update({ where: { id: fornecedor.id }, data: { cpfCnpj: nfe.emitente.cnpj } });
  // Número da NF também nos títulos que ficam (os novos já nascem com ele).
  await prisma.contaPagar.updateMany({ where: { conferenciaId: de.id }, data: { notaFiscal: nfe.numero } });

  let grade: { removidos: number; criados: number; soma: number } | null = null;
  if (body.ajustarCp !== false && concluido && titulos.length > 0 && Math.abs(valorEntrada - somaTitulos) > 0.005) {
    try {
      grade = await regerarGradeDocumento(de.id, {
        valorAlvo: valorEntrada, notaFiscal: nfe.numero,
        ...(forma && body.usarFormaNF !== false ? { formaPagamentoPrevistaId: forma.id } : {}),
      });
    } catch (e) {
      if (e instanceof ErroGrade) return NextResponse.json({ error: `Dados da nota gravados, mas o contas a pagar não foi ajustado: ${e.message}` }, { status: e.status });
      throw e;
    }
  }
  return NextResponse.json({ data: { ...previa, aplicado: { cabecalho: true, cnpjFornecedor: !!fornecedor && !cnpjForn, grade } } });
}
