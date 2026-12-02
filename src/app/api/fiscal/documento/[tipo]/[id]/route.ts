export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { requireModulo } from "@/lib/permissions";
import { prismaSemEscopo as db, EMPRESA_PADRAO_ID } from "@/lib/prisma";
import { streamBlob } from "@/lib/blob";
import { parseNfeXml, xmlFiscalBruto } from "@/lib/nfe-xml";
import { parseCteXml } from "@/lib/cte-xml";
import { dadosDaChave } from "@/lib/fiscal/entrada";

async function lerXml(url: string | null) {
  if (!url) return null;
  const s = await streamBlob(url);
  return s ? new Response(s.stream).text() : null;
}

// GET /api/fiscal/documento/{recebida|emitida|cte}/{id} — tudo o que o
// visualizador precisa: dados lidos do XML (DANFE/DACTE e nota completa),
// situação, etiquetas e histórico de eventos.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tipo: string; id: string }> }) {
  const auth = await requireModulo("fiscal");
  if (!auth.ok) return auth.response;
  const { tipo, id } = await params;
  const empresaId = auth.session.activeEmpresaId ?? EMPRESA_PADRAO_ID;

  if (tipo === "emitida") {
    const n = await db.notaFiscal.findFirst({ where: { id, empresaId }, include: { eventos: { orderBy: { dataEvento: "asc" } } } });
    if (!n) return NextResponse.json({ error: "Nota não encontrada." }, { status: 404 });
    const xml = await lerXml(n.xmlUrl);
    let nfe = null, aviso: string | null = null;
    try { nfe = xml ? parseNfeXml(xml) : null; } catch (e) { aviso = e instanceof Error ? e.message : "XML ilegível."; }
    if (!xml) aviso = "XML ainda não disponível para esta nota.";
    const eventos = [
      { data: n.dataEmissao, titulo: "Emissão", detalhe: `NF-e ${n.numero > 0 ? n.numero : "(rascunho)"} série ${n.serie}` },
      ...(n.dataAutorizacao ? [{ data: n.dataAutorizacao, titulo: "Autorizada pela SEFAZ", detalhe: n.protocolo ? `Protocolo ${n.protocolo}` : "" }] : []),
      ...n.eventos.map((e) => ({ data: e.dataEvento, titulo: e.tipo === "CANCELAMENTO" ? "Cancelamento" : `Carta de correção ${e.sequencia}`, detalhe: `${e.status === "REGISTRADO" ? "Registrado" : e.status} — ${e.justificativa ?? e.correcao ?? ""}` })),
    ];
    return NextResponse.json({ data: { tipo, id: n.id, chave: n.chave, status: n.status, etiquetas: n.etiquetas, origem: n.origem, nfe, cte: null, bruto: xml ? xmlFiscalBruto(xml) : null, eventos, aviso, temXml: !!n.xmlUrl, xmlHref: `/api/fiscal/notas/${n.id}/arquivo?tipo=xml` } });
  }

  const d = await db.documentoFiscalRecebido.findFirst({ where: { id, empresaId } });
  if (!d) return NextResponse.json({ error: "Documento não encontrado." }, { status: 404 });
  const xml = await lerXml(d.xmlUrl);
  let nfe = null, cte = null, aviso: string | null = null;
  try {
    if (xml && d.tipoDocumento === "CTE") cte = parseCteXml(xml);
    else if (xml) nfe = parseNfeXml(xml);
  } catch (e) { aviso = e instanceof Error ? e.message : "XML ilegível."; }
  // Sem XML: o visualizador mostra o cartão do resumo (dados abaixo) no lugar da DANFE.
  if (!xml && d.tipoDocumento === "CTE") aviso = "XML do CT-e ainda não disponível.";
  const MANIF: Record<string, string> = { CIENCIA: "Ciência da operação", CONFIRMADA: "Confirmação da operação", DESCONHECIMENTO: "Desconhecimento da operação", NAO_REALIZADA: "Operação não realizada" };
  const eventos = [
    ...(d.dataEmissao ? [{ data: d.dataEmissao, titulo: "Emissão pelo emitente", detalhe: d.emitenteNome }] : []),
    { data: d.createdAt, titulo: d.origem === "IMPORT_XML" ? "Importada do XML" : "Recebida da SEFAZ", detalhe: [d.encontradoFocusEm && "Focus NFe", d.encontradoNuvemEm && "Nuvem Fiscal"].filter(Boolean).join(" · ") },
    ...(d.manifestacao !== "PENDENTE" ? [{ data: d.manifestadoEm ?? d.updatedAt, titulo: "Manifestação", detalhe: MANIF[d.manifestacao] ?? d.manifestacao }] : []),
    ...(d.situacaoSefaz === "CANCELADA" ? [{ data: d.updatedAt, titulo: "Cancelada pelo emitente", detalhe: "" }] : []),
  ];
  // Resumo da SEFAZ (tudo o que se sabe da nota sem o XML completo).
  let resumo = null;
  if (!xml && d.tipoDocumento !== "CTE") {
    const dc = dadosDaChave(d.chave);
    const [forn, pc, des] = await Promise.all([
      d.fornecedorId ? db.fornecedor.findUnique({ where: { id: d.fornecedorId }, select: { id: true, razaoSocial: true, nomeFantasia: true } }) : null,
      d.pedidoCompraId ? db.pedidoCompra.findUnique({ where: { id: d.pedidoCompraId }, select: { id: true, numero: true, numeroCompra: true } }) : null,
      db.conferenciaCompra.findMany({ where: { empresaId, chaveNFe: d.chave }, select: { id: true, numero: true } }),
    ]);
    resumo = {
      emitenteNome: d.emitenteNome, emitenteCnpj: d.emitenteCnpj, emitenteUf: d.emitenteUf,
      fornecedor: forn ? { id: forn.id, nome: forn.nomeFantasia || forn.razaoSocial } : null,
      numero: dc?.numero ?? null, serie: dc?.serie ?? null, dataEmissao: d.dataEmissao, valorTotal: d.valorTotal != null ? Number(d.valorTotal) : null,
      situacaoSefaz: d.situacaoSefaz, manifestacao: d.manifestacao, manifestadoEm: d.manifestadoEm,
      chegouEm: d.encontradoFocusEm ?? d.encontradoNuvemEm ?? d.createdAt, nsu: d.nsu, origem: d.origem,
      xmlTentativaEm: d.xmlTentativaEm, statusVinculo: d.statusVinculo,
      pedido: pc ? { id: pc.id, numero: pc.numero, numeroCompra: pc.numeroCompra } : null,
      entradas: des,
    };
  }
  return NextResponse.json({ data: { tipo, id: d.id, chave: d.chave, status: d.situacaoSefaz, manifestacao: d.manifestacao, resumo, etiquetas: d.etiquetas, origem: d.origem, nfe, cte, bruto: xml ? xmlFiscalBruto(xml) : null, dadosCte: d.dadosCte, eventos, aviso, temXml: !!d.xmlUrl, xmlHref: `/api/fiscal/entrada/${d.id}/xml` } });
}
