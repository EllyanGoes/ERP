// Consultor de entrada (docs/fiscal-prd.md §5.2): traz as NF-e emitidas contra
// o CNPJ da empresa (Focus NFe → SEFAZ), guarda no inbox DocumentoFiscalRecebido,
// registra Ciência automática (libera o XML completo), baixa o XML para o blob
// e liga a nota ao Documento de Entrada/pedido quando dá para ter certeza.
// Só leitura/prestação de contas: não cria entrada, estoque nem título.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { conteudoBuscaNfe, parseNfeXml } from "@/lib/nfe-xml";
import { carregarEmpresaFiscal, FiscalConfigError, getFiscalProvider, provedoresConfigurados, somenteDigitos, type NomeProvedor, type TipoManifestacao } from "@/lib/fiscal/provider";

const MAX_PAGINAS = 20; // 100 notas por página no provedor
const MAX_XML_POR_RODADA = 40;
const MAX_CIENCIA_POR_RODADA = 40;

export type ResultadoProvedor = { provedor: NomeProvedor; novas: number; atualizadas: number; erro: string | null };
export type ResultadoSincronizacao = {
  empresaId: string; novas: number; atualizadas: number; ciencias: number; xmls: number; vinculadas: number; ctes?: number; erros: string[];
  porProvedor: ResultadoProvedor[];
};

/** Número da NF e CNPJ do emitente a partir da chave (44 dígitos). */
export function dadosDaChave(chave: string) {
  const c = somenteDigitos(chave);
  if (c.length !== 44) return null;
  return { cnpj: c.slice(6, 20), serie: String(Number(c.slice(22, 25))), numero: String(Number(c.slice(25, 34))) };
}

const CAMPO_ACHADO: Record<NomeProvedor, "encontradoFocusEm" | "encontradoNuvemEm"> = { FOCUS_NFE: "encontradoFocusEm", NUVEM_FISCAL: "encontradoNuvemEm" };
const CAMPO_CURSOR: Record<NomeProvedor, "ultimoNsu" | "ultimoNsuNuvem"> = { FOCUS_NFE: "ultimoNsu", NUVEM_FISCAL: "ultimoNsuNuvem" };

/**
 * Consulta as notas recebidas em TODOS os provedores configurados (período de
 * teste Focus × Nuvem): cada um com o seu cursor; a nota é uma só por chave e
 * guarda quando cada provedor a trouxe. Ciência e manifestação vão pelo
 * provedor principal; o XML completo vem de quem o entregou primeiro.
 */
