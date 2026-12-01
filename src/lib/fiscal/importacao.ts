// Arquivo fiscal: importa XMLs de NF-e/NFC-e de qualquer origem (emissor
// antigo, contador, portal da SEFAZ, fornecedores) e classifica sozinho pelo
// CNPJ da empresa ativa:
//   emitente = empresa        → nota EMITIDA  (NotaFiscal, origem IMPORTADA)
//   destinatário = empresa    → nota RECEBIDA (DocumentoFiscalRecebido)
//   evento 110111             → CANCELAMENTO de uma nota já importada
// O XML original vai para o blob (guarda própria). Idempotente pela chave.
// Só registro/gestão: não mexe em estoque, financeiro nem contábil.
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { conteudoBuscaNfe, lerCancelamentoXml, parseNfeXml } from "@/lib/nfe-xml";
import { ehXmlCte, papelNoCte, parseCteXml } from "@/lib/cte-xml";
import { somenteDigitos } from "@/lib/fiscal/provider";
import { vincularAutomatico } from "@/lib/fiscal/entrada";

export type ResultadoImportacao = {
  tipo: "EMITIDA" | "RECEBIDA" | "CTE" | "CANCELAMENTO" | "IGNORADA";
  chave: string | null; numero: string | null; novo: boolean; mensagem?: string;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

async function mapaPorDocumento<T extends { id: string; cpfCnpj: string | null }>(lista: T[]) {
  return new Map(lista.filter((x) => x.cpfCnpj).map((x) => [somenteDigitos(x.cpfCnpj), x.id]));
}

/** Contexto carregado uma vez por lote (CNPJ da empresa, clientes e fornecedores por documento). */
export async function contextoImportacao(empresaId: string) {
  const [empresa, clientes, fornecedores] = await Promise.all([
    db.empresa.findUnique({ where: { id: empresaId }, select: { cnpj: true } }),
    db.cliente.findMany({ select: { id: true, cpfCnpj: true } }),
    db.fornecedor.findMany({ where: { cpfCnpj: { not: null } }, select: { id: true, cpfCnpj: true } }),
  ]);
  return { empresaId, cnpj: somenteDigitos(empresa?.cnpj), clientes: await mapaPorDocumento(clientes), fornecedores: await mapaPorDocumento(fornecedores) };
}
export type CtxImportacao = Awaited<ReturnType<typeof contextoImportacao>>;

export async function importarXmlFiscal(ctx: CtxImportacao, xml: string, usuario: string): Promise<ResultadoImportacao> {
  const { empresaId } = ctx;

  // Cancelamento (evento): marca a nota já guardada.
  const canc = lerCancelamentoXml(xml);
  if (canc) {
    const emitida = await db.notaFiscal.findFirst({ where: { empresaId, chave: canc.chave } });
    if (emitida) {
      await db.notaFiscal.update({ where: { id: emitida.id }, data: { status: "CANCELADA", atualizadoPor: usuario } });
      const ja = await db.notaFiscalEvento.findFirst({ where: { notaFiscalId: emitida.id, tipo: "CANCELAMENTO" } });
      if (!ja) await db.notaFiscalEvento.create({ data: { notaFiscalId: emitida.id, tipo: "CANCELAMENTO", status: "REGISTRADO", protocolo: canc.protocolo, justificativa: "Importado do XML do evento", dataEvento: canc.data ? new Date(canc.data) : new Date(), criadoPor: usuario } });
      return { tipo: "CANCELAMENTO", chave: canc.chave, numero: String(emitida.numero), novo: !ja };
    }
    const recebida = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId, chave: canc.chave } } });
    if (recebida) {
      await db.documentoFiscalRecebido.update({ where: { id: recebida.id }, data: { situacaoSefaz: "CANCELADA" } });
      return { tipo: "CANCELAMENTO", chave: canc.chave, numero: null, novo: true };
    }
    return { tipo: "IGNORADA", chave: canc.chave, numero: null, novo: false, mensagem: "Cancelamento de uma nota que ainda não está no sistema — importe a nota antes." };
  }

  if (ehXmlCte(xml)) return importarCte(ctx, xml, usuario);

  const nfe = parseNfeXml(xml);
  if (!nfe.chave) return { tipo: "IGNORADA", chave: null, numero: nfe.numero, novo: false, mensagem: "XML sem chave de acesso." };
  if (nfe.tpAmb === 2) return { tipo: "IGNORADA", chave: nfe.chave, numero: nfe.numero, novo: false, mensagem: "Nota de homologação (sem valor fiscal)." };

  // ── Emitida pela empresa ────────────────────────────────────────────────
  if (nfe.emitente.cnpj === ctx.cnpj) {
    const existe = await db.notaFiscal.findFirst({ where: { empresaId, chave: nfe.chave }, select: { id: true, xmlUrl: true, status: true } });
    const salvo = existe?.xmlUrl ? null : await uploadBlob(`fiscal/saida/${empresaId}/${nfe.chave}.xml`, Buffer.from(xml, "utf8"), "application/xml");
    const d = nfe.destinatario;
    const dest = {
      nome: d.nome, cpfCnpj: d.cpfCnpj, ie: d.ie ? somenteDigitos(d.ie) : null, indIE: d.indIEDest, email: d.email,
      endereco: d.endereco ? { ...d.endereco, cep: somenteDigitos(d.endereco.cep) } : null,
    };
    const autorizada = !nfe.protocolo || nfe.protocolo.cStat === "100" || nfe.protocolo.cStat === "150";
    const t = nfe.totais;
    const dados = {
      modelo: (nfe.modelo === "65" ? "NFCE" : "NFE") as "NFE" | "NFCE",
      serie: Number(nfe.serie) || 0, numero: Number(nfe.numero) || 0, ambiente: "PRODUCAO",
      tipoOperacao: nfe.tpNF, finalidade: nfe.finNFe, naturezaOperacao: nfe.natOp || "—",
      chave: nfe.chave, protocolo: nfe.protocolo?.numero ?? null,
      dataEmissao: nfe.emissao ? new Date(`${nfe.emissao}T12:00:00`) : new Date(),
      dataAutorizacao: nfe.protocolo?.dataRecebimento ? new Date(nfe.protocolo.dataRecebimento) : null,
      clienteId: d.cpfCnpj ? ctx.clientes.get(d.cpfCnpj) ?? null : null,
      fornecedorId: d.cpfCnpj && !ctx.clientes.get(d.cpfCnpj) ? ctx.fornecedores.get(d.cpfCnpj) ?? null : null,
      destSnapshot: dest as unknown as Prisma.InputJsonValue,
      vProdutos: t.vProd, vDesconto: t.vDesc, vFrete: t.vFrete, vSeguro: t.vSeg, vOutro: t.vOutro,
      vIcms: t.vICMS, vIpi: t.vIPI, vTotal: t.vNF, observacoes: nfe.infCpl, origem: "IMPORTADA",
      ...(salvo ? { xmlUrl: salvo.url } : {}),
    };
    if (existe) {
      // Não rebaixa uma nota cancelada nem uma emitida pelo próprio ERP.
      await db.notaFiscal.update({ where: { id: existe.id }, data: { ...dados, status: existe.status === "CANCELADA" ? "CANCELADA" : autorizada ? "AUTORIZADA" : "REJEITADA", atualizadoPor: usuario } });
      return { tipo: "EMITIDA", chave: nfe.chave, numero: nfe.numero, novo: false };
    }
    await db.notaFiscal.create({
      data: {
        empresaId, ...dados, status: autorizada ? "AUTORIZADA" : "REJEITADA", criadoPor: usuario,
        itens: {
          create: nfe.itens.map((i) => ({
            ordem: i.nItem, codigo: i.cProd || "-", descricao: i.xProd, ncm: somenteDigitos(i.ncm), gtin: i.cEAN ?? "SEM GTIN",
            cfop: i.cfop ?? "", unidade: i.uCom || "UN", quantidade: i.qCom, vUnitario: i.vUnCom, vDesconto: i.vDesc,
            vTotal: r2(i.vProd), vIcms: i.vICMS || null, vIpi: i.vIPI || null,
          })),
        },
      },
    });
    return { tipo: "EMITIDA", chave: nfe.chave, numero: nfe.numero, novo: true };
  }

  // ── Recebida (destinatário = empresa) ──────────────────────────────────
  if (nfe.destinatario.cpfCnpj === ctx.cnpj) {
    const existe = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId, chave: nfe.chave } }, select: { id: true, xmlUrl: true } });
    const salvo = existe?.xmlUrl ? null : await uploadBlob(`fiscal/entrada/${empresaId}/${nfe.chave}.xml`, Buffer.from(xml, "utf8"), "application/xml");
    const dados = {
      tipoDocumento: "NFE", emitenteCnpj: nfe.emitente.cnpj, emitenteNome: nfe.emitente.fantasia || nfe.emitente.nome,
      emitenteUf: nfe.emitente.uf, dataEmissao: nfe.emissao ? new Date(`${nfe.emissao}T12:00:00`) : null, valorTotal: nfe.totais.vNF,
      xmlCompleto: true, fornecedorId: ctx.fornecedores.get(nfe.emitente.cnpj) ?? null, ...(salvo ? { xmlUrl: salvo.url } : {}),
      conteudoBusca: conteudoBuscaNfe(nfe),
    };
    if (existe) await db.documentoFiscalRecebido.update({ where: { id: existe.id }, data: dados });
    else await db.documentoFiscalRecebido.create({ data: { empresaId, chave: nfe.chave, origem: "IMPORT_XML", criadoPor: usuario, ...dados } });
    return { tipo: "RECEBIDA", chave: nfe.chave, numero: nfe.numero, novo: !existe };
  }

  return { tipo: "IGNORADA", chave: nfe.chave, numero: nfe.numero, novo: false, mensagem: `Nota de ${nfe.emitente.nome} para ${nfe.destinatario.nome || "outro destinatário"} — não envolve o CNPJ desta empresa (troque a empresa ativa se for de outra do grupo).` };
}

