export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo, empresasDoEscopo } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { requireAdmin } from "@/lib/auth";
import { camposAssinatura } from "@/lib/assinaturas";
import { registrarEvento } from "@/lib/contratos";
import { gerarCobrancasDeContratos } from "@/lib/asaas/contratos";

async function daAssinatura(id: string) {
  const empresas = await empresasDoEscopo();
  return prismaSemEscopo.contrato.findFirst({ where: { id, empresaId: { in: empresas }, lado: "RECEITA" }, select: { id: true, empresaId: true, numero: true } });
}

// PATCH: regras de cobrança da assinatura (valor muda por aditivo, no contrato).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const c = await daAssinatura(params.id);
  if (!c) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  const campos = camposAssinatura(await req.json().catch(() => ({})));
  if ("titulo" in campos && !campos.titulo) return NextResponse.json({ error: "A descrição não pode ficar vazia." }, { status: 400 });
  if ("diaVencimento" in campos && !campos.diaVencimento) return NextResponse.json({ error: "Dia de vencimento inválido." }, { status: 400 });
  await prismaSemEscopo.contrato.update({ where: { id: c.id }, data: { ...(campos as object), atualizadoPor: auth.session.nome } });
  if ("cobrancaAutomatica" in campos) {
    await registrarEvento(prismaSemEscopo, c.id, "OBSERVACAO", campos.cobrancaAutomatica ? "Cobrança automática retomada" : "Cobrança automática pausada", auth.session.sub).catch(() => {});
  }
  return NextResponse.json({ data: { ok: true } });
}

// POST {acao:"gerar"}: gera agora a parcela cuja data de emissão já chegou (admin).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const c = await daAssinatura(params.id);
  if (!c) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  const resumo = await gerarCobrancasDeContratos(new Date(), [c.empresaId], [c.id]);
  return NextResponse.json({ data: resumo });
}
