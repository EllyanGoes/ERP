export const dynamic = "force-dynamic";
// Crédito do cliente no PDV: busca de cliente, extrato e entrada de dinheiro
// (adiantamento/conta corrente). Troca e devolução nascem de uma venda, pela
// rota de devoluções, porque também voltam o estoque.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { proximaSequenciaDaEmpresa } from "@/lib/empresa";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { whereClientesDasEmpresas } from "@/lib/clientes-escopo";
import { contabilizarDepositoCredito } from "@/lib/contabilidade";
import { formaEletronicaNoCaixa } from "@/lib/roteamento-conta";
import { decimalToNumber as n, generateDocNumber } from "@/lib/utils";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { empresaDaSessao, erro } from "@/lib/pdv/servidor";

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao("comercial", "pdv.creditos.ver");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const { searchParams } = new URL(req.url);
  const clienteId = searchParams.get("clienteId");

  if (!clienteId) {
    const q = (searchParams.get("q") ?? "").trim();
    const digitos = q.replace(/\D/g, "");
    const saldos = await db.creditoCliente.groupBy({
      by: ["clienteId"], where: { empresaId, status: "ATIVO" }, _sum: { valor: true, valorUsado: true },
    });
    const saldoDe = new Map(saldos.map((s) => [s.clienteId, round2(n(s._sum.valor) - n(s._sum.valorUsado))]));
    const clientes = await db.cliente.findMany({
      where: {
        AND: [
          { status: "ATIVO", id: { not: CONSUMIDOR_FINAL_ID } },
          whereClientesDasEmpresas([empresaId]),
          // Sem busca: só quem tem saldo.
          q ? {
            OR: [
              { razaoSocial: { contains: q, mode: "insensitive" } },
              { nomeFantasia: { contains: q, mode: "insensitive" } },
              { cpfCnpj: { contains: q } },
              ...(digitos.length >= 3 ? [{ cpfCnpj: { contains: digitos } }] : []),
            ],
          } : { id: { in: Array.from(saldoDe.keys()) } },
        ],
      },
      orderBy: { razaoSocial: "asc" }, take: 50,
      select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true },
    });
    return NextResponse.json({
      data: clientes.map((c) => ({ id: c.id, nome: c.nomeFantasia || c.razaoSocial, doc: c.cpfCnpj, saldo: saldoDe.get(c.id) ?? 0 })),
    });
  }

  const [creditos, usos, vendas] = await Promise.all([
    db.creditoCliente.findMany({ where: { empresaId, clienteId }, orderBy: { createdAt: "desc" } }),
    db.creditoClienteUso.findMany({
      where: { empresaId, pedidoVenda: { clienteId } }, orderBy: { createdAt: "desc" },
      select: { id: true, valor: true, createdAt: true, pedidoVenda: { select: { numero: true } } },
    }),
    // Vendas que podem gerar troca/devolução: já pagas e com material entregue.
    db.pedidoVenda.findMany({
      where: { empresaId, clienteId, statusFinanceiro: "RECEBIDO", status: { not: "CANCELADO" }, statusEntrega: { in: ["ENTREGUE", "PARCIAL"] } },
      orderBy: { dataEmissao: "desc" }, take: 20,
      select: { id: true, numero: true, dataEmissao: true, valorTotal: true },
    }),
  ]);
  const extrato = [
    ...creditos.map((c) => ({
      id: c.id, tipo: c.origem, numero: c.numero, data: c.createdAt, valor: n(c.valor), cancelado: c.status === "CANCELADO",
      observacoes: c.observacoes, forma: c.forma,
      podeEstornar: ["ADIANTAMENTO", "CONTA_CORRENTE"].includes(c.origem) && c.status === "ATIVO" && n(c.valorUsado) === 0,
    })),
    ...usos.map((u) => ({
      id: u.id, tipo: "USO", numero: u.pedidoVenda.numero, data: u.createdAt, valor: -n(u.valor), cancelado: false,
      observacoes: null, forma: null, podeEstornar: false,
    })),
  ].sort((a, b) => b.data.getTime() - a.data.getTime());
  const saldo = round2(creditos.filter((c) => c.status === "ATIVO").reduce((s, c) => s + n(c.valor) - n(c.valorUsado), 0));
  return NextResponse.json({ data: { saldo, extrato, vendas: vendas.map((v) => ({ ...v, valorTotal: n(v.valorTotal) })) } });
}

