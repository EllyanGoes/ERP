export const dynamic = "force-dynamic";
// Caixas do PDV. POST recebe o caixa inteiro como está no aparelho e grava só o
// que falta: pode repetir à vontade. GET lista os caixas das lojas
// (empresas) a que o usuário tem acesso: o gerente de uma loja só vê a dele.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { contabilizarTransferencia } from "@/lib/contabilidade";
import { decimalToNumber } from "@/lib/utils";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { empresaDaSessao, erro, periodoDaUrl } from "@/lib/pdv/servidor";

const valor = z.number().min(0).max(99_999_999);
const schema = z.object({
  chave: z.string().uuid(),
  empresaId: z.string().min(1),
  aparelho: z.string().min(1).max(60),
  contaId: z.string().min(1),
  operador: z.string().min(1).max(120),
  abertoEm: z.string().datetime(),
  inicial: valor,
  movimentos: z.array(z.object({
    chave: z.string().uuid(),
    tipo: z.enum(["SANGRIA", "SUPRIMENTO"]),
    valor: valor.min(0.01),
    motivo: z.string().min(1).max(200),
    contaId: z.string().min(1).nullable(),
    operador: z.string().min(1).max(120),
    feitoEm: z.string().datetime(),
  })).max(500),
  fechamento: z.object({
    fechadoEm: z.string().datetime(),
    operador: z.string().min(1).max(120),
    esperado: z.number().min(-99_999_999).max(99_999_999), // negativo: sangria maior que o caixa
    contado: valor,
    formas: z.array(z.object({ forma: z.string(), valor: z.number() })).max(50),
    observacao: z.string().max(500).nullable(),
  }).nullable(),
});
type Movimento = z.infer<typeof schema>["movimentos"][number];

const repetido = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
/** Relógio adiantado do aparelho não cria lançamento no futuro. */
const quando = (iso: string) => new Date(Math.min(Date.parse(iso), Date.now()));

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.caixa.inserir");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return erro("Caixa com dados inválidos.", 400);
  const t = parsed.data;
  const { empresaId } = t;
  if (empresaDaSessao(auth.session) !== empresaId) {
    return erro("Entre no ERP na empresa deste caixa para enviar.", 409);
  }

  const conta = await db.contaBancaria.findFirst({ where: { id: t.contaId, empresaId, tipo: "CAIXA" }, select: { id: true } });
  if (!conta) return erro("A conta deste caixa não existe mais. Fale com o gerente.", 422);

  let turno = await db.pdvTurno.findUnique({ where: { id: t.chave }, select: { empresaId: true } });
  if (!turno) {
    try {
      turno = await db.pdvTurno.create({
        data: {
          id: t.chave, empresaId, aparelho: t.aparelho, contaId: conta.id, usuarioId: auth.session.sub,
          operador: t.operador, abertoEm: quando(t.abertoEm), inicial: round2(t.inicial),
        },
        select: { empresaId: true },
      });
    } catch (e) { if (!repetido(e)) throw e; }
  }
  if (turno && turno.empresaId !== empresaId) return erro("Este caixa é de outra empresa.", 409);

  const gravados = new Set((await db.pdvTurnoMovimento.findMany({ where: { turnoId: t.chave }, select: { id: true } })).map((m) => m.id));
  for (const m of t.movimentos) if (!gravados.has(m.chave)) await gravarMovimento(t.chave, empresaId, conta.id, m);

  if (t.fechamento) {
    const f = t.fechamento;
    await db.pdvTurno.updateMany({
      where: { id: t.chave, fechadoEm: null },
      data: {
        fechadoEm: quando(f.fechadoEm), fechadoPor: f.operador, esperado: round2(f.esperado), contado: round2(f.contado),
        formas: f.formas, observacao: f.observacao?.trim() || null,
      },
    });
  }
  return NextResponse.json({ data: { ok: true } });
}

/**
 * Com outra conta, é uma transferência (duas pernas, como em /financeiro). O
 * dinheiro já saiu da gaveta: se a conta não vale mais, o movimento é gravado
 * com a pendência para o gerente lançar.
 */
async function gravarMovimento(turnoId: string, empresaId: string, caixaId: string, m: Movimento) {
  const v = round2(m.valor);
  const outra = m.contaId
    ? await db.contaBancaria.findFirst({ where: { id: m.contaId, empresaId, ativo: true, compensacao: false, tipo: { not: "CARTAO" }, NOT: { id: caixaId } }, select: { id: true } })
    : null;
  const lancamentoId = outra ? crypto.randomUUID() : null;
  const parId = crypto.randomUUID();
  const feitoEm = quando(m.feitoEm);
  const perna = {
    empresaId, tipo: "TRANSFERENCIA" as const, criadoPor: m.operador,
    descricao: `${m.tipo === "SANGRIA" ? "Sangria" : "Suprimento"} do caixa: ${m.motivo}`,
    dataLancamento: new Date(`${diaSP(feitoEm)}T00:00:00.000Z`),
  };
  const [de, para] = m.tipo === "SANGRIA" ? [caixaId, outra?.id ?? ""] : [outra?.id ?? "", caixaId];
  try {
    await db.$transaction(async (tx) => {
      await tx.pdvTurnoMovimento.create({
        data: {
          id: m.chave, turnoId, tipo: m.tipo, valor: v, motivo: m.motivo, contaId: m.contaId, operador: m.operador, feitoEm, lancamentoId,
          pendencia: m.contaId && !outra ? "A outra conta não está mais ativa. Lance a transferência no Financeiro." : null,
        },
      });
      if (!lancamentoId) return;
      await tx.lancamentoFinanceiro.create({ data: { ...perna, id: lancamentoId, valor: -v, contaBancariaId: de } });
      await tx.lancamentoFinanceiro.create({ data: { ...perna, id: parId, valor: v, contaBancariaId: para, transferenciaParId: lancamentoId } });
      await tx.lancamentoFinanceiro.update({ where: { id: lancamentoId }, data: { transferenciaParId: parId } });
    });
  } catch (e) {
    if (repetido(e)) return; // outro envio gravou primeiro
    throw e;
  }
  if (lancamentoId) await contabilizarTransferencia(lancamentoId).catch((e) => console.error("[pdv/turnos] contabilizar:", e));
}