export async function sincronizarNotasRecebidas(empresaId: string): Promise<ResultadoSincronizacao> {
  const res: ResultadoSincronizacao = { empresaId, novas: 0, atualizadas: 0, ciencias: 0, xmls: 0, vinculadas: 0, erros: [], porProvedor: [] };
  const ef = await carregarEmpresaFiscal(empresaId);
  if (!ef) throw new FiscalConfigError("Empresa sem configuração fiscal (cadastre em Fiscal → Configuração).");
  const provedores = provedoresConfigurados(ef);
  if (!provedores.length) throw new FiscalConfigError("Nenhum provedor com credencial (Focus NFe ou Nuvem Fiscal) nesta empresa.");

  const cnpjEmpresa = somenteDigitos((await db.empresa.findUnique({ where: { id: empresaId }, select: { cnpj: true } }))?.cnpj);
  const fornecedores = await db.fornecedor.findMany({ where: { cpfCnpj: { not: null } }, select: { id: true, cpfCnpj: true } });
  const fornPorCnpj = new Map(fornecedores.map((f) => [somenteDigitos(f.cpfCnpj), f.id]));

  // 1) Novas notas / atualizações, provedor a provedor (cursor persistido a cada página).
  for (const nome of provedores) {
    const rp: ResultadoProvedor = { provedor: nome, novas: 0, atualizadas: 0, erro: null };
    res.porProvedor.push(rp);
    let ctx;
    try { ctx = await getFiscalProvider(empresaId, nome); } catch (e) { rp.erro = e instanceof Error ? e.message : String(e); res.erros.push(`${nome}: ${rp.erro}`); continue; }
    let cursor = ef[CAMPO_CURSOR[nome]] || "0";
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      let r;
      try { r = await ctx.provider.distribuicaoDFe(ctx.credencial, cursor); } catch (e) { rp.erro = e instanceof Error ? e.message : String(e); res.erros.push(`${nome}: ${rp.erro}`); break; }
      for (const d of r.documentos) {
        if (!d.chave) continue;
        const existe = await db.documentoFiscalRecebido.findUnique({
          where: { empresaId_chave: { empresaId, chave: d.chave } },
          select: { id: true, xmlCompleto: true, xmlPath: true, encontradoFocusEm: true, encontradoNuvemEm: true },
        });
        const completo = d.tipoDocumento === "NFE";
        const dados = {
          emitenteCnpj: d.emitenteCnpj, emitenteNome: d.emitenteNome || "—",
          ...(d.dataEmissao ? { dataEmissao: new Date(d.dataEmissao) } : {}),
          ...(d.valorTotal != null ? { valorTotal: d.valorTotal } : {}),
          ...(d.situacaoSefaz ? { situacaoSefaz: d.situacaoSefaz } : {}),
          ...(d.emitenteUf ? { emitenteUf: d.emitenteUf } : {}),
          ...(d.manifestacao ? { manifestacao: d.manifestacao } : {}),
          // XML completo: registra de onde baixar só na 1ª vez (quem entregou primeiro).
          ...(completo && !(existe?.xmlCompleto && existe.xmlPath) ? { xmlCompleto: true, tipoDocumento: "NFE", xmlProvedor: nome, xmlPath: d.xmlPath ?? null } : {}),
        };
        if (existe) {
          await db.documentoFiscalRecebido.update({ where: { id: existe.id }, data: { ...dados, ...(existe[CAMPO_ACHADO[nome]] ? {} : { [CAMPO_ACHADO[nome]]: new Date() }) } });
          rp.atualizadas++; res.atualizadas++;
        } else {
          // Nota da própria empresa já guardada nas emitidas (XML importado antes): não duplica como recebida.
          if (d.emitenteCnpj === cnpjEmpresa && await db.notaFiscal.findFirst({ where: { empresaId, chave: d.chave }, select: { id: true } })) continue;
          try {
            await db.documentoFiscalRecebido.create({
              data: {
                empresaId, chave: d.chave, nsu: d.nsu, origem: "DISTRIBUICAO", tipoDocumento: d.tipoDocumento,
                fornecedorId: fornPorCnpj.get(d.emitenteCnpj) ?? null, [CAMPO_ACHADO[nome]]: new Date(), ...dados,
              },
            });
            rp.novas++; res.novas++;
          } catch (e) {
            // A mesma nota entrou ao mesmo tempo (importação de XML / outro provedor): só atualiza.
            if ((e as { code?: string })?.code !== "P2002") throw e;
            await db.documentoFiscalRecebido.update({ where: { empresaId_chave: { empresaId, chave: d.chave } }, data: { ...dados, [CAMPO_ACHADO[nome]]: new Date() } });
            rp.atualizadas++; res.atualizadas++;
          }
        }
      }
      if (r.ultimoNsu && r.ultimoNsu !== cursor) {
        cursor = r.ultimoNsu;
        await db.empresaFiscal.update({ where: { id: ef.id }, data: { [CAMPO_CURSOR[nome]]: cursor } });
      }
      if (!r.temMais) break;
    }
  }

  // 2) Ciência automática nos resumos, pelo provedor principal (libera o XML completo).
  if (ef.manifestacaoAutomatica) {
    const resumos = await db.documentoFiscalRecebido.findMany({
      where: { empresaId, tipoDocumento: { not: "CTE" }, manifestacao: "PENDENTE", xmlCompleto: false, OR: [{ situacaoSefaz: null }, { situacaoSefaz: { not: "CANCELADA" } }] },
      select: { id: true, chave: true }, take: MAX_CIENCIA_POR_RODADA, orderBy: { dataEmissao: "desc" },
    });
    if (resumos.length) {
      const ctx = await getFiscalProvider(empresaId).catch(() => null);
      for (const n of ctx ? resumos : []) {
        const ev = await ctx!.provider.manifestar(ctx!.credencial, n.chave, "CIENCIA").catch((e) => ({ status: "REJEITADO" as const, mensagem: String(e) }));
        if (ev.status === "REGISTRADO" || /duplicidade/i.test(ev.mensagem ?? "")) {
          await db.documentoFiscalRecebido.update({ where: { id: n.id }, data: { manifestacao: "CIENCIA" } });
          res.ciencias++;
        } else res.erros.push(`Ciência ${n.chave}: ${ev.mensagem ?? ev.status}`);
      }
    }
  }

  // 3) XML completo → blob (guarda própria por 5 anos, não só no provedor).
  const semXml = await db.documentoFiscalRecebido.findMany({
    where: { empresaId, tipoDocumento: { not: "CTE" }, xmlCompleto: true, xmlUrl: null, xmlPath: { not: null } }, select: { id: true, chave: true, xmlProvedor: true, xmlPath: true, emitenteCnpj: true }, take: MAX_XML_POR_RODADA,
  });
  const ctxs = new Map<string, Awaited<ReturnType<typeof getFiscalProvider>> | null>();
  for (const n of semXml) {
    const nome = (n.xmlProvedor ?? "FOCUS_NFE") as NomeProvedor;
    if (!ctxs.has(nome)) ctxs.set(nome, await getFiscalProvider(empresaId, nome).catch(() => null));
    const ctx = ctxs.get(nome);
    if (!ctx) continue;
    try {
      const buf = await ctx.provider.baixarArquivo(ctx.credencial, n.xmlPath!);
      // Nota da própria empresa (chega quando ela é a transportadora ou
      // autorizada no XML): vai para o arquivo de EMITIDAS, não de recebidas.
      if (n.emitenteCnpj === cnpjEmpresa) {
        const { contextoImportacao, importarXmlFiscal } = await import("@/lib/fiscal/importacao");
        await importarXmlFiscal(await contextoImportacao(empresaId), buf.toString("utf8"), "SEFAZ (distribuição)");
        await db.documentoFiscalRecebido.delete({ where: { id: n.id } });
        res.xmls++;
        continue;
      }
      const salvo = await uploadBlob(`fiscal/entrada/${empresaId}/${n.chave}.xml`, buf, "application/xml");
      let conteudoBusca: string | null = null;
      try { conteudoBusca = conteudoBuscaNfe(parseNfeXml(buf.toString("utf8"))); } catch { /* resumo/ilegível */ }
      await db.documentoFiscalRecebido.update({ where: { id: n.id }, data: { xmlUrl: salvo.url, ...(conteudoBusca ? { conteudoBusca } : {}) } });
      res.xmls++;
    } catch (e) { res.erros.push(`XML ${n.chave}: ${e instanceof Error ? e.message : String(e)}`); }
  }

  res.vinculadas = await vincularAutomatico(empresaId);
  res.ctes = await sincronizarCtes(empresaId, ef).catch((e) => { res.erros.push(`CT-e: ${e instanceof Error ? e.message : String(e)}`); return 0; });
  return res;
}