const schema = z.object({
  chave: z.string().uuid(), // gerada na tela: clique duplo não lança duas vezes
  clienteId: z.string().min(1, "Escolha o cliente"),
  origem: z.enum(["ADIANTAMENTO", "CONTA_CORRENTE"]),
  valor: z.number().min(0.01, "Informe o valor").max(99_999_999),
  forma: z.string().min(1, "Escolha a forma de pagamento"),
  contaBancariaId: z.string().min(1, "Escolha a conta que recebeu o dinheiro"),
  observacoes: z.string().max(300).nullable().optional(),
  pdvTurnoId: z.string().uuid().nullable().optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.creditos.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);
  const d = parsed.data;
  const empresaId = empresaDaSessao(auth.session);
  const valor = round2(d.valor);

  if (d.clienteId === CONSUMIDOR_FINAL_ID) return erro("Crédito exige um cliente cadastrado.", 422);
  const [config, cliente, conta, forma] = await Promise.all([
    db.pdvConfig.findUnique({ where: { empresaId }, select: { permiteCredito: true } }),
    db.cliente.findFirst({ where: { AND: [{ id: d.clienteId, status: "ATIVO" }, whereClientesDasEmpresas([empresaId])] }, select: { razaoSocial: true } }),
    db.contaBancaria.findFirst({ where: { id: d.contaBancariaId, empresaId, ativo: true, compensacao: false }, select: { id: true } }),
    db.formaPagamento.findFirst({ where: { nome: d.forma, ativo: true }, select: { tipo: true } }),
  ]);
  if (config?.permiteCredito === false) return erro("O crédito de clientes está desligado no PDV.", 422);
  if (!cliente) return erro("Cliente não encontrado.", 404);
  if (!conta) return erro("A conta escolhida não é desta empresa.", 422);
  if (!forma) return erro("Forma de pagamento não encontrada.", 422);
  // Cartão cai líquido de taxa na administradora; aqui o crédito é pelo valor cheio.
  if (forma.tipo === "CARTAO_CREDITO" || forma.tipo === "CARTAO_DEBITO") return erro("Crédito não pode ser recebido em cartão. Use dinheiro, Pix ou transferência.", 422);
  if (await formaEletronicaNoCaixa(db, empresaId, [{ forma: d.forma, contaBancariaId: conta.id }])) {
    return erro(`A forma "${d.forma}" não pode ser recebida no Caixa em Dinheiro. Escolha a conta bancária.`, 422);
  }

  const repetido = () => db.creditoCliente.findFirst({ where: { id: d.chave, empresaId }, select: { id: true, numero: true } });
  const antes = await repetido();
  if (antes) return NextResponse.json({ data: antes });

  const numero = generateDocNumber("CRC", await proximaSequenciaDaEmpresa(empresaId, "CRC"));
  const rotulo = d.origem === "ADIANTAMENTO" ? "Adiantamento de cliente" : "Conta corrente de cliente";
  try {
    await db.$transaction([
      db.creditoCliente.create({
        data: {
          id: d.chave, empresaId, numero, clienteId: d.clienteId, origem: d.origem, forma: d.forma, valor, pdvTurnoId: d.pdvTurnoId ?? null,
          observacoes: d.observacoes?.trim() || null, criadoPor: auth.session.nome,
        },
      }),
      db.lancamentoFinanceiro.create({
        data: {
          empresaId, tipo: "RECEITA", valor, contaBancariaId: conta.id, creditoClienteId: d.chave,
          descricao: `${rotulo} — ${numero}`, favorecido: cliente.razaoSocial,
          dataLancamento: new Date(`${diaSP(new Date())}T00:00:00.000Z`), criadoPor: auth.session.nome,
        },
      }),
    ]);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const r = await repetido();
      if (r) return NextResponse.json({ data: r });
    }
    throw e;
  }
  await contabilizarDepositoCredito(d.chave).catch((e) => console.error(`[pdv/creditos] contabilizar ${numero}:`, e));
  return NextResponse.json({ data: { id: d.chave, numero } }, { status: 201 });
}
