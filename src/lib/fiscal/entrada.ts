// Consultor de entrada (docs/fiscal-prd.md §5.2): traz as NF-e emitidas contra
// o CNPJ da empresa (Focus NFe → SEFAZ), guarda no inbox DocumentoFiscalRecebido,
// registra Ciência automática (libera o XML completo), baixa o XML para o blob
// e liga a nota ao Documento de Entrada/pedido quando dá para ter certeza.
// Só leitura/prestação de contas: não cria entrada, estoque nem título.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { FiscalConfigError, getFiscalProvider, somenteDigitos, type TipoManifestacao } from "@/lib/fiscal/provider";

const MAX_PAGINAS = 20; // 100 notas por página no provedor
const MAX_XML_POR_RODADA = 40;
const MAX_CIENCIA_POR_RODADA = 40;

export type ResultadoSincronizacao = {
  empresaId: string; novas: number; atualizadas: number; ciencias: number; xmls: number; vinculadas: number; erros: string[];
};

/** Número da NF e CNPJ do emitente a partir da chave (44 dígitos). */
export function dadosDaChave(chave: string) {
  const c = somenteDigitos(chave);
  if (c.length !== 44) return null;
  return { cnpj: c.slice(6, 20), serie: String(Number(c.slice(22, 25))), numero: String(Number(c.slice(25, 34))) };
}

export async function sincronizarNotasRecebidas(empresaId: string): Promise<ResultadoSincronizacao> {
  const res: ResultadoSincronizacao = { empresaId, novas: 0, atualizadas: 0, ciencias: 0, xmls: 0, vinculadas: 0, erros: [] };
  const { provider, credencial, empresaFiscal } = await getFiscalProvider(empresaId);

  // Fornecedores por CNPJ (sugestão de vínculo da nota ao cadastro).
  const fornecedores = await db.fornecedor.findMany({ where: { cpfCnpj: { not: null } }, select: { id: true, cpfCnpj: true } });
  const fornPorCnpj = new Map(fornecedores.map((f) => [somenteDigitos(f.cpfCnpj), f.id]));

  // 1) Novas notas / atualizações (cursor `versao` persistido a cada página).
  let cursor = empresaFiscal.ultimoNsu || "0";
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    let r;
    try { r = await provider.distribuicaoDFe(credencial, cursor); } catch (e) { res.erros.push(e instanceof Error ? e.message : String(e)); break; }
    for (const d of r.documentos) {
      if (!d.chave) continue;
      const dados = {
        nsu: d.nsu, tipoDocumento: d.tipoDocumento, emitenteCnpj: d.emitenteCnpj, emitenteNome: d.emitenteNome || "—",
        dataEmissao: d.dataEmissao ? new Date(d.dataEmissao) : null, valorTotal: d.valorTotal ?? null,
        situacaoSefaz: d.situacaoSefaz ?? null, xmlCompleto: d.tipoDocumento === "NFE",
        ...(d.manifestacao ? { manifestacao: d.manifestacao } : {}),
      };
      const existe = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId, chave: d.chave } }, select: { id: true } });
      if (existe) { await db.documentoFiscalRecebido.update({ where: { id: existe.id }, data: dados }); res.atualizadas++; }
      else {
        await db.documentoFiscalRecebido.create({ data: { empresaId, chave: d.chave, origem: "DISTRIBUICAO", fornecedorId: fornPorCnpj.get(d.emitenteCnpj) ?? null, ...dados } });
        res.novas++;
      }
    }
    if (r.ultimoNsu && r.ultimoNsu !== cursor) {
      cursor = r.ultimoNsu;
      await db.empresaFiscal.update({ where: { id: empresaFiscal.id }, data: { ultimoNsu: cursor } });
    }
    if (!r.temMais) break;
  }

  // 2) Ciência automática nos resumos (libera o XML completo na próxima consulta).
  if (empresaFiscal.manifestacaoAutomatica) {
    const resumos = await db.documentoFiscalRecebido.findMany({
      where: { empresaId, manifestacao: "PENDENTE", xmlCompleto: false, NOT: { situacaoSefaz: "CANCELADA" } },
      select: { id: true, chave: true }, take: MAX_CIENCIA_POR_RODADA, orderBy: { dataEmissao: "desc" },
    });
    for (const n of resumos) {
      const ev = await provider.manifestar(credencial, n.chave, "CIENCIA").catch((e) => ({ status: "REJEITADO" as const, mensagem: String(e) }));
      if (ev.status === "REGISTRADO" || /duplicidade/i.test(ev.mensagem ?? "")) {
        await db.documentoFiscalRecebido.update({ where: { id: n.id }, data: { manifestacao: "CIENCIA" } });
        res.ciencias++;
      } else res.erros.push(`Ciência ${n.chave}: ${ev.mensagem ?? ev.status}`);
    }
  }

  // 3) XML completo → blob (guarda própria por 5 anos, não só no provedor).
  const semXml = await db.documentoFiscalRecebido.findMany({
    where: { empresaId, xmlCompleto: true, xmlUrl: null }, select: { id: true, chave: true }, take: MAX_XML_POR_RODADA,
  });
  for (const n of semXml) {
    try {
      const buf = await provider.baixarArquivo(credencial, `/v2/nfes_recebidas/${n.chave}.xml`);
      const salvo = await uploadBlob(`fiscal/entrada/${empresaId}/${n.chave}.xml`, buf, "application/xml");
      await db.documentoFiscalRecebido.update({ where: { id: n.id }, data: { xmlUrl: salvo.url } });
      res.xmls++;
    } catch (e) { res.erros.push(`XML ${n.chave}: ${e instanceof Error ? e.message : String(e)}`); }
  }

  res.vinculadas = await vincularAutomatico(empresaId);
  return res;
}

