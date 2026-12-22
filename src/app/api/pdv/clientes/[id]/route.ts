export const dynamic = "force-dynamic";
// PDV › excluir cliente. O cadastro é único no grupo e as vendas antigas apontam
// para ele, então "excluir" tira o cliente das listas (fica INATIVO) e guarda o
// histórico. Não deixa excluir com pedido em aberto nesta loja.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { empresaDaSessao } from "@/lib/pdv/servidor";

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.clientes.excluir");
  if (!auth.ok) return auth.response;
  if (params.id === CONSUMIDOR_FINAL_ID) return NextResponse.json({ error: "O consumidor final não pode ser excluído." }, { status: 400 });
  const empresaId = empresaDaSessao(auth.session);
  const c = await db.cliente.findUnique({ where: { id: params.id }, select: { id: true, status: true, razaoSocial: true, nomeFantasia: true } });
  if (!c || c.status === "INATIVO") return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  const abertos = await db.pedidoVenda.findMany({
    where: { empresaId, status: { in: ["ORCAMENTO", "CONFIRMADO", "EM_AGENDAMENTO"] }, statusEntrega: { not: "ENTREGUE" }, OR: [{ clienteId: c.id }, { clienteFinalId: c.id }] },
    select: { numero: true }, take: 5,
  });
  if (abertos.length) return NextResponse.json({ error: `Não dá para excluir: tem pedido em aberto (${abertos.map((p) => p.numero).join(", ")}). Termine ou cancele antes.` }, { status: 409 });
  await db.cliente.update({ where: { id: c.id }, data: { status: "INATIVO" } });
  return NextResponse.json({ data: { ok: true, nome: c.nomeFantasia || c.razaoSocial } });
}
