export const dynamic = "force-dynamic";
// Padrões do balcão da empresa ativa.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao, erro } from "@/lib/pdv/servidor";

export async function GET() {
  // O Caixa também lê (para saber se o crédito de clientes está ligado).
  const auth = await requireModuloOuPermissao("pdv", "pdv.configuracao.ver");
  if (!auth.ok) return auth.response;
  const empresaId = empresaDaSessao(auth.session);
  const [config, naturezas, tabelas, condicoes, terminais] = await Promise.all([
    db.pdvConfig.findUnique({ where: { empresaId } }),
    db.naturezaFinanceira.findMany({ where: { empresaId, tipo: "ENTRADA", ativo: true }, orderBy: [{ codigo: "asc" }, { nome: "asc" }], select: { id: true, codigo: true, nome: true } }),
    db.tabelaPreco.findMany({ where: { empresaId, ativa: true }, orderBy: { codigo: "asc" }, select: { id: true, codigo: true, descricao: true } }),
    db.condicaoPagamento.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, semVencimento: true } }),
    db.pdvTerminal.findMany({ where: { empresaId }, orderBy: { numero: "asc" }, select: { id: true, numero: true, nome: true, ativo: true, ultimoAcessoEm: true, criadoPor: true, createdAt: true } }),
  ]);
  return NextResponse.json({ data: { config, naturezas, tabelas, condicoes, terminais } });
}

const schema = z.object({
  naturezaFinanceiraId: z.string().min(1, "Escolha a natureza financeira"),
  naturezaRevendaId: z.string().min(1).nullable().default(null),
  condicaoCombinarId: z.string().min(1).nullable().default(null),
  condicaoEntregaId: z.string().min(1).nullable().default(null),
  appEstoquista: z.boolean().default(true),
  appMotorista: z.boolean().default(true),
  fotoObrigatoria: z.boolean().default(true),
  financeiroNoErp: z.boolean().default(false),
  notaNoErp: z.boolean().default(false),
  tabelaPrecoId: z.string().min(1).nullable(),
  condicaoVistaId: z.string().min(1, "Escolha a condição à vista"),
  condicaoPrazoId: z.string().min(1).nullable(),
  permitePrazo: z.boolean(),
  permiteCredito: z.boolean(),
  // Saiu da tela: a finalização do pedido pergunta "Deseja faturar?". Fica CAIXA.
  modoPadrao: z.enum(["CAIXA", "FATURAR"]).default("CAIXA").transform(() => "CAIXA" as const),
  descontoMaxPct: z.number().min(0, "O limite de desconto vai de 0 a 100%").max(100, "O limite de desconto vai de 0 a 100%"),
});

export async function PUT(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.configuracao.editar");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);
  const d = parsed.data;
  if (d.permitePrazo && !d.condicaoPrazoId) return erro("Escolha a condição da venda a prazo", 400);
  const empresaId = empresaDaSessao(auth.session);
  if (d.condicaoCombinarId && !(await db.condicaoPagamento.count({ where: { id: d.condicaoCombinarId, semVencimento: true, ativo: true } }))) {
    return erro("A condição padrão do pedido precisa ser uma condição sem vencimento.", 422);
  }

  const [nat, tab, cond] = await Promise.all([
    db.naturezaFinanceira.count({ where: { id: { in: [d.naturezaFinanceiraId, d.naturezaRevendaId].filter((v): v is string => !!v) }, empresaId, tipo: "ENTRADA" } }),
    d.tabelaPrecoId ? db.tabelaPreco.count({ where: { id: d.tabelaPrecoId, empresaId } }) : 1,
    db.condicaoPagamento.count({ where: { id: { in: [d.condicaoVistaId, d.condicaoPrazoId, d.condicaoCombinarId, d.condicaoEntregaId].filter((v): v is string => !!v) } } }),
  ]);
  const condEsperadas = new Set([d.condicaoVistaId, d.condicaoPrazoId, d.condicaoCombinarId, d.condicaoEntregaId].filter(Boolean)).size;
  if (nat !== new Set([d.naturezaFinanceiraId, d.naturezaRevendaId].filter(Boolean)).size || !tab || cond !== condEsperadas) return erro("Um dos cadastros escolhidos não pertence a esta empresa", 422);

  const dados = { ...d, atualizadoPor: auth.session.nome };
  const config = await db.pdvConfig.upsert({ where: { empresaId }, update: dados, create: { empresaId, ...dados } });
  return NextResponse.json({ data: config });
}
