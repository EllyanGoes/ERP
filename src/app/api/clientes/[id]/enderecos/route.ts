export const dynamic = "force-dynamic";
// Cadastro do cliente › endereços de entrega (principal + extras).
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { criarEnderecoCliente, enderecoSchema, listarEnderecosCliente } from "@/lib/cliente-enderecos";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;
  const lista = await listarEnderecosCliente(params.id);
  if (!lista) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  return NextResponse.json({ data: lista });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("empresa");
  if (!auth.ok) return auth.response;
  const parsed = enderecoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos." }, { status: 400 });
  const e = await criarEnderecoCliente(params.id, parsed.data, auth.session.nome);
  if (!e) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  return NextResponse.json({ data: e }, { status: 201 });
}
