export const dynamic = "force-dynamic";
// PDV › Expedição › Itens pendentes › Gerar entrega: os itens escolhidos (inteiros
// ou em parte) viram minuta PENDENTE, uma por pedido e por opção (retirada no
// depósito ou entrega), com a data de entrega e o local de estoque. A criação é a
// mesma das minutas do Faturamento (trava do pedido, sobre-entrega, numeração).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { empresaDaSessao } from "@/lib/pdv/servidor";
import { POST as criarMinuta } from "@/app/api/comercial/minutas/route";

const schema = z.object({
  dataEntrega: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data de entrega."),
  localEstoqueId: z.string().min(1).nullable(),
  itens: z.array(z.object({ id: z.string().min(1), quantidade: z.number().positive() })).min(1, "Escolha ao menos um item."),
});

export async function POST(req: NextRequest) {
  const auth = await requireModuloOuPermissao(null, "pdv.expedicao.editar");
  if (!auth.ok) return auth.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos." }, { status: 400 });
  const { dataEntrega, localEstoqueId, itens } = parsed.data;
  const empresaId = empresaDaSessao(auth.session);

  if (localEstoqueId && !(await db.localEstoque.findFirst({ where: { id: localEstoqueId, empresaId, ativo: true }, select: { id: true } }))) {
    return NextResponse.json({ error: "Local de estoque não encontrado nesta empresa." }, { status: 422 });
  }
  const linhas = await db.pedidoVendaItem.findMany({
    where: { id: { in: itens.map((i) => i.id) }, pedidoVenda: { empresaId, pdvChave: { not: null } } },
    select: { id: true, itemId: true, pdvSaida: true, pedidoVendaId: true, pedidoVenda: { select: { numero: true, pdvNumero: true } } },
  });
  if (linhas.length !== new Set(itens.map((i) => i.id)).size) {
    return NextResponse.json({ error: "Algum item não é de pedido do PDV desta loja. Atualize a tela." }, { status: 422 });
  }
  const qtd = new Map(itens.map((i) => [i.id, i.quantidade]));

  // Uma minuta por pedido e por opção de entrega.
  const grupos = new Map<string, typeof linhas>();
  for (const l of linhas) {
    const k = `${l.pedidoVendaId}|${l.pdvSaida === "ENTREGA" ? "ENTREGA" : "RETIRADA"}`;
    grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }

  const criadas: string[] = [];
  const erros: string[] = [];
  for (const [k, ls] of Array.from(grupos)) {
    const [pedidoVendaId, tipo] = k.split("|");
    const res = await criarMinuta(new NextRequest(new URL("/api/comercial/minutas", req.url), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pedidoVendaId, tipo, dataEntrega, localEstoqueId,
        observacoes: `PDV — expedição (${tipo === "ENTREGA" ? "entrega" : "retirada"})`,
        itens: ls.map((l) => ({ pedidoVendaItemId: l.id, itemId: l.itemId, quantidade: qtd.get(l.id) })),
      }),
    }));
    const j = await res.json().catch(() => null);
    const ped = ls[0].pedidoVenda.pdvNumero ?? ls[0].pedidoVenda.numero;
    if (res.ok) criadas.push(j?.data?.numero ?? "?");
    else erros.push(`${ped}: ${j?.error ?? "não foi possível gerar a entrega."}`);
  }
  if (criadas.length === 0) return NextResponse.json({ error: erros.join(" ") }, { status: 422 });
  return NextResponse.json({ data: { minutas: criadas, erros } }, { status: 201 });
}
