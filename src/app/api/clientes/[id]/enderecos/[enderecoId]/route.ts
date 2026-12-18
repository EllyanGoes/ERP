export const dynamic = "force-dynamic";
// Cadastro do cliente › editar ou remover um endereço de entrega extra.
// Remover só inativa (pedidos antigos guardam o endereço por extenso).
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { enderecoSchema } from "@/lib/cliente-enderecos";

export async function PUT(req: NextRequest, { params }: { params: { id: string; enderecoId: string } }) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;
  const parsed = enderecoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos." }, { status: 400 });
  const r = await db.clienteEndereco.updateMany({ where: { id: params.enderecoId, clienteId: params.id, ativo: true }, data: parsed.data });
  if (r.count === 0) return NextResponse.json({ error: "Endereço não encontrado." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string; enderecoId: string } }) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;
  const r = await db.clienteEndereco.updateMany({ where: { id: params.enderecoId, clienteId: params.id }, data: { ativo: false } });
  if (r.count === 0) return NextResponse.json({ error: "Endereço não encontrado." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
