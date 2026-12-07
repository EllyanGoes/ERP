// NFS-e da Asaas → arquivo fiscal (Fiscal → Notas emitidas).
//
// Toda nota AUTORIZADA (ou cancelada depois de autorizada) da Asaas vira uma
// NotaFiscal modelo NFSE, origem "ASAAS", com XML e PDF copiados p/ o nosso
// blob (guarda própria — o link da Asaas não é arquivo nosso). É importação de
// arquivo, como o XML importado: NÃO gera título nem lançamento (o título já
// nasceu no Contas a Receber pela cobrança). Idempotente por provedorRef.
import { prismaSemEscopo } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { asaas, type CredencialAsaas } from "./api";

export type NotaAsaasCompleta = {
  id: string; status: string; customer: string; payment?: string | null; number?: string | null;
  value: number; serviceDescription?: string | null; effectiveDate?: string | null; dateCreated?: string | null;
  pdfUrl?: string | null; xmlUrl?: string | null; statusDescription?: string | null; municipalServiceName?: string | null;
};

const ref = (id: string) => `asaas:${id}`;
const so = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

async function baixar(url: string): Promise<Buffer | null> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return null;
    return Buffer.from(await r.arrayBuffer());
  } catch { return null; }
}

/** Dados que só o XML tem (série, chave de acesso, data/hora de emissão). */
function lerXml(xml: string) {
  const tag = (t: string) => xml.match(new RegExp(`<(?:\\w+:)?${t}>([^<]+)</(?:\\w+:)?${t}>`))?.[1]?.trim() ?? null;
  const chave = xml.match(/Id="NFS(\d{50})"/)?.[1] ?? null; // NFS-e nacional
  const serie = Number(tag("serie"));
  return { chave, serie: Number.isFinite(serie) && serie > 0 ? serie : 0, dhEmi: tag("dhEmi") ?? tag("dhProc") ?? tag("DataEmissao") };
}

/**
 * Arquiva (ou atualiza o status de) uma NFS-e da Asaas. Devolve o que fez.
 * Só entra nota com número (autorizada em algum momento); erro/agendada ficam de fora.
 */
export async function arquivarNotaAsaas(empresaId: string, cred: CredencialAsaas, n: NotaAsaasCompleta): Promise<"criada" | "atualizada" | "ignorada"> {
  const numero = Number(n.number);
  if (!n.number || !Number.isFinite(numero) || !["AUTHORIZED", "CANCELED", "PROCESSING_CANCELLATION", "CANCELLATION_DENIED"].includes(n.status)) return "ignorada";
  const status = n.status === "CANCELED" ? "CANCELADA" : "AUTORIZADA";

  const existente = await prismaSemEscopo.notaFiscal.findFirst({ where: { empresaId, provedorRef: ref(n.id) }, select: { id: true, status: true, xmlUrl: true, danfeUrl: true } });
  if (existente) {
    const falta = { xml: !existente.xmlUrl && n.xmlUrl, pdf: !existente.danfeUrl && n.pdfUrl };
    if (existente.status === status && !falta.xml && !falta.pdf) return "ignorada";
    const data: { status: typeof status; xmlUrl?: string; danfeUrl?: string } = { status };
    if (falta.xml) { const b = await baixar(n.xmlUrl!); if (b) data.xmlUrl = (await uploadBlob(`fiscal/nfse/${empresaId}/${n.id}.xml`, b, "application/xml")).url; }
    if (falta.pdf) { const b = await baixar(n.pdfUrl!); if (b) data.danfeUrl = (await uploadBlob(`fiscal/nfse/${empresaId}/${n.id}.pdf`, b, "application/pdf")).url; }
    await prismaSemEscopo.notaFiscal.update({ where: { id: existente.id }, data });
    return "atualizada";
  }

  // Destinatário: cliente do ERP ligado ao customer da Asaas; senão o cadastro da Asaas.
  const vinculo = await prismaSemEscopo.clienteAsaas.findFirst({
    where: { empresaId, asaasCustomerId: n.customer },
    include: { cliente: { select: { id: true, razaoSocial: true, cpfCnpj: true, email: true } } },
  });
  let dest = vinculo ? { nome: vinculo.cliente.razaoSocial, cpfCnpj: so(vinculo.cliente.cpfCnpj), email: vinculo.cliente.email ?? null } : null;
  if (!dest) {
    try {
      const c = await asaas<{ name: string; cpfCnpj?: string; email?: string }>(cred, `/customers/${n.customer}`);
      dest = { nome: c.name, cpfCnpj: so(c.cpfCnpj), email: c.email ?? null };
    } catch { dest = { nome: "—", cpfCnpj: "", email: null }; }
  }

  const xmlBuf = n.xmlUrl ? await baixar(n.xmlUrl) : null;
  const pdfBuf = n.pdfUrl ? await baixar(n.pdfUrl) : null;
  const doXml = xmlBuf ? lerXml(xmlBuf.toString("utf8")) : { chave: null, serie: 0, dhEmi: null };
  const xmlUrl = xmlBuf ? (await uploadBlob(`fiscal/nfse/${empresaId}/${n.id}.xml`, xmlBuf, "application/xml")).url : null;
  const danfeUrl = pdfBuf ? (await uploadBlob(`fiscal/nfse/${empresaId}/${n.id}.pdf`, pdfBuf, "application/pdf")).url : null;
  const emissao = doXml.dhEmi ? new Date(doXml.dhEmi) : n.effectiveDate ? new Date(`${n.effectiveDate}T12:00:00-03:00`) : new Date();

  // Chave/número já arquivados por outro caminho (ex.: XML importado) — não duplica.
  const dup = await prismaSemEscopo.notaFiscal.findFirst({
    where: { empresaId, modelo: "NFSE", OR: [...(doXml.chave ? [{ chave: doXml.chave }] : []), { serie: doXml.serie, numero, ambiente: "PRODUCAO" }] },
    select: { id: true },
  });
  if (dup) {
    await prismaSemEscopo.notaFiscal.update({ where: { id: dup.id }, data: { provedorRef: ref(n.id), status, ...(xmlUrl ? { xmlUrl } : {}), ...(danfeUrl ? { danfeUrl } : {}) } });
    return "atualizada";
  }

  await prismaSemEscopo.notaFiscal.create({
    data: {
      empresaId, modelo: "NFSE", serie: doXml.serie, numero, ambiente: "PRODUCAO", tipoOperacao: 1,
      naturezaOperacao: n.municipalServiceName?.slice(0, 120) || "Prestação de serviço",
      status, chave: doXml.chave, dataEmissao: emissao, dataAutorizacao: emissao,
      clienteId: vinculo?.cliente.id ?? null, destSnapshot: dest,
      vProdutos: n.value, vTotal: n.value,
      observacoes: n.serviceDescription ?? null, provedorRef: ref(n.id), xmlUrl, danfeUrl,
      origem: "ASAAS",
    },
  });
  return "criada";
}