export async function GET(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.fechamentos.ver");
  if (!auth.ok) return auth.response;
  const p = periodoDaUrl(req, auth.session);
  if (!p) return erro("Período inválido.", 400);
  const empresaId = { in: p.lojas };
  const n = (v: unknown) => decimalToNumber(v ?? 0);

  const turnos = await db.pdvTurno.findMany({
    // Caixa ainda aberto aparece sempre: pode ter ficado de outro dia.
    where: { empresaId, OR: [{ abertoEm: { gte: p.inicio, lt: p.fim } }, { fechadoEm: { gte: p.inicio, lt: p.fim } }, { fechadoEm: null }] }, orderBy: { abertoEm: "desc" }, take: 200,
    include: { empresa: { select: { razaoSocial: true, nomeFantasia: true } }, movimentos: { orderBy: { feitoEm: "asc" } } },
  });
  const ids = turnos.map((t) => t.id);
  const contaIds = Array.from(new Set(turnos.flatMap((t) => [t.contaId, ...t.movimentos.map((m) => m.contaId ?? "")]).filter(Boolean)));
  const [contas, pagos, creditos] = await Promise.all([
    db.contaBancaria.findMany({ where: { id: { in: contaIds } }, select: { id: true, nome: true } }),
    db.pedidoVendaPagamento.findMany({
      where: { contaBancaria: { tipo: "CAIXA" }, pedidoVenda: { empresaId, pdvTurnoId: { in: ids }, status: { not: "CANCELADO" } } },
      select: { valor: true, pedidoVenda: { select: { pdvTurnoId: true } } },
    }),
    db.creditoCliente.findMany({ where: { empresaId, pdvTurnoId: { in: ids }, status: "ATIVO" }, select: { id: true, pdvTurnoId: true } }),
  ]);
  const doCredito = new Map(creditos.map((c) => [c.id, c.pdvTurnoId]));
  const depositos = await db.lancamentoFinanceiro.findMany({
    where: { empresaId, creditoClienteId: { in: creditos.map((c) => c.id) }, contaBancaria: { tipo: "CAIXA" } },
    select: { valor: true, creditoClienteId: true },
  });
  // Dinheiro que o ERP registrou em cada caixa, para comparar com o aparelho.
  const noErp = new Map<string, number>();
  const somar = (id: string | null | undefined, v: unknown) => { if (id) noErp.set(id, round2((noErp.get(id) ?? 0) + n(v))); };
  for (const p of pagos) somar(p.pedidoVenda.pdvTurnoId, p.valor);
  for (const d of depositos) somar(doCredito.get(d.creditoClienteId ?? ""), d.valor);
  const nome = new Map(contas.map((c) => [c.id, c.nome]));

  return NextResponse.json({
    data: turnos.map((t) => {
      const total = (tipo: string) => round2(t.movimentos.filter((m) => m.tipo === tipo).reduce((s, m) => s + n(m.valor), 0));
      const suprimentos = total("SUPRIMENTO"), sangrias = total("SANGRIA"), erp = noErp.get(t.id) ?? 0;
      const esperado = t.esperado == null ? null : n(t.esperado);
      const recebido = esperado == null ? null : round2(esperado - n(t.inicial) - suprimentos + sangrias);
      return {
        id: t.id, loja: t.empresa.nomeFantasia || t.empresa.razaoSocial, aparelho: t.aparelho, conta: nome.get(t.contaId) ?? "", operador: t.operador, abertoEm: t.abertoEm, inicial: n(t.inicial),
        fechadoEm: t.fechadoEm, fechadoPor: t.fechadoPor, suprimentos, sangrias, recebido, esperado,
        contado: t.contado == null ? null : n(t.contado),
        diferenca: esperado == null ? null : round2(n(t.contado) - esperado),
        formas: (t.formas as { forma: string; valor: number }[] | null) ?? [], observacao: t.observacao,
        dinheiroErp: erp, confere: recebido == null || Math.abs(recebido - erp) < 0.01,
        movimentos: t.movimentos.map((m) => ({ id: m.id, tipo: m.tipo, valor: n(m.valor), motivo: m.motivo, conta: m.contaId ? nome.get(m.contaId) ?? "" : null, operador: m.operador, feitoEm: m.feitoEm, pendencia: m.pendencia })),
      };
    }),
  });
}
