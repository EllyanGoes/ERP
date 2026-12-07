export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo, empresasDoEscopo, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { CONTRATO_SELECT, proximoNumeroContrato, registrarEvento, sincronizarEventosProjetados } from "@/lib/contratos";
import { camposAssinatura, listarAssinaturas } from "@/lib/assinaturas";
import { emailsExtras } from "@/lib/asaas/cobranca";
import { whereClientesDoEscopo } from "@/lib/clientes-escopo";

export async function GET(req: NextRequest) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  if (req.nextUrl.searchParams.get("clientes") === "1") {
    const clientes = await prismaSemEscopo.cliente.findMany({
      where: { AND: [{ status: "ATIVO" }, await whereClientesDoEscopo()] }, orderBy: { razaoSocial: "asc" },
      select: { id: true, razaoSocial: true, nomeFantasia: true, cpfCnpj: true, email: true },
    });
    return NextResponse.json({ data: clientes });
  }
  const data = await listarAssinaturas(await empresasDoEscopo());
  return NextResponse.json({ data });
}

// Nova assinatura = contrato de RECEITA vigente, valor fixo periódico, com a
// cobrança automática ligada (entra na rotina diária da Asaas).
export async function POST(req: NextRequest) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const b = await req.json().catch(() => ({}));
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const campos = camposAssinatura(b);
  const valor = Number(String(b.valor ?? "").replace(",", "."));
  const periodicidade = ["MENSAL", "BIMESTRAL", "TRIMESTRAL", "SEMESTRAL", "ANUAL"].includes(b.periodicidade) ? b.periodicidade : "MENSAL";
  const inicio = b.inicio ? new Date(`${String(b.inicio).slice(0, 10)}T12:00:00Z`) : new Date();
  const fim = b.fim ? new Date(`${String(b.fim).slice(0, 10)}T12:00:00Z`) : null;
  if (!campos.titulo) return NextResponse.json({ error: "Informe a descrição da assinatura." }, { status: 400 });
  if (!b.clienteId) return NextResponse.json({ error: "Informe o cliente." }, { status: 400 });
  if (!(valor > 0)) return NextResponse.json({ error: "Informe o valor." }, { status: 400 });
  if (!campos.diaVencimento) return NextResponse.json({ error: "Informe o dia de vencimento (1 a 31)." }, { status: 400 });
  const cliente = await prismaSemEscopo.cliente.findUnique({ where: { id: String(b.clienteId) }, select: { id: true } });
  if (!cliente) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });

  const criado = await prismaSemEscopo.$transaction(async (tx) => {
    const numero = await proximoNumeroContrato(tx, empresaId);
    const data: Prisma.ContratoUncheckedCreateInput = {
        ...(campos as Partial<Prisma.ContratoUncheckedCreateInput>),
        titulo: String(campos.titulo),
        empresaId, numero, responsavelId: auth.session.sub, clienteId: cliente.id,
        tipo: "SOFTWARE_ASSINATURA", lado: "RECEITA", status: "VIGENTE",
        inicio, fim, modalidade: "FIXO_MENSAL", valor, periodicidade,
        cobrancaAutomatica: campos.cobrancaAutomatica === false ? false : true,
        cobrancaForma: (campos.cobrancaForma as string | undefined) ?? "BOLETO",
        criadoPor: auth.session.nome,
    };
    const c = await tx.contrato.create({ data, select: CONTRATO_SELECT });
    await registrarEvento(tx, c.id, "CRIADO", `Assinatura criada por ${auth.session.nome}`, auth.session.sub);
    await registrarEvento(tx, c.id, "ATIVADO", "Ativada na criação (assinatura)", auth.session.sub);
    await sincronizarEventosProjetados(tx, c);
    return c;
  });
  if (typeof b.emailsCobranca === "string") {
    await prismaSemEscopo.cliente.update({ where: { id: cliente.id }, data: { emailsCobranca: emailsExtras(b.emailsCobranca) || null } });
  }
  return NextResponse.json({ data: { id: criado.id, numero: criado.numero } }, { status: 201 });
}
