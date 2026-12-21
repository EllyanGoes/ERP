export const dynamic = "force-dynamic";
// Clientes no PDV: busca, ficha com histórico de compras e cadastro rápido. O
// cadastro completo (fiscal, limite, cobrança) continua em Cadastros, Clientes.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { garantirContaContabilCliente } from "@/lib/conta-contabil";
import { vincularClienteEmpresa, whereClientesDasEmpresas } from "@/lib/clientes-escopo";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { documentoValido, formatarDocumento, soDigitos } from "@/lib/cpf-cnpj";
import { decimalToNumber as n } from "@/lib/utils";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { empresaDaSessao, erro, terminalDaSessao } from "@/lib/pdv/servidor";

const nomeDe = (c: { razaoSocial: string; nomeFantasia: string | null }) => c.nomeFantasia || c.razaoSocial;

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.clientes.ver");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const sp = new URL(req.url).searchParams;
  const id = sp.get("id");
  if (id) return ficha(empresaId, id);

  const q = (sp.get("q") ?? "").trim();
  const digitos = soDigitos(q);
  const saldos = await db.creditoCliente.groupBy({
    by: ["clienteId"], where: { empresaId, status: "ATIVO" }, _sum: { valor: true, valorUsado: true },
  });
  const saldoDe = new Map<string, number>();
  for (const s of saldos) { const v = round2(n(s._sum.valor) - n(s._sum.valorUsado)); if (v > 0) saldoDe.set(s.clienteId, v); }
  // O documento é guardado com ou sem pontuação: a busca compara só os dígitos.
  const porDoc = digitos.length >= 3
    ? await db.$queryRaw<{ id: string }[]>`SELECT id FROM "Cliente" WHERE regexp_replace(coalesce("cpfCnpj", ''), '\\D', '', 'g') LIKE ${`%${digitos}%`} LIMIT 200`
    : [];
  const clientes = await db.cliente.findMany({
    where: {
      AND: [
        { status: "ATIVO", id: { not: CONSUMIDOR_FINAL_ID } },
        whereClientesDasEmpresas([empresaId]),
        sp.get("credito") === "1" ? { id: { in: Array.from(saldoDe.keys()) } } : {},
        q ? {
          OR: [
            { razaoSocial: { contains: q, mode: "insensitive" } },
            { nomeFantasia: { contains: q, mode: "insensitive" } },
            { id: { in: porDoc.map((x) => x.id) } },
          ],
        } : {},
      ],
    },
    orderBy: { razaoSocial: "asc" }, take: 50,
    select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true },
  });
  return NextResponse.json({ data: clientes.map((c) => ({ id: c.id, nome: nomeDe(c), doc: formatarDocumento(c.cpfCnpj) || null, saldo: saldoDe.get(c.id) ?? 0 })) });
}

async function ficha(empresaId: string, id: string) {
  const compras = { empresaId, clienteId: id, status: { not: "CANCELADO" as const } };
  const [c, pedidos, total, abertos] = await Promise.all([
    db.cliente.findFirst({
      where: { AND: [{ id }, whereClientesDasEmpresas([empresaId])] },
      select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, telefone: true, celular: true, email: true, logradouro: true, numero: true, bairro: true, cidade: true, estado: true },
    }),
    db.pedidoVenda.findMany({
      where: { empresaId, clienteId: id }, orderBy: [{ dataEmissao: "desc" }, { createdAt: "desc" }], take: 30,
      select: {
        id: true, numero: true, dataEmissao: true, valorTotal: true, status: true, statusFinanceiro: true, statusEntrega: true, formaPagamento: true,
        itens: { select: { id: true, quantidade: true, item: { select: { descricao: true, unidadeMedida: true, unidade: { select: { sigla: true } } } } } },
      },
    }),
    db.pedidoVenda.aggregate({ where: compras, _count: true, _sum: { valorTotal: true }, _max: { dataEmissao: true } }),
    db.contaReceber.findMany({ where: { empresaId, clienteId: id, status: { in: ["ABERTA", "PARCIAL", "VENCIDA"] } }, select: { valorOriginal: true, valorPago: true, dataVencimento: true } }),
  ]);
  if (!c) return erro("Cliente não encontrado.", 404);
  const hoje = new Date(`${diaSP(new Date())}T00:00:00.000Z`); // vence hoje ainda não é vencido
  const falta = (x: (typeof abertos)[number]) => n(x.valorOriginal) - n(x.valorPago ?? 0);
  return NextResponse.json({
    data: {
      id: c.id, nome: nomeDe(c), razaoSocial: c.razaoSocial, doc: formatarDocumento(c.cpfCnpj) || null,
      telefone: c.celular || c.telefone, email: c.email,
      endereco: [[c.logradouro, c.numero].filter(Boolean).join(", "), c.bairro, [c.cidade, c.estado].filter(Boolean).join("/")].filter(Boolean).join(" - ") || null,
      compras: total._count, totalComprado: n(total._sum.valorTotal ?? 0), ultimaCompra: total._max.dataEmissao,
      emAberto: round2(abertos.reduce((s, x) => s + falta(x), 0)),
      vencido: round2(abertos.filter((x) => x.dataVencimento && x.dataVencimento < hoje).reduce((s, x) => s + falta(x), 0)),
      pedidos: pedidos.map((p) => ({
        id: p.id, numero: p.numero, data: p.dataEmissao, total: n(p.valorTotal), forma: p.formaPagamento, cancelado: p.status === "CANCELADO",
        pago: p.statusFinanceiro === "RECEBIDO", entregue: p.statusEntrega === "ENTREGUE",
        itens: p.itens.map((i) => ({ id: i.id, descricao: i.item.descricao, quantidade: n(i.quantidade), un: i.item.unidade?.sigla || i.item.unidadeMedida })),
      })),
    },
  });
}

