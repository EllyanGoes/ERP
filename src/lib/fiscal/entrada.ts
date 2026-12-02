// Consultor de entrada (docs/fiscal-prd.md §5.2): traz as NF-e emitidas contra
// o CNPJ da empresa (Focus NFe → SEFAZ), guarda no inbox DocumentoFiscalRecebido,
// registra Ciência automática (libera o XML completo), baixa o XML para o blob
// e liga a nota ao Documento de Entrada/pedido quando dá para ter certeza.
// Só leitura/prestação de contas: não cria entrada, estoque nem título.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { conteudoBuscaNfe, parseNfeXml } from "@/lib/nfe-xml";
import { carregarEmpresaFiscal, FiscalConfigError, getFiscalProvider, provedoresConfigurados, somenteDigitos, type ContextoFiscal, type NomeProvedor, type TipoManifestacao } from "@/lib/fiscal/provider";
import { notificarUsuario } from "@/lib/notificacoes";
import { sendTelegramDM, escMD } from "@/lib/telegram";

const MAX_PAGINAS = 20; // 100 notas por página no provedor
const MAX_XML_POR_RODADA = 40;
const MAX_CIENCIA_POR_RODADA = 40;
// Busca ativa do XML completo (resumo com Ciência há mais de 1h que a
// listagem ainda não trouxe completo): poucas por rodada, cada uma no máx. 1x/50min.
const MAX_BUSCA_ATIVA_POR_RODADA = 15;
const ESPERA_APOS_CIENCIA_MS = 60 * 60 * 1000;
const INTERVALO_TENTATIVA_MS = 50 * 60 * 1000;

/** Nota nova da rodada (para o aviso agrupado). */
type NotaNova = { emitente: string; numero: string | null; valor: number | null };

export type ResultadoProvedor = { provedor: NomeProvedor; novas: number; atualizadas: number; erro: string | null };
export type ResultadoSincronizacao = {
  empresaId: string; novas: number; atualizadas: number; ciencias: number; xmls: number; vinculadas: number; ctes?: number; xmlsBuscados?: number; avisados?: number; erros: string[];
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
  const novasDaRodada: NotaNova[] = [];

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
            novasDaRodada.push({ emitente: d.emitenteNome || d.emitenteCnpj, numero: dadosDaChave(d.chave)?.numero ?? null, valor: d.valorTotal ?? null });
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
          await db.documentoFiscalRecebido.update({ where: { id: n.id }, data: { manifestacao: "CIENCIA", manifestadoEm: new Date() } });
          res.ciencias++;
        } else res.erros.push(`Ciência ${n.chave}: ${ev.mensagem ?? ev.status}`);
      }
    }
  }

  // 2b) Busca ativa do XML completo: resumo com Ciência há mais de 1h que a
  // listagem (Distribuição DF-e pela Focus) ainda não devolveu completo.
  res.xmlsBuscados = await buscarXmlsPendentes(empresaId).catch((e) => { res.erros.push(`Busca de XML: ${e instanceof Error ? e.message : String(e)}`); return 0; });

  // 3) XML completo → blob (guarda própria por 5 anos, não só no provedor).
  const semXml = await db.documentoFiscalRecebido.findMany({
    where: { empresaId, tipoDocumento: { not: "CTE" }, xmlCompleto: true, xmlUrl: null, xmlPath: { not: null } }, select: { id: true, chave: true, xmlProvedor: true, xmlPath: true, emitenteCnpj: true }, take: MAX_XML_POR_RODADA,
  });
  const ctxs = new Map<string, ContextoFiscal | null>();
  for (const n of semXml) {
    const nome = (n.xmlProvedor ?? "FOCUS_NFE") as NomeProvedor;
    if (!ctxs.has(nome)) ctxs.set(nome, await getFiscalProvider(empresaId, nome).catch(() => null));
    const ctx = ctxs.get(nome);
    if (!ctx) continue;
    try {
      await guardarXmlCompleto(empresaId, cnpjEmpresa, ctx, n);
      res.xmls++;
    } catch (e) { res.erros.push(`XML ${n.chave}: ${e instanceof Error ? e.message : String(e)}`); }
  }

  res.vinculadas = await vincularAutomatico(empresaId);
  res.ctes = await sincronizarCtes(empresaId, ef).catch((e) => { res.erros.push(`CT-e: ${e instanceof Error ? e.message : String(e)}`); return 0; });
  if (ef.avisarNotaEntrada && novasDaRodada.length) res.avisados = await avisarNotasNovas(empresaId, novasDaRodada).catch(() => 0);
  return res;
}

/**
 * Baixa o XML completo do provedor e guarda no blob (ou, se a nota for da
 * própria empresa, manda para o arquivo de EMITIDAS e apaga a recebida).
 */
