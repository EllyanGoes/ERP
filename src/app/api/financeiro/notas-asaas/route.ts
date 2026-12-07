export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextRequest, NextResponse } from "next/server";
import { prismaSemEscopo, empresasDoEscopo } from "@/lib/prisma";
import { requireModulo } from "@/lib/permissions";
import { asaas, type ListaAsaas } from "@/lib/asaas/api";
import { integracaoAsaas, PROVEDOR_ASAAS } from "@/lib/asaas/config";
import { arquivarNotaAsaas } from "@/lib/asaas/fiscal";

// Notas fiscais (NFS-e) da Asaas das empresas do escopo, lidas AO VIVO da
// Asaas (GET /invoices) — inclui as avulsas criadas direto lá. Cada nota é
// ligada ao título do ERP pela cobrança (payment) e, de quebra, o espelho em
// CobrancaAsaas é atualizado quando diverge (rede de segurança do webhook).

type NotaLista = {
  id: string; status: string; customer: string; payment?: string | null; number?: string | null;
  value: number; serviceDescription?: string | null; effectiveDate?: string | null; dateCreated?: string | null;
  pdfUrl?: string | null; xmlUrl?: string | null; statusDescription?: string | null; municipalServiceName?: string | null;
};

export async function GET(req: NextRequest) {
  const auth = await requireModulo("financeiro");
  if (!auth.ok) return auth.response;
  const empresas = await empresasDoEscopo();
  const de = req.nextUrl.searchParams.get("de");
  const ate = req.nextUrl.searchParams.get("ate");

  const integs = await prismaSemEscopo.integracaoPagamento.findMany({
    where: { provedor: PROVEDOR_ASAAS, empresaId: { in: empresas }, ativo: true },
    select: { empresaId: true },
  });

  const data: unknown[] = [];
  const erros: { empresaId: string; erro: string }[] = [];

  for (const { empresaId } of integs) {
    const integ = await integracaoAsaas(empresaId);
    if (!integ) continue;
    try {
      // Todas as páginas do período (emissão).
      const notas: NotaLista[] = [];
      for (let offset = 0; offset < 2000; offset += 100) {
        const pag = await asaas<ListaAsaas<NotaLista>>(integ.cred, "/invoices", {
          query: { limit: 100, offset, "effectiveDate[ge]": de ?? undefined, "effectiveDate[le]": ate ?? undefined },
        });
        notas.push(...pag.data);
        if (!pag.hasMore) break;
      }

      const [cobs, clientes] = await Promise.all([
        prismaSemEscopo.cobrancaAsaas.findMany({
          where: { empresaId, OR: [{ nfseId: { in: notas.map((n) => n.id) } }, { asaasPaymentId: { in: notas.map((n) => n.payment).filter((p): p is string => !!p) } }] },
          include: { contaReceber: { select: { id: true, numero: true, status: true, contrato: { select: { id: true, numero: true, titulo: true } } } } },
        }),
        prismaSemEscopo.clienteAsaas.findMany({
          where: { empresaId, asaasCustomerId: { in: Array.from(new Set(notas.map((n) => n.customer))) } },
          include: { cliente: { select: { id: true, razaoSocial: true, nomeFantasia: true } } },
        }),
      ]);
      const porCliente = new Map(clientes.map((c) => [c.asaasCustomerId, c.cliente]));

      // Cliente que só existe na Asaas (nota avulsa feita lá): busca o nome uma vez.
      const nomesAsaas = new Map<string, string>();
      for (const cust of Array.from(new Set(notas.map((n) => n.customer).filter((c) => !porCliente.has(c))))) {
        try { nomesAsaas.set(cust, (await asaas<{ name: string }>(integ.cred, `/customers/${cust}`)).name); } catch { /* sem nome */ }
      }

      // Arquivo fiscal (Fiscal → Notas emitidas): rede de segurança do webhook e carga das antigas.
      for (const n of notas) if (n.number) await arquivarNotaAsaas(empresaId, integ.cred, n).catch(() => {});
      const arquivadas = new Map<string, string>();
      const marcar = async () => {
        const nfs = await prismaSemEscopo.notaFiscal.findMany({ where: { empresaId, provedorRef: { in: notas.map((n) => `asaas:${n.id}`) } }, select: { id: true, provedorRef: true, danfeUrl: true } });
        for (const f of nfs) if (f.provedorRef && f.danfeUrl) arquivadas.set(f.provedorRef.slice(6), f.id);
      };
      await marcar();
      for (const n of notas) {
        // A cobrança pode ter tido notas anteriores (rejeitadas/canceladas): o espelho é a nota ATUAL dela.
        const cob = cobs.find((c) => c.nfseId === n.id) ?? cobs.find((c) => !!n.payment && c.asaasPaymentId === n.payment && !c.nfseId);
        const erro = n.status === "ERROR" ? n.statusDescription ?? "Erro na emissão" : null;
        if (cob && cob.nfseId === n.id && (cob.nfseStatus !== n.status || (cob.nfseNumero ?? null) !== (n.number ?? null) || (cob.nfsePdfUrl ?? null) !== (n.pdfUrl ?? null))) {
          await prismaSemEscopo.cobrancaAsaas.update({
            where: { id: cob.id },
            data: { nfseStatus: n.status, nfseNumero: n.number ?? null, nfsePdfUrl: n.pdfUrl ?? null, nfseXmlUrl: n.xmlUrl ?? null, nfseErro: erro },
          });
        }
        // Arquivo fiscal (Fiscal → Notas emitidas): rede de segurança do webhook e carga das antigas.
        const cli = porCliente.get(n.customer);
        data.push({
          id: n.id,
          empresaId,
          numero: n.number ?? null,
          status: n.status,
          erro,
          valor: Number(n.value),
          descricao: n.serviceDescription ?? "",
          servico: n.municipalServiceName ?? null,
          emissao: n.effectiveDate ?? null,
          criadaEm: n.dateCreated ?? null,
          pdfUrl: n.pdfUrl ?? null,
          // PDF guardado no ERP (abre em popup pela rota do Fiscal); sem ele, o link da Asaas.
          fiscalId: arquivadas.get(n.id) ?? null,
          xmlUrl: n.xmlUrl ?? null,
          cliente: cli ? cli.nomeFantasia || cli.razaoSocial : nomesAsaas.get(n.customer) ?? null,
          clienteId: cli?.id ?? null,
          // Só a nota atual da cobrança abre o painel (reemitir age sobre ela).
          titulo: cob?.contaReceber ? {
            contaReceberId: cob.contaReceber.id, numero: cob.contaReceber.numero, status: cob.contaReceber.status,
            atual: cob.nfseId === n.id, contrato: cob.contaReceber.contrato,
          } : null,
        });
      }
    } catch (e) {
      erros.push({ empresaId, erro: (e as Error).message });
    }
  }

  data.sort((a, b) => String((b as { emissao: string | null }).emissao ?? "").localeCompare(String((a as { emissao: string | null }).emissao ?? "")));
  return NextResponse.json({ data, erros, integracoes: integs.length });
}
