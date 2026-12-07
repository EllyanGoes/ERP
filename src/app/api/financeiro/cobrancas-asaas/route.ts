export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo, empresasDoEscopo } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { PROVEDOR_ASAAS } from "@/lib/asaas/config";

// Cobranças Asaas das empresas do escopo (empresa ativa, ou o grupo), pelo
// VENCIMENTO do título no período. CobrancaAsaas não é modelo escopado — o
// filtro por empresa é feito aqui.
export async function GET(req: NextRequest) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const empresas = await empresasDoEscopo();
  const de = req.nextUrl.searchParams.get("de");
  const ate = req.nextUrl.searchParams.get("ate");
  const venc: { gte?: Date; lte?: Date } = {};
  if (de) venc.gte = new Date(`${de}T00:00:00-03:00`);
  if (ate) venc.lte = new Date(`${ate}T23:59:59.999-03:00`);

  const [cobrancas, integs] = await Promise.all([
    prismaSemEscopo.cobrancaAsaas.findMany({
      where: { empresaId: { in: empresas }, ...(de || ate ? { contaReceber: { dataVencimento: venc } } : {}) },
      include: {
        contaReceber: {
          select: {
            id: true, numero: true, descricao: true, status: true, valorOriginal: true, valorPago: true, dataVencimento: true, dataPagamento: true,
            cliente: { select: { razaoSocial: true, nomeFantasia: true, email: true } },
            contrato: { select: { id: true, numero: true, titulo: true } },
          },
        },
      },
      orderBy: { contaReceber: { dataVencimento: "asc" } },
    }),
    prismaSemEscopo.integracaoPagamento.findMany({
      where: { provedor: PROVEDOR_ASAAS, empresaId: { in: empresas } },
      select: { empresaId: true, ativo: true, accessToken: true, webhookId: true },
    }),
  ]);

  const data = cobrancas.map((c) => ({
    id: c.id,
    empresaId: c.empresaId,
    contaReceberId: c.contaReceberId,
    titulo: c.contaReceber.numero,
    tituloStatus: c.contaReceber.status,
    descricao: c.contaReceber.descricao,
    cliente: c.contaReceber.cliente?.nomeFantasia || c.contaReceber.cliente?.razaoSocial || null,
    clienteEmail: c.contaReceber.cliente?.email ?? null,
    contrato: c.contaReceber.contrato ? { id: c.contaReceber.contrato.id, numero: c.contaReceber.contrato.numero, titulo: c.contaReceber.contrato.titulo } : null,
    vencimento: c.contaReceber.dataVencimento,
    valor: Number(c.valor),
    valorLiquido: c.valorLiquido == null ? null : Number(c.valorLiquido),
    status: c.status,
    billingType: c.billingType,
    pagoEm: c.pagoEm,
    linkFatura: c.linkFatura,
    linkBoleto: c.linkBoleto,
    erro: c.erro,
    nfseStatus: c.nfseStatus,
    nfseNumero: c.nfseNumero,
    nfsePdfUrl: c.nfsePdfUrl,
    nfseErro: c.nfseErro,
    criadaEm: c.createdAt,
  }));
  const integracao = integs.map((i) => ({ empresaId: i.empresaId, ativo: i.ativo, temChave: !!i.accessToken, webhook: !!i.webhookId }));
  return NextResponse.json({ data, integracao });
}
