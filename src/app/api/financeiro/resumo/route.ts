export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { saldosTodasContas } from "@/lib/financeiro";

// GET /api/financeiro/resumo — painel do app (celular): saldos das contas, contas
// a receber/pagar em aberto (vencidas, hoje, próximos 7 e 30 dias), projeção dos
// próximos 14 dias e as que vencem hoje / estão atrasadas. Só títulos em aberto
// (valorOriginal − valorPago), sem os sem data prevista. Datas de vencimento são
// meia-noite UTC; "hoje" é o dia em São Paulo.
const DIA = 86_400_000;
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

type Faixas = { vencido: number; qtdVencido: number; hoje: number; qtdHoje: number; ate7: number; ate30: number };
const faixasVazias = (): Faixas => ({ vencido: 0, qtdVencido: 0, hoje: 0, qtdHoje: 0, ate7: 0, ate30: 0 });

export async function GET() {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;

  const hoje = new Date(`${hojeSP()}T00:00:00.000Z`);
  const ate = new Date(hoje.getTime() + 31 * DIA);
  const whereAberto = { status: { in: ["ABERTA", "VENCIDA", "PARCIAL"] as ("ABERTA" | "VENCIDA" | "PARCIAL")[] }, dataVencimento: { not: null, lt: ate } };

  const [contas, saldos, cr, cp] = await Promise.all([
    prisma.contaBancaria.findMany({ where: { ativo: true, compensacao: false }, select: { id: true, nome: true, tipo: true, saldoInicial: true }, orderBy: { nome: "asc" } }),
    saldosTodasContas(),
    prisma.contaReceber.findMany({
      where: whereAberto,
      select: { id: true, numero: true, descricao: true, dataVencimento: true, valorOriginal: true, valorPago: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } },
    }),
    prisma.contaPagar.findMany({
      where: whereAberto,
      select: { id: true, numero: true, descricao: true, dataVencimento: true, valorOriginal: true, valorPago: true, fornecedor: { select: { razaoSocial: true, nomeFantasia: true } } },
    }),
  ]);

  const dias = Array.from({ length: 14 }, (_, i) => ({ data: new Date(hoje.getTime() + i * DIA).toISOString().slice(0, 10), entradas: 0, saidas: 0 }));
  type Item = { id: string; numero: string; descricao: string; parceiro: string | null; vencimento: string; valor: number; atrasoDias: number };

  function processar<T extends { id: string; numero: string; descricao: string; dataVencimento: Date | null; valorOriginal: unknown; valorPago: unknown }>(
    lista: T[], parceiro: (t: T) => string | null, lado: "entradas" | "saidas",
  ) {
    const f = faixasVazias();
    const urgentes: Item[] = [];
    for (const t of lista) {
      const aberto = Number(t.valorOriginal) - Number(t.valorPago);
      if (aberto <= 0.004 || !t.dataVencimento) continue;
      const d = Math.round((t.dataVencimento.getTime() - hoje.getTime()) / DIA);
      if (d < 0) { f.vencido += aberto; f.qtdVencido++; }
      else {
        if (d === 0) { f.hoje += aberto; f.qtdHoje++; }
        if (d < 7) f.ate7 += aberto;
        if (d < 30) f.ate30 += aberto;
        if (d < 14) dias[d][lado] += aberto;
      }
      if (d <= 0) urgentes.push({ id: t.id, numero: t.numero, descricao: t.descricao, parceiro: parceiro(t), vencimento: t.dataVencimento.toISOString().slice(0, 10), valor: aberto, atrasoDias: -d });
    }
    urgentes.sort((a, b) => b.valor - a.valor);
    return { ...f, urgentes: urgentes.slice(0, 15), qtdUrgentes: urgentes.length };
  }

  const nomeP = (p: { razaoSocial: string; nomeFantasia: string | null } | null) => (p ? p.nomeFantasia || p.razaoSocial : null);
  const receber = processar(cr, (t) => nomeP(t.cliente), "entradas");
  const pagar = processar(cp, (t) => nomeP(t.fornecedor), "saidas");
  const contasOut = contas
    .map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, saldo: saldos.get(c.id) ?? Number(c.saldoInicial) }))
    .sort((a, b) => b.saldo - a.saldo);
  const arred = (n: number) => Math.round(n * 100) / 100;

  return NextResponse.json({
    data: {
      hoje: hoje.toISOString().slice(0, 10),
      saldoTotal: arred(contasOut.reduce((s, c) => s + c.saldo, 0)),
      contas: contasOut,
      receber, pagar,
      projecao: dias.map((d) => ({ ...d, entradas: arred(d.entradas), saidas: arred(d.saidas) })),
    },
  });
}
