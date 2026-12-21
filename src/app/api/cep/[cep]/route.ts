export const dynamic = "force-dynamic";
// CEP → endereço (rua, bairro, cidade, UF). ViaCEP e, se falhar, BrasilAPI.
// Pelo servidor: o navegador/PDV não fala com sites de fora (CSP e cache do PDV).
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

type Endereco = { cep: string; logradouro: string; bairro: string; cidade: string; estado: string };

async function viaCep(cep: string): Promise<Endereco | null> {
  const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(4000), cache: "force-cache" });
  if (!r.ok) return null;
  const j = await r.json();
  if (j?.erro) return null;
  return { cep, logradouro: j.logradouro ?? "", bairro: j.bairro ?? "", cidade: j.localidade ?? "", estado: j.uf ?? "" };
}
async function brasilApi(cep: string): Promise<Endereco | null> {
  const r = await fetch(`https://brasilapi.com.br/api/cep/v1/${cep}`, { signal: AbortSignal.timeout(4000), cache: "force-cache" });
  if (!r.ok) return null;
  const j = await r.json();
  return { cep, logradouro: j.street ?? "", bairro: j.neighborhood ?? "", cidade: j.city ?? "", estado: j.state ?? "" };
}

export async function GET(_req: NextRequest, { params }: { params: { cep: string } }) {
  if (!(await getSession())) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const cep = params.cep.replace(/\D/g, "");
  if (cep.length !== 8) return NextResponse.json({ error: "CEP precisa de 8 números." }, { status: 400 });
  for (const f of [viaCep, brasilApi]) {
    const e = await f(cep).catch(() => null);
    if (e && (e.cidade || e.logradouro)) return NextResponse.json({ data: e });
  }
  return NextResponse.json({ error: "CEP não encontrado." }, { status: 404 });
}
