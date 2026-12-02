// Razão de uma conta contábil (saldo inicial + movimentos com saldo acumulado e
// contrapartidas). Sintética agrega as descendentes. Usado pela Contabilidade e
// pela aba "Conta razão" do fornecedor/cliente.
import { prisma } from "@/lib/prisma";
import { decimalToNumber } from "@/lib/utils";

export async function razaoDaConta(contaId: string, from: Date, to: Date) {
  const conta = await prisma.contaContabil.findUnique({
    where: { id: contaId },
    select: { id: true, codigo: true, nome: true, natureza: true, tipo: true },
  });
  if (!conta) return null;

  // Conta + descendentes (sintética agrega as analíticas sob ela).
  const descendentes = await prisma.contaContabil.findMany({
    where: { OR: [{ id: conta.id }, { codigo: { startsWith: conta.codigo + "." } }] },
    select: { id: true },
  });
  const ids = descendentes.map((c) => c.id);
  const dev = conta.natureza === "DEVEDORA";

  const [antes, movs] = await Promise.all([
    prisma.partidaContabil.groupBy({
      by: ["tipo"],
      where: { contaId: { in: ids }, lancamento: { data: { lt: from } } },
      _sum: { valor: true },
    }),
    prisma.partidaContabil.findMany({
      where: { contaId: { in: ids }, lancamento: { data: { gte: from, lte: to } } },
      select: {
        tipo: true, valor: true, lancamentoId: true,
        conta: { select: { codigo: true, nome: true } },
        lancamento: { select: { numero: true, data: true, historico: true, origemTipo: true, origemId: true, criadoPor: true } },
      },
      orderBy: [{ lancamento: { data: "asc" } }, { id: "asc" }],
    }),
  ]);

  // Contrapartidas: as partidas do lado oposto, dos mesmos lançamentos, em outras
  // contas — para o gestor ver qual conta fez o pagamento/recebimento etc.
  const lancIds = Array.from(new Set(movs.map((m) => m.lancamentoId)));
  const idSet = new Set(ids);
  const irmas = lancIds.length
    ? await prisma.partidaContabil.findMany({
        where: { lancamentoId: { in: lancIds } },
        select: { lancamentoId: true, tipo: true, contaId: true, conta: { select: { id: true, codigo: true, nome: true } } },
      })
    : [];
  const porLanc = new Map<string, typeof irmas>();
  for (const p of irmas) {
    const arr = porLanc.get(p.lancamentoId) ?? [];
    arr.push(p);
    porLanc.set(p.lancamentoId, arr);
  }

  let debAntes = 0, credAntes = 0;
  for (const a of antes) {
    if (a.tipo === "DEBITO") debAntes = decimalToNumber(a._sum.valor); else credAntes = decimalToNumber(a._sum.valor);
  }
  const saldoInicial = dev ? debAntes - credAntes : credAntes - debAntes;

  let saldo = saldoInicial;
  const movimentos = movs.map((m) => {
    const v = decimalToNumber(m.valor);
    const deb = m.tipo === "DEBITO" ? v : 0;
    const cred = m.tipo === "CREDITO" ? v : 0;
    saldo += dev ? deb - cred : cred - deb;
    // Contrapartidas: partidas do lado oposto, em contas diferentes da analisada.
    const irmasLanc = porLanc.get(m.lancamentoId) ?? [];
    const contrapartidas = Array.from(new Map(
      irmasLanc
        .filter((p) => p.tipo !== m.tipo && !idSet.has(p.contaId))
        .map((p) => [p.conta.codigo, { id: p.conta.id, codigo: p.conta.codigo, nome: p.conta.nome }]),
    ).values());
    return {
      lancamentoId: m.lancamentoId,
      numero: m.lancamento.numero,
      data: m.lancamento.data,
      historico: m.lancamento.historico,
      origemTipo: m.lancamento.origemTipo,
      origemId: m.lancamento.origemId,
      criadoPor: m.lancamento.criadoPor,
      contaCodigo: m.conta.codigo,
      contaNome: m.conta.nome,
      contrapartidas,
      debito: deb,
      credito: cred,
      saldo,
    };
  });

  return {
    conta,
    saldoInicial,
    movimentos,
    saldoFinal: saldo,
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}
