export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo } from "@/lib/prisma";
import { STATUS_PREENCHIVEL, ordemPorLinkToken } from "@/lib/manutencao/os-publica";

// GET ?q= — busca de produtos cadastrados para o mecânico informar o item usado
// pelo link (sem login). Só com OS aberta, mínimo 2 letras, no máx. 25 resultados;
// só código, descrição, unidade e saldo físico na empresa da OS (nada de custo).
export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  const base = await ordemPorLinkToken(params.token);
  if (!base) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404 });
  const os = await prismaSemEscopo.manutOrdem.findUnique({ where: { id: base.id }, select: { status: true } });
  if (!os || !STATUS_PREENCHIVEL.includes(os.status)) return NextResponse.json({ data: [] });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ data: [] });
  const termos = q.split(/\s+/).filter(Boolean).slice(0, 4);
  const itens = await prismaSemEscopo.item.findMany({
    where: { ativo: true, AND: termos.map((t) => ({ OR: [{ codigo: { contains: t, mode: "insensitive" as const } }, { descricao: { contains: t, mode: "insensitive" as const } }] })) },
    orderBy: { descricao: "asc" },
    take: 25,
    select: { id: true, codigo: true, descricao: true, unidade: { select: { sigla: true } } },
  });
  const saldos = itens.length ? await prismaSemEscopo.estoqueItem.groupBy({
    by: ["itemId"], where: { itemId: { in: itens.map((i) => i.id) }, empresaId: base.empresaId }, _sum: { quantidadeAtual: true },
  }).catch(() => []) : [];
  return NextResponse.json({
    data: itens.map((i) => ({
      id: i.id, codigo: i.codigo, descricao: i.descricao, unidade: i.unidade?.sigla ?? null,
      saldo: Number(saldos.find((s) => s.itemId === i.id)?._sum.quantidadeAtual ?? 0),
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