const texto = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
const schema = z.object({
  nome: z.string().trim().min(2, "Informe o nome").max(150),
  // Pessoa física pode vir sem CPF (só nome + contato); preenchido, tem de ser válido.
  cpfCnpj: z.string().optional().nullable().transform((v) => v?.trim() || "").refine((v) => !v || documentoValido(v), "CPF ou CNPJ inválido. Confira os números."),
  telefone: texto(30), logradouro: texto(150), numero: texto(20), bairro: texto(100), cidade: texto(100),
  estado: texto(2).transform((v) => v?.toUpperCase() ?? null),
  // Cadastro completo. Sem "celular" (aparelho antigo), o telefone vai para o celular.
  tipoPessoa: z.enum(["FISICA", "JURIDICA"]).optional(),
  tipoCliente: z.enum(["CONSUMIDOR", "REVENDEDOR"]).optional().nullable(),
  nomeFantasia: texto(150), ie: texto(30), cep: texto(9), complemento: texto(100), observacoes: texto(1000),
  email: texto(150).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "E-mail inválido."),
  celular: z.string().trim().max(30).optional().nullable(),
  terminalId: z.string().min(1).optional(), // cadastro feito no balcão: vale a empresa do aparelho
});

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.clientes.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);
  const { terminalId, nome, cpfCnpj, telefone, celular, tipoPessoa, ...resto } = parsed.data;
  let empresaId = empresaDaSessao(auth.session);
  if (terminalId) {
    const t = await terminalDaSessao(auth.session, terminalId);
    if (!t.ok) return t.response;
    empresaId = t.terminal.empresaId;
  }
  const doc = soDigitos(cpfCnpj);
  const pessoa = tipoPessoa ?? (doc.length === 14 ? "JURIDICA" : "FISICA");
  const fone = soDigitos(celular ?? "") || soDigitos(telefone ?? "");
  if (!doc && pessoa === "JURIDICA") return erro("Pessoa jurídica precisa do CNPJ.", 400);
  if (!doc && fone.length < 10) return erro("Sem CPF, informe o celular ou o telefone com DDD.", 400);
  if (doc && tipoPessoa && doc.length !== (tipoPessoa === "FISICA" ? 11 : 14)) return erro(tipoPessoa === "FISICA" ? "Pessoa física usa CPF (11 dígitos)." : "Pessoa jurídica usa CNPJ (14 dígitos).", 400);
  const contato = celular === undefined ? { celular: telefone } : { celular: celular?.trim() || null, telefone };
  const resposta = (c: { id: string; razaoSocial: string; nomeFantasia: string | null }, aviso: string | null, status: number) =>
    NextResponse.json({ data: { id: c.id, nome: nomeDe(c), doc: doc.slice(-4), aviso } }, { status });

  // Cadastro único no grupo: o mesmo documento usa o cliente que já existe.
  const existente = async () => {
    const [achado] = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "Cliente" WHERE regexp_replace(coalesce("cpfCnpj", ''), '\\D', '', 'g') = ${doc} LIMIT 1`;
    if (!achado) return null;
    const c = await db.cliente.findUniqueOrThrow({ where: { id: achado.id }, select: { id: true, razaoSocial: true, nomeFantasia: true, status: true } });
    if (c.status === "INATIVO") return erro(`${nomeDe(c)} está inativo no cadastro. Peça ao escritório para reativar.`, 409);
    await vincularClienteEmpresa(c.id, empresaId);
    return resposta(c, `Este documento já era de ${nomeDe(c)}. Usamos o cadastro que existe.`, 200);
  };
  // Sem CPF: o mesmo celular/telefone com o mesmo primeiro nome é a mesma pessoa (evita duplicar a cada compra).
  const mesmoContato = async () => {
    const fim = fone.slice(-8);
    const linhas = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Cliente" WHERE "tipoPessoa" = 'FISICA'
        AND (right(regexp_replace(coalesce(celular, ''), '\\D', '', 'g'), 8) = ${fim} OR right(regexp_replace(coalesce(telefone, ''), '\\D', '', 'g'), 8) = ${fim})
      LIMIT 10`;
    const primeiro = (s: string) => s.trim().split(/\s+/)[0]?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() ?? "";
    const cands = linhas.length ? await db.cliente.findMany({ where: { id: { in: linhas.map((l) => l.id) } }, select: { id: true, razaoSocial: true, nomeFantasia: true, status: true } }) : [];
    const c = cands.find((x) => primeiro(x.razaoSocial) === primeiro(nome) && x.status !== "INATIVO");
    if (!c) return null;
    await vincularClienteEmpresa(c.id, empresaId);
    return resposta(c, `${nomeDe(c)} já estava cadastrado com este telefone. Usamos o cadastro que existe.`, 200);
  };
  const antes = doc ? await existente() : await mesmoContato();
  if (antes) return antes;
  try {
    const c = await db.cliente.create({
      data: {
        tipoPessoa: pessoa, razaoSocial: nome, cpfCnpj: doc ? formatarDocumento(doc) : null, ...contato, ...resto,
        status: "ATIVO", empresas: [empresaId], criadoPor: auth.session.nome,
      },
      select: { id: true, razaoSocial: true, nomeFantasia: true },
    });
    await garantirContaContabilCliente(c.id).catch(() => null);
    return resposta(c, null, 201);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && doc) { const r = await existente(); if (r) return r; }
    throw e;
  }
}
