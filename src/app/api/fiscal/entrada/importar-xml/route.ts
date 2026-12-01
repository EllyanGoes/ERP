export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { parseNfeXml } from "@/lib/nfe-xml";
import { somenteDigitos } from "@/lib/fiscal/provider";
import { vincularAutomatico } from "@/lib/fiscal/entrada";

// POST { xml } — importa uma NF-e recebida pelo XML (notas antigas, fora do
// alcance da consulta na SEFAZ). Mesmo inbox, origem IMPORT_XML.
export async function POST(req: NextRequest) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;
  const b = await req.json().catch(() => ({}));
  const xml = typeof b.xml === "string" ? b.xml : "";
  let nfe;
  try { nfe = parseNfeXml(xml); } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "XML inválido." }, { status: 400 }); }
  if (!nfe.chave) return NextResponse.json({ error: "XML sem chave de acesso." }, { status: 400 });
  const forn = await db.fornecedor.findMany({ where: { cpfCnpj: { not: null } }, select: { id: true, cpfCnpj: true } });
  const fornecedorId = forn.find((f) => somenteDigitos(f.cpfCnpj) === nfe.emitente.cnpj)?.id ?? null;
  const salvo = await uploadBlob(`fiscal/entrada/${empresaId}/${nfe.chave}.xml`, Buffer.from(xml, "utf8"), "application/xml");
  const dados = {
    tipoDocumento: "NFE", origem: "IMPORT_XML", emitenteCnpj: nfe.emitente.cnpj, emitenteNome: nfe.emitente.fantasia || nfe.emitente.nome,
    emitenteUf: nfe.emitente.uf, dataEmissao: nfe.emissao ? new Date(`${nfe.emissao}T12:00:00`) : null, valorTotal: nfe.totais.vNF,
    xmlCompleto: true, xmlUrl: salvo.url, fornecedorId,
  };
  const existe = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId, chave: nfe.chave } }, select: { id: true } });
  const nota = existe
    ? await db.documentoFiscalRecebido.update({ where: { id: existe.id }, data: dados })
    : await db.documentoFiscalRecebido.create({ data: { empresaId, chave: nfe.chave, criadoPor: auth.session.nome, ...dados } });
  await vincularAutomatico(empresaId);
  return NextResponse.json({ data: { id: nota.id, chave: nota.chave, novo: !existe } }, { status: existe ? 200 : 201 });
}
