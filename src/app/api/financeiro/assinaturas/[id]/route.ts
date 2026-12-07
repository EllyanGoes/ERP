export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo, empresasDoEscopo } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { requireAdmin } from "@/lib/auth";
import { camposAssinatura } from "@/lib/assinaturas";
import { emailsExtras } from "@/lib/asaas/cobranca";
import { registrarEvento } from "@/lib/contratos";
import { gerarCobrancasDeContratos, emitirParcelaAvulsa } from "@/lib/asaas/contratos";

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
  const body = await req.json().catch(() => ({}));
  const campos = camposAssinatura(body);
  if ("titulo" in campos && !campos.titulo) return NextResponse.json({ error: "A descrição não pode ficar vazia." }, { status: 400 });
  if ("diaVencimento" in campos && !campos.diaVencimento) return NextResponse.json({ error: "Dia de vencimento inválido." }, { status: 400 });
  await prismaSemEscopo.contrato.update({ where: { id: c.id }, data: { ...(campos as object), atualizadoPor: auth.session.nome } });
  if (typeof body.emailsCobranca === "string") {
    const ct = await prismaSemEscopo.contrato.findUnique({ where: { id: c.id }, select: { clienteId: true } });
    if (ct?.clienteId) await prismaSemEscopo.cliente.update({ where: { id: ct.clienteId }, data: { emailsCobranca: emailsExtras(body.emailsCobranca) || null } });
  }
  if ("cobrancaAutomatica" in campos) {
    await registrarEvento(prismaSemEscopo, c.id, "OBSERVACAO", campos.cobrancaAutomatica ? "Cobrança automática retomada" : "Cobrança automática pausada", auth.session.sub).catch(() => {});
  }
  return NextResponse.json({ data: { ok: true } });
}

// POST {acao:"parcela", vencimento, competencia:"YYYY-MM", valor?}: parcela avulsa com datas escolhidas.
// POST (sem ação): gera agora a parcela cuja data de emissão já chegou (admin).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  const c = await daAssinatura(params.id);
  if (!c) return NextResponse.json({ error: "Assinatura não encontrada" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  if (b?.acao === "parcela") {
    const v = String(b.vencimento ?? "").slice(0, 10);
    const m = String(b.competencia ?? "").slice(0, 7);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !/^\d{4}-\d{2}$/.test(m)) return NextResponse.json({ error: "Informe vencimento e competência." }, { status: 400 });
    const venc = new Date(`${v}T12:00:00Z`);
    if (venc.getTime() < Date.now() - 36 * 3600_000) return NextResponse.json({ error: "O vencimento não pode ser no passado." }, { status: 400 });
    try {
      const g = await emitirParcelaAvulsa(c.id, venc, new Date(`${m}-01T12:00:00Z`), Number(b.valor) || undefined);
      return NextResponse.json({ data: [{ empresaId: c.empresaId, gerados: [{ contrato: c.numero, ...g }], avisos: [] }] });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  const resumo = await gerarCobrancasDeContratos(new Date(), [c.empresaId], [c.id]);
  return NextResponse.json({ data: resumo });
}