/** CT-e em que a empresa é parte (emitente, tomador, remetente, destinatário…). */
export async function importarCte(ctx: CtxImportacao, xml: string, usuario: string, origem = "IMPORT_XML"): Promise<ResultadoImportacao> {
  const c = parseCteXml(xml);
  if (c.chave.length !== 44) return { tipo: "IGNORADA", chave: null, numero: c.numero, novo: false, mensagem: "CT-e sem chave de acesso." };
  const papel = papelNoCte(c, ctx.cnpj);
  if (!papel) return { tipo: "IGNORADA", chave: c.chave, numero: c.numero, novo: false, mensagem: `CT-e de ${c.emitente.nome} não envolve o CNPJ desta empresa.` };
  const { empresaId } = ctx;
  const existe = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId, chave: c.chave } }, select: { id: true, xmlUrl: true } });
  const salvo = existe?.xmlUrl ? null : await uploadBlob(`fiscal/cte/${empresaId}/${c.chave}.xml`, Buffer.from(xml, "utf8"), "application/xml");
  const dados = {
    tipoDocumento: "CTE", emitenteCnpj: c.emitente.cnpj, emitenteNome: c.emitente.nome, emitenteUf: c.emitente.uf,
    dataEmissao: c.emissao ? new Date(`${c.emissao}T12:00:00`) : null, valorTotal: c.vPrestacao, xmlCompleto: true,
    situacaoSefaz: c.protocolo?.cStat && !["100", "150"].includes(c.protocolo.cStat) ? "REJEITADA" : "AUTORIZADA",
    fornecedorId: ctx.fornecedores.get(c.emitente.cnpj) ?? null, chavesReferenciadas: c.chavesNfe,
    dadosCte: { papel, numero: c.numero, serie: c.serie, cfop: c.cfop, natOp: c.natOp, modal: c.modal, remetente: c.remetente, destinatario: c.destinatario, tomador: c.tomador, rota: `${c.municipioInicio}/${c.ufInicio} → ${c.municipioFim}/${c.ufFim}`, vCarga: c.vCarga, produto: c.produtoPredominante, componentes: c.componentes },
    conteudoBusca: [c.natOp, c.emitente.nome, c.remetente?.nome, c.destinatario?.nome, c.produtoPredominante, c.municipioInicio, c.municipioFim, ...c.chavesNfe].filter(Boolean).join(" ").toUpperCase(),
    ...(salvo ? { xmlUrl: salvo.url } : {}),
  };
  if (existe) await db.documentoFiscalRecebido.update({ where: { id: existe.id }, data: dados });
  else await db.documentoFiscalRecebido.create({ data: { empresaId, chave: c.chave, origem, statusVinculo: "IGNORADA", criadoPor: usuario, ...dados } });
  return { tipo: "CTE", chave: c.chave, numero: c.numero, novo: !existe };
}

/** Pós-lote: vincula as recebidas às compras. */
export async function finalizarImportacao(empresaId: string) {
  return vincularAutomatico(empresaId);
}