async function guardarXmlCompleto(empresaId: string, cnpjEmpresa: string, ctx: ContextoFiscal, n: { id: string; chave: string; xmlPath: string | null; emitenteCnpj: string }): Promise<"RECEBIDA" | "EMITIDA"> {
  const buf = await ctx.provider.baixarArquivo(ctx.credencial, n.xmlPath!);
  // Nota da própria empresa (chega quando ela é a transportadora ou
  // autorizada no XML): vai para o arquivo de EMITIDAS, não de recebidas.
  if (n.emitenteCnpj === cnpjEmpresa) {
    const { contextoImportacao, importarXmlFiscal } = await import("@/lib/fiscal/importacao");
    await importarXmlFiscal(await contextoImportacao(empresaId), buf.toString("utf8"), "SEFAZ (distribuição)");
    await db.documentoFiscalRecebido.delete({ where: { id: n.id } });
    return "EMITIDA";
  }
  const salvo = await uploadBlob(`fiscal/entrada/${empresaId}/${n.chave}.xml`, buf, "application/xml");
  let conteudoBusca: string | null = null;
  try { conteudoBusca = conteudoBuscaNfe(parseNfeXml(buf.toString("utf8"))); } catch { /* resumo/ilegível */ }
  await db.documentoFiscalRecebido.update({ where: { id: n.id }, data: { xmlUrl: salvo.url, ...(conteudoBusca ? { conteudoBusca } : {}) } });
  return "RECEBIDA";
}

/**
 * Pergunta ao provedor, nota a nota (por chave), se o XML completo já está
 * disponível — para resumos com Ciência dada há mais de 1h. Marca a nota como
 * completa (xmlPath) para o passo 3 baixar. Só a Focus tem consulta por chave.
 */
async function buscarXmlsPendentes(empresaId: string): Promise<number> {
  const agora = Date.now();
  const pendentes = await db.documentoFiscalRecebido.findMany({
    where: {
      empresaId, tipoDocumento: { not: "CTE" }, xmlCompleto: false, xmlUrl: null,
      manifestacao: { in: ["CIENCIA", "CONFIRMADA"] },
      OR: [{ situacaoSefaz: null }, { situacaoSefaz: { not: "CANCELADA" } }],
      AND: [
        { OR: [{ manifestadoEm: null }, { manifestadoEm: { lt: new Date(agora - ESPERA_APOS_CIENCIA_MS) } }] },
        { OR: [{ xmlTentativaEm: null }, { xmlTentativaEm: { lt: new Date(agora - INTERVALO_TENTATIVA_MS) } }] },
      ],
    },
    select: { id: true, chave: true }, orderBy: { dataEmissao: "desc" }, take: MAX_BUSCA_ATIVA_POR_RODADA,
  });
  if (!pendentes.length) return 0;
  const ctx = await getFiscalProvider(empresaId, "FOCUS_NFE").catch(() => null);
  if (!ctx?.provider.consultarRecebida) return 0;
  let n = 0;
  for (const p of pendentes) {
    const r = await ctx.provider.consultarRecebida(ctx.credencial, p.chave).catch(() => null);
    await db.documentoFiscalRecebido.update({
      where: { id: p.id },
      data: {
        xmlTentativaEm: new Date(),
        ...(r?.completa && r.xmlPath ? { xmlCompleto: true, tipoDocumento: "NFE", xmlProvedor: "FOCUS_NFE", xmlPath: r.xmlPath } : {}),
        ...(r?.situacaoSefaz ? { situacaoSefaz: r.situacaoSefaz } : {}),
      },
    });
    if (r?.completa) n++;
  }
  return n;
}

export type ResultadoBaixarXml = { status: "JA_TINHA" | "BAIXADO" | "INDISPONIVEL" | "SEM_CIENCIA"; mensagem: string };

/**
 * "Baixar XML agora" no visualizador: tenta trazer o XML completo de UMA nota
 * já (sem esperar a consulta de hora em hora). Se a nota ainda está sem Ciência,
 * devolve SEM_CIENCIA para a tela oferecer dar Ciência antes.
 */