/**
 * Vínculo automático com o Documento de Entrada (e o pedido dele), só quando
 * há certeza: mesma chave gravada no DE, ou mesmo número de NF + fornecedor
 * com o CNPJ do emitente. O resto fica NOVA para vínculo manual no inbox.
 */
export async function vincularAutomatico(empresaId: string): Promise<number> {
  const novas = await db.documentoFiscalRecebido.findMany({ where: { empresaId, statusVinculo: "NOVA" }, select: { id: true, chave: true, emitenteCnpj: true } });
  let n = 0;
  for (const nota of novas) {
    let de = await db.conferenciaCompra.findFirst({ where: { empresaId, chaveNFe: nota.chave }, select: { id: true, pedidoId: true } });
    if (!de) {
      const dc = dadosDaChave(nota.chave);
      if (dc) {
        const cands = await db.conferenciaCompra.findMany({
          where: { empresaId, numeroNF: { contains: dc.numero.slice(-3) } },
          select: { id: true, pedidoId: true, numeroNF: true, chaveNFe: true, fornecedor: { select: { cpfCnpj: true } }, pedido: { select: { fornecedor: { select: { cpfCnpj: true } } } } },
        });
        const ok = cands.filter((c) => somenteDigitos(c.numeroNF).replace(/^0+/, "") === dc.numero
          && somenteDigitos(c.fornecedor?.cpfCnpj ?? c.pedido?.fornecedor?.cpfCnpj) === nota.emitenteCnpj);
        if (ok.length >= 1) {
          de = ok[0];
          // Grava a chave em todos os DEs dessa NF (nota dividida entre pedidos).
          await db.conferenciaCompra.updateMany({ where: { id: { in: ok.map((c) => c.id) }, chaveNFe: null }, data: { chaveNFe: nota.chave } });
        }
      }
    }
    if (de) {
      await db.documentoFiscalRecebido.update({ where: { id: nota.id }, data: { statusVinculo: "VINCULADA", pedidoCompraId: de.pedidoId ?? null } });
      n++;
    }
  }
  return n;
}

/** Manifestação pelo inbox (Confirmação / Desconhecimento / Não realizada / Ciência). */
export async function manifestarNota(empresaId: string, chave: string, evento: TipoManifestacao, justificativa?: string) {
  const { provider, credencial } = await getFiscalProvider(empresaId);
  if (evento === "NAO_REALIZADA" && (!justificativa || justificativa.trim().length < 15)) {
    throw new FiscalConfigError("Operação não realizada exige justificativa (mínimo de 15 caracteres).");
  }
  const ev = await provider.manifestar(credencial, chave, evento, justificativa?.trim());
  if (ev.status !== "REGISTRADO" && !/duplicidade/i.test(ev.mensagem ?? "")) throw new FiscalConfigError(ev.mensagem ?? "A SEFAZ não registrou a manifestação.");
  const valor = evento === "CONFIRMACAO" ? "CONFIRMADA" : evento;
  await db.documentoFiscalRecebido.update({ where: { empresaId_chave: { empresaId, chave } }, data: { manifestacao: valor } });
  return ev;
}
