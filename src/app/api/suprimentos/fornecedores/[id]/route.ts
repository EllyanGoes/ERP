export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { documentoValido, formatarDocumento, soDigitos } from "@/lib/cpf-cnpj";
import { fornecedorPorDocumento } from "@/lib/fornecedor-duplicidade";
import { requireModulo } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

// O formulário de edição envia o registro inteiro, incluindo campos vazios como
// null. Por isso todos os campos de texto opcionais precisam aceitar null além
// de undefined — senão o Zod rejeita com "Invalid input".
const schema = z.object({
  tipoPessoa: z.enum(["FISICA", "JURIDICA"]).optional(),
  razaoSocial: z.string().min(1).optional(),
  nomeFantasia: z.string().nullable().optional(),
  cpfCnpj: z.string().nullable().optional(),
  ie: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  telefone: z.string().nullable().optional(),
  celular: z.string().nullable().optional(),
  contato: z.string().nullable().optional(),
  cep: z.string().nullable().optional(),
  logradouro: z.string().nullable().optional(),
  numero: z.string().nullable().optional(),
  complemento: z.string().nullable().optional(),
  bairro: z.string().nullable().optional(),
  cidade: z.string().nullable().optional(),
  estado: z.string().nullable().optional(),
  ativo: z.boolean().optional(),
  observacoes: z.string().nullable().optional(),
});

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  const record = await prisma.fornecedor.findUnique({
    where: { id: params.id },
    include: {
      produtos: { include: { item: { select: { id: true, codigo: true, descricao: true } } } },
      pedidosCompra: { orderBy: { createdAt: "desc" }, take: 10 },
      contatos: { orderBy: [{ principal: "desc" }, { nome: "asc" }] },
      contasPagar: {
        where: { status: { not: "CANCELADA" } },
        orderBy: { dataVencimento: "asc" },
        take: 1000,
        select: {
          id: true, numero: true, descricao: true, status: true,
          dataVencimento: true, valorOriginal: true, valorPago: true, parcelaNumero: true, parcelaTotal: true,
        },
      },
    },
  });
  if (!record) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

  // Documentos de Entrada (conferências) deste fornecedor — ligados diretamente
  // (fornecedorId) ou indiretamente através do pedido de compra.
  const documentosEntrada = await prisma.conferenciaCompra.findMany({
    where: {
      OR: [
        { fornecedorId: params.id },
        { pedido: { fornecedorId: params.id } },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      numero: true,
      numeroNF: true,
      status: true,
      dtEmissao: true,
      vrTotal: true,
      createdAt: true,
      numeroCompra: true,
      empresaId: true,
      pedido: { select: { id: true, numero: true } },
      itens: { select: { id: true, vlrTotal: true } },
    },
  });

  // Conta contábil do fornecedor na empresa ativa (escopo do prisma).
  const contaContabil = await prisma.contaContabil.findFirst({
    where: { fornecedorId: params.id },
    select: { codigo: true, nome: true },
  });

  // Compras (processo único SC→CT→PC→DE): um item por pedido, com o
  // documento de entrada dele; DEs avulsos (sem pedido) entram como compra.
  const pedidos = await prisma.pedidoCompra.findMany({
    where: { fornecedorId: params.id },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true, numero: true, numeroCompra: true, empresaId: true, status: true, statusFinanceiro: true, valorTotal: true, createdAt: true,
      conferencia: { select: { id: true, numero: true, numeroNF: true, status: true, dtEmissao: true, vrTotal: true } },
    },
  });
  const compras = [
    ...pedidos.map((p) => ({
      id: p.id, compra: p.numeroCompra ?? p.numero, data: p.createdAt, status: p.status, financeiro: p.statusFinanceiro,
      valor: p.conferencia?.vrTotal != null && Number(p.conferencia.vrTotal) > 0 ? Number(p.conferencia.vrTotal) : Number(p.valorTotal),
      entrada: p.conferencia ? { id: p.conferencia.id, numero: p.conferencia.numero, nf: p.conferencia.numeroNF, status: p.conferencia.status } : null,
      href: `/compras/compra/${p.numeroCompra ?? p.numero}`,
      // Popup da compra (CompraDetalhe) na ficha do fornecedor.
      numeroCompra: p.numeroCompra ?? p.numero, empresaId: p.empresaId,
    })),
    ...documentosEntrada.filter((d) => !d.pedido).map((d) => ({
      id: d.id, compra: d.numero, data: d.createdAt, status: "AVULSA", financeiro: null,
      valor: d.vrTotal != null && Number(d.vrTotal) > 0 ? Number(d.vrTotal) : d.itens.reduce((t, i) => t + Number(i.vlrTotal ?? 0), 0),
      entrada: { id: d.id, numero: d.numero, nf: d.numeroNF, status: d.status }, href: `/suprimentos/conferencias/${d.id}`,
      numeroCompra: d.numeroCompra, empresaId: d.empresaId,
    })),
  ].sort((a, b) => +new Date(b.data) - +new Date(a.data));

  // Notas fiscais do arquivo fiscal (NF-e recebidas e CT-e) deste fornecedor — pelo vínculo ou pelo CNPJ.
  const doc = (record.cpfCnpj ?? "").replace(/\D/g, "");
  const notas = await prisma.documentoFiscalRecebido.findMany({
    where: { OR: [{ fornecedorId: params.id }, ...(doc ? [{ emitenteCnpj: doc }] : [])] },
    orderBy: { dataEmissao: "desc" },
    take: 300,
    select: { id: true, chave: true, tipoDocumento: true, dataEmissao: true, valorTotal: true, situacaoSefaz: true, manifestacao: true, statusVinculo: true },
  });

  // Resumo (últimos 12 meses).
  const desde = new Date(Date.now() - 365 * 86400000);
  const resumo = {
    compras12m: compras.filter((c) => new Date(c.data) >= desde && c.status !== "CANCELADO").length,
    valor12m: compras.filter((c) => new Date(c.data) >= desde && c.status !== "CANCELADO").reduce((t, c) => t + c.valor, 0),
    ultimaCompra: compras.find((c) => c.status !== "CANCELADO")?.data ?? null,
    notas12m: notas.filter((n) => n.dataEmissao && n.dataEmissao >= desde && n.situacaoSefaz !== "CANCELADA").reduce((t, n) => t + Number(n.valorTotal ?? 0), 0),
    cpAberto: record.contasPagar.filter((c) => c.status !== "PAGA").reduce((t, c) => t + Number(c.valorOriginal) - Number(c.valorPago ?? 0), 0),
    temNotasDoCnpj: !!doc && notas.length > 0,
  };

  return NextResponse.json({
    ...record, documentosEntrada, contaContabil, compras, resumo,
    notas: notas.map((n) => ({ ...n, numero: n.chave.slice(25, 34).replace(/^0+/, ""), valorTotal: n.valorTotal != null ? Number(n.valorTotal) : null })),
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;

  const body = schema.safeParse(await req.json());
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? "Dados inválidos" }, { status: 400 });
  // CPF/CNPJ: valida e barra duplicidade por dígitos (qualquer formatação).
  let docNovo: string | null | undefined = undefined;
  if (body.data.cpfCnpj !== undefined) {
    const d = soDigitos(body.data.cpfCnpj);
    if (d) {
      if (!documentoValido(d)) return NextResponse.json({ error: "CPF/CNPJ inválido (dígitos verificadores não conferem)." }, { status: 400 });
      const outro = await fornecedorPorDocumento(d, params.id);
      if (outro) return NextResponse.json({ error: `O fornecedor "${outro.razaoSocial}" já tem este CPF/CNPJ — unifique os cadastros em vez de repetir o documento.`, existenteId: outro.id }, { status: 409 });
      docNovo = formatarDocumento(d);
    } else docNovo = null;
  }
  const data = { ...body.data, ...(docNovo !== undefined ? { cpfCnpj: docNovo } : {}) };
  try {
    const record = await prisma.fornecedor.update({ where: { id: params.id }, data });
    return NextResponse.json(record);
  } catch {
    return NextResponse.json({ error: "CPF/CNPJ já cadastrado por outro fornecedor" }, { status: 409 });
  }
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;

  // Block deletion if supplier has purchase orders or quotations
  const [pedidos, cotacoes] = await Promise.all([
    prisma.pedidoCompra.count({ where: { fornecedorId: params.id } }),
    prisma.cotacaoFornecedor.count({ where: { fornecedorId: params.id } }),
  ]);
  if (pedidos > 0 || cotacoes > 0) {
    const parts = [];
    if (pedidos > 0) parts.push(`${pedidos} pedido(s) de compra`);
    if (cotacoes > 0) parts.push(`${cotacoes} cotação(ões)`);
    return NextResponse.json(
      { error: `Não é possível excluir: fornecedor possui ${parts.join(" e ")} vinculado(s).` },
      { status: 409 }
    );
  }
  // Remove product links first, then delete
  await prisma.$transaction([
    prisma.fornecedorContato.deleteMany({ where: { fornecedorId: params.id } }),
    prisma.produtoFornecedor.deleteMany({ where: { fornecedorId: params.id } }),
    prisma.fornecedor.delete({ where: { id: params.id } }),
  ]);
  return NextResponse.json({ ok: true });
}