export async function baixarXmlAgora(empresaId: string, notaId: string): Promise<ResultadoBaixarXml> {
  const nota = await db.documentoFiscalRecebido.findFirst({
    where: { id: notaId, empresaId },
    select: { id: true, chave: true, xmlUrl: true, xmlCompleto: true, xmlPath: true, xmlProvedor: true, manifestacao: true, manifestadoEm: true, emitenteCnpj: true, tipoDocumento: true },
  });
  if (!nota) throw new FiscalConfigError("Nota não encontrada.");
  if (nota.xmlUrl) return { status: "JA_TINHA", mensagem: "O XML completo já está guardado." };
  const cnpjEmpresa = somenteDigitos((await db.empresa.findUnique({ where: { id: empresaId }, select: { cnpj: true } }))?.cnpj);

  // Já marcada como completa (só faltava baixar): baixa do provedor que a entregou.
  if (nota.xmlCompleto && nota.xmlPath) {
    const ctx = await getFiscalProvider(empresaId, (nota.xmlProvedor ?? "FOCUS_NFE") as NomeProvedor);
    await guardarXmlCompleto(empresaId, cnpjEmpresa, ctx, nota);
    return { status: "BAIXADO", mensagem: "XML completo baixado." };
  }
  if (nota.manifestacao === "PENDENTE") {
    return { status: "SEM_CIENCIA", mensagem: "A nota ainda está sem manifestação. A SEFAZ só libera o XML completo depois da Ciência da Operação." };
  }
  const ctx = await getFiscalProvider(empresaId, "FOCUS_NFE").catch(() => null);
  if (!ctx?.provider.consultarRecebida) {
    return { status: "INDISPONIVEL", mensagem: "A busca por chave só existe na Focus NFe — o XML chega na próxima consulta automática." };
  }
  const r = await ctx.provider.consultarRecebida(ctx.credencial, nota.chave);
  await db.documentoFiscalRecebido.update({
    where: { id: nota.id },
    data: {
      xmlTentativaEm: new Date(),
      ...(r.completa && r.xmlPath ? { xmlCompleto: true, tipoDocumento: "NFE", xmlProvedor: "FOCUS_NFE", xmlPath: r.xmlPath } : {}),
      ...(r.situacaoSefaz ? { situacaoSefaz: r.situacaoSefaz } : {}),
    },
  });
  if (!r.encontrada) return { status: "INDISPONIVEL", mensagem: "A Focus NFe não encontrou esta chave entre as notas recebidas da empresa." };
  if (!r.completa || !r.xmlPath) {
    const desde = nota.manifestadoEm ? ` (Ciência em ${nota.manifestadoEm.toLocaleString("pt-BR", { timeZone: "America/Belem" })})` : "";
    return { status: "INDISPONIVEL", mensagem: `A SEFAZ ainda não entregou o XML completo à Focus NFe${desde}. Costuma levar de 1 a algumas horas depois da Ciência; o sistema tenta de novo sozinho a cada hora.` };
  }
  await guardarXmlCompleto(empresaId, cnpjEmpresa, ctx, { ...nota, xmlPath: r.xmlPath });
  return { status: "BAIXADO", mensagem: "XML completo baixado." };
}

const brl = (v: number | null) => v == null ? "valor —" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Aviso agrupado (1 por rodada e empresa) das NF-e de entrada que apareceram
 * pela 1ª vez: sino + Telegram (DM) para quem tem acesso ao Fiscal ou ao
 * Documento de Entrada de compras (e ADMIN) nesta empresa.
 */
export async function avisarNotasNovas(empresaId: string, novas: NotaNova[]): Promise<number> {
  if (!novas.length) return 0;
  const emp = await db.empresa.findUnique({ where: { id: empresaId }, select: { nomeFantasia: true, razaoSocial: true } });
  const usuarios = await db.usuario.findMany({
    where: {
      ativo: true, convidado: false, empresas: { some: { empresaId } },
      OR: [
        { perfil: "ADMIN" },
        { permissoes: { some: { OR: [{ modulo: "fiscal" }, { modulo: { startsWith: "fiscal.entrada" } }, { modulo: "compras" }, { modulo: { startsWith: "compras.conferencias" } }] } } },
      ],
    },
    select: { id: true, colaborador: { select: { telegramChatId: true } } },
  });
  if (!usuarios.length) return 0;
  const linhas = novas.map((n) => `${n.emitente}${n.numero ? ` NF ${n.numero}` : ""} ${brl(n.valor)}`);
  const titulo = `${novas.length} nota${novas.length > 1 ? "s" : ""} de entrada nova${novas.length > 1 ? "s" : ""}${emp ? ` — ${emp.nomeFantasia || emp.razaoSocial}` : ""}`;
  const mensagem = linhas.slice(0, 6).join("; ") + (linhas.length > 6 ? `; … e mais ${linhas.length - 6}` : "");
  const link = "/fiscal/entrada?vinculo=NOVA";
  for (const u of usuarios) {
    await notificarUsuario({ usuarioId: u.id, tipo: "NFE_RECEBIDA", titulo, mensagem, link });
    if (u.colaborador?.telegramChatId) {
      const texto = [`🧾 *${escMD(titulo)}*`, ``, ...linhas.slice(0, 10).map((l) => `• ${escMD(l)}`), ...(linhas.length > 10 ? [escMD(`… e mais ${linhas.length - 10}`)] : [])].join("\n");
      await sendTelegramDM(u.colaborador.telegramChatId, { text: texto }).catch(() => {});
    }
  }
  return usuarios.length;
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
  await db.documentoFiscalRecebido.update({ where: { empresaId_chave: { empresaId, chave } }, data: { manifestacao: valor, manifestadoEm: new Date() } });
  return ev;
}