/** CT-e recebidos (Focus): lista nova a partir do cursor, baixa o XML e importa. */
async function sincronizarCtes(empresaId: string, ef: NonNullable<Awaited<ReturnType<typeof carregarEmpresaFiscal>>>): Promise<number> {
  const ctx = await getFiscalProvider(empresaId, "FOCUS_NFE").catch(() => null);
  if (!ctx?.provider.distribuicaoCte) return 0;
  const { contextoImportacao, importarCte } = await import("@/lib/fiscal/importacao");
  const ictx = await contextoImportacao(empresaId);
  let cursor = ef.ultimoNsuCte || "0";
  let n = 0;
  for (let pagina = 0; pagina < 10; pagina++) {
    const r = await ctx.provider.distribuicaoCte(ctx.credencial, cursor);
    for (const d of r.documentos) {
      if (!d.chave || !d.xmlPath) continue;
      const ja = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId, chave: d.chave } }, select: { xmlUrl: true } });
      if (ja?.xmlUrl) continue;
      try {
        const buf = await ctx.provider.baixarArquivo(ctx.credencial, d.xmlPath);
        const r2 = await importarCte(ictx, buf.toString("utf8"), "SEFAZ (distribuição)", "DISTRIBUICAO");
        if (r2.tipo === "CTE") n++;
      } catch { /* tenta de novo na próxima rodada */ }
    }
    if (r.ultimoNsu && r.ultimoNsu !== cursor) { cursor = r.ultimoNsu; await db.empresaFiscal.update({ where: { id: ef.id }, data: { ultimoNsuCte: cursor } }); }
    if (!r.temMais) break;
  }
  return n;
}

/**
 * Vínculo automático com o Documento de Entrada (e o pedido dele), só quando
 * há certeza: mesma chave gravada no DE, ou mesmo número de NF + fornecedor
 * com o CNPJ do emitente. O resto fica NOVA para vínculo manual no inbox.
 */
export async function vincularAutomatico(empresaId: string): Promise<number> {
  const novas = await db.documentoFiscalRecebido.findMany({ where: { empresaId, statusVinculo: "NOVA", tipoDocumento: { not: "CTE" } }, select: { id: true, chave: true, emitenteCnpj: true } });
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
