export const dynamic = "force-dynamic";
// PDV › endereços de entrega do cliente (escolha no frete CIF) e "guardar no
// cadastro" de um endereço novo. Precisa de internet.
import { NextRequest, NextResponse } from "next/server";
import { requireModuloOuPermissao } from "@/lib/permissions";
import { criarEnderecoCliente, enderecoSchema, listarEnderecosCliente } from "@/lib/cliente-enderecos";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.vendas.inserir");
  if (!auth.ok) return auth.response;
  if (params.id === CONSUMIDOR_FINAL_ID) return NextResponse.json({ data: [] });
  const lista = await listarEnderecosCliente(params.id);
  if (!lista) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  return NextResponse.json({ data: lista });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModuloOuPermissao(null, "pdv.vendas.inserir");
  if (!auth.ok) return auth.response;
  if (params.id === CONSUMIDOR_FINAL_ID) return NextResponse.json({ error: "O consumidor final não guarda endereço." }, { status: 400 });
  const parsed = enderecoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Dados inválidos." }, { status: 400 });
  const e = await criarEnderecoCliente(params.id, parsed.data, auth.session.nome);
  if (!e) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  return NextResponse.json({ data: e }, { status: 201 });
}
