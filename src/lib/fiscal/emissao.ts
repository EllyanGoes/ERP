// Emissão de NF-e (docs/fiscal-prd.md §5.1) — fluxo:
//   rascunho (a partir do pedido de venda) → tributos pelas Regras de
//   Tributação → emitir (reserva o número da série no banco, envia ao
//   provedor com ref = NotaFiscal.id) → acompanhar (consulta/cron) →
//   autorizada: XML + DANFE no blob. Cancelamento e CC-e por evento.
// A nota é a camada OFICIAL: não mexe em estoque, financeiro nem contábil.
import type { Prisma } from "@prisma/client";
import { prismaSemEscopo as db } from "@/lib/prisma";
import { uploadBlob } from "@/lib/blob";
import { FiscalConfigError, getFiscalProvider, somenteDigitos, type NfePayload, type ResultadoEmissao } from "@/lib/fiscal/provider";
import { tipoContribuinteDeIndIE, tributarItens, TributacaoError } from "@/lib/fiscal/tributacao";
import { proximoNumeroFiscal } from "@/lib/fiscal/numeracao";

export class EmissaoError extends Error {}

const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

// ── Código IBGE do município (cMun) pelo nome + UF — API pública do IBGE ─────
const cacheIbge = new Map<string, Map<string, string>>();
export async function codigoIbge(cidade: string | null | undefined, uf: string | null | undefined): Promise<string | null> {
  if (!cidade || !uf) return null;
  const UF = uf.toUpperCase();
  if (!cacheIbge.has(UF)) {
    try {
      const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${UF}/municipios`, { signal: AbortSignal.timeout(15_000) });
      const lista = (await r.json()) as { id: number; nome: string }[];
      cacheIbge.set(UF, new Map(lista.map((m) => [semAcento(m.nome), String(m.id)])));
    } catch { return null; }
  }
  return cacheIbge.get(UF)!.get(semAcento(cidade)) ?? null;
}

type DestSnapshot = {
  nome: string; cpfCnpj: string | null; ie: string | null; indIE: number; email: string | null;
  endereco: { logradouro: string; numero: string; complemento: string | null; bairro: string; municipio: string; uf: string; cep: string; codigoMunicipioIBGE: string } | null;
};

/** Cria o rascunho de NF-e a partir do pedido de venda (itens, cliente, frete). */
export async function rascunhoDoPedido(p: { empresaId: string; pedidoVendaId: string; operacaoFiscalId: string; usuario: string }) {
  const [pedido, operacao, ef] = await Promise.all([
    db.pedidoVenda.findFirst({
      where: { id: p.pedidoVendaId, empresaId: p.empresaId },
      include: { cliente: true, itens: { include: { item: { include: { unidade: { select: { sigla: true } } } } } } },
    }),
    db.operacaoFiscal.findFirst({ where: { id: p.operacaoFiscalId, empresaId: p.empresaId, ativo: true } }),
    db.empresaFiscal.findUnique({ where: { empresaId: p.empresaId } }),
  ]);
  if (!pedido) throw new EmissaoError("Pedido de venda não encontrado nesta empresa.");
  if (!operacao) throw new EmissaoError("Operação fiscal não encontrada (cadastre em Fiscal → Operações Fiscais).");
  if (!ef) throw new EmissaoError("Empresa sem configuração fiscal.");
  const c = pedido.cliente;

  // Cliente sem código IBGE: resolve pelo nome da cidade e grava no cadastro.
  let ibge = c.codigoMunicipioIBGE;
  if (!ibge) {
    ibge = await codigoIbge(c.cidade, c.estado);
    if (ibge) await db.cliente.update({ where: { id: c.id }, data: { codigoMunicipioIBGE: ibge } });
  }
  const dest: DestSnapshot = {
    // PDV: CPF/CNPJ informado só para a nota (consumidor final sem cadastro).
    nome: c.razaoSocial, cpfCnpj: pedido.cpfNota ? somenteDigitos(pedido.cpfNota) : c.cpfCnpj ? somenteDigitos(c.cpfCnpj) : null, ie: c.ie ? somenteDigitos(c.ie) : null,
    indIE: c.indIE ?? 9, email: c.email ?? null,
    endereco: c.logradouro && c.cidade && c.estado
      ? { logradouro: c.logradouro, numero: c.numero || "SN", complemento: null, bairro: c.bairro || "", municipio: c.cidade, uf: c.estado, cep: somenteDigitos(c.cep), codigoMunicipioIBGE: ibge ?? "" }
      : null,
  };

  const itens = pedido.itens.map((pi, i) => {
    const q = num(pi.quantidade), vu = num(pi.precoUnitario), desc = num(pi.desconto);
    return {
      ordem: i + 1, itemId: pi.itemId, codigo: pi.item.codigo, descricao: pi.item.descricao,
      ncm: somenteDigitos(pi.item.ncm), cest: pi.item.cest ? somenteDigitos(pi.item.cest) : null, gtin: pi.item.gtin || "SEM GTIN",
      cfop: "", unidade: pi.item.unidade?.sigla ?? String(pi.item.unidadeMedida), quantidade: q, vUnitario: vu, vDesconto: desc,
      vTotal: r2(q * vu), origem: pi.item.origem ?? 0, grupoTributacaoId: pi.item.grupoTributacaoId,
    };
  });

  const nota = await db.notaFiscal.create({
    data: {
      // Rascunho ainda sem número: série 0 e número negativo único (a unique
      // [empresa, modelo, série, número, ambiente] não aceita vários "0").
      empresaId: p.empresaId, modelo: "NFE", serie: 0, numero: -Math.floor(Math.random() * 2_000_000_000) - 1, ambiente: ef.ambiente, tipoOperacao: operacao.tipoOperacao,
      finalidade: operacao.finalidade, operacaoFiscalId: operacao.id, naturezaOperacao: operacao.descricao, status: "EM_DIGITACAO",
      clienteId: c.id, destSnapshot: dest as unknown as Prisma.InputJsonValue, pedidoVendaId: pedido.id,
      vFrete: num(pedido.valorFrete), observacoes: `Pedido ${pedido.numero}`, criadoPor: p.usuario,
      itens: { create: itens.map(({ grupoTributacaoId: _g, ...i }) => ({ ...i, quantidade: i.quantidade, vUnitario: i.vUnitario })) },
    },
  });
  const aviso = await recalcularTributos(nota.id).then(() => null).catch((e) => (e instanceof TributacaoError || e instanceof EmissaoError ? e.message : String(e)));
  return { id: nota.id, aviso };
}

/** Aplica as Regras de Tributação aos itens do rascunho e refaz os totais. */
export async function recalcularTributos(notaId: string) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { itens: { orderBy: { ordem: "asc" } } } });
  if (!nota) throw new EmissaoError("Nota não encontrada.");
  if (!["EM_DIGITACAO", "REJEITADA"].includes(nota.status)) throw new EmissaoError("Só dá para recalcular nota em digitação ou rejeitada.");
  if (!nota.operacaoFiscalId) throw new EmissaoError("Nota sem operação fiscal.");
  const empresa = await db.empresa.findUnique({ where: { id: nota.empresaId }, select: { estado: true } });
  const dest = nota.destSnapshot as unknown as DestSnapshot;
  const grupos = await db.item.findMany({ where: { id: { in: nota.itens.map((i) => i.itemId).filter((x): x is string => !!x) } }, select: { id: true, grupoTributacaoId: true } });
  const grupoDe = new Map(grupos.map((g) => [g.id, g.grupoTributacaoId]));
  const trib = await tributarItens(
    { empresaId: nota.empresaId, operacaoFiscalId: nota.operacaoFiscalId, ufEmitente: empresa?.estado ?? "PR", ufDestino: dest.endereco?.uf ?? empresa?.estado ?? "PR", tipoContribuinte: tipoContribuinteDeIndIE(dest.indIE) },
    nota.itens.map((i) => ({ itemId: i.itemId, grupoTributacaoId: i.itemId ? grupoDe.get(i.itemId) ?? null : null, quantidade: num(i.quantidade), vUnitario: num(i.vUnitario), vDesconto: num(i.vDesconto), descricao: i.descricao })),
  );
  await db.$transaction(nota.itens.map((i, k) => db.notaFiscalItem.update({
    where: { id: i.id },
    data: {
      cfop: trib[k].cfop, cstIcms: trib[k].cstIcms, aliqIcms: trib[k].aliqIcms, vBcIcms: trib[k].vBcIcms, vIcms: trib[k].vIcms,
      cstIpi: trib[k].cstIpi, vIpi: trib[k].vIpi, cstPis: trib[k].cstPis, vPis: trib[k].vPis, cstCofins: trib[k].cstCofins, vCofins: trib[k].vCofins,
      cClassTrib: trib[k].cClassTrib, regraAplicadaId: trib[k].regraAplicadaId,
      tributosJson: { aliqPis: trib[k].aliqPis, aliqCofins: trib[k].aliqCofins, mensagemFiscal: trib[k].mensagemFiscal },
    },
  })));
  await refazerTotais(notaId, trib.map((t) => t.mensagemFiscal).filter((m): m is string => !!m));
}

async function refazerTotais(notaId: string, mensagens: string[] = []) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { itens: true } });
  if (!nota) return;
  const its = nota.itens;
  const s = (f: (i: (typeof its)[number]) => unknown) => r2(its.reduce((t, i) => t + num(f(i)), 0));
  const vProdutos = s((i) => i.vTotal), vDesconto = s((i) => i.vDesconto), vIpi = s((i) => i.vIpi), vIcmsSt = s((i) => i.vIcmsSt);
  const vTotal = r2(vProdutos - vDesconto + num(nota.vFrete) + num(nota.vSeguro) + num(nota.vOutro) + vIpi + vIcmsSt);
  const obs = [nota.observacoes ?? "", ...mensagens.filter((m) => !(nota.observacoes ?? "").includes(m))].filter(Boolean).join(" | ");
  await db.notaFiscal.update({
    where: { id: notaId },
    data: { vProdutos, vDesconto, vBcIcms: s((i) => i.vBcIcms), vIcms: s((i) => i.vIcms), vIcmsSt, vIpi, vPis: s((i) => i.vPis), vCofins: s((i) => i.vCofins), vTotal, observacoes: obs || null },
  });
}

export type ItemNotaEditado = { id: string; descricao: string; unidade: string; quantidade: number; vUnitario: number; vDesconto: number };

/**
 * Edita os itens do rascunho (descrição, unidade, quantidade, preço, desconto) e
 * o frete. Os valores da NOTA são só fiscais: às vezes precisam diferir do pedido
 * para atender norma fiscal (unidade tributável, preço por unidade). Nada volta
 * para o pedido, o estoque ou o financeiro. Item fora da lista é removido.
 */
export async function editarItensNota(notaId: string, itens: ItemNotaEditado[], vFrete?: number) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { itens: true } });
  if (!nota) throw new EmissaoError("Nota não encontrada.");
  if (!["EM_DIGITACAO", "REJEITADA"].includes(nota.status)) throw new EmissaoError("Só dá para editar os itens de nota em digitação ou rejeitada.");
  if (itens.length === 0) throw new EmissaoError("A nota precisa de pelo menos um item.");
  const ids = new Set(nota.itens.map((i) => i.id));
  for (const i of itens) {
    if (!ids.has(i.id)) throw new EmissaoError("Item não pertence a esta nota.");
    if (!i.descricao.trim() || !i.unidade.trim()) throw new EmissaoError("Todo item precisa de descrição e unidade.");
    if (!(i.quantidade > 0) || !(i.vUnitario > 0)) throw new EmissaoError(`Item "${i.descricao}": quantidade e valor unitário precisam ser maiores que zero.`);
    if (i.vDesconto < 0 || i.vDesconto > r2(i.quantidade * i.vUnitario)) throw new EmissaoError(`Item "${i.descricao}": desconto maior que o total do item.`);
  }
  const ficam = new Set(itens.map((i) => i.id));
  await db.$transaction([
    db.notaFiscalItem.deleteMany({ where: { notaFiscalId: notaId, id: { notIn: Array.from(ficam) } } }),
    ...itens.map((i, k) => db.notaFiscalItem.update({
      where: { id: i.id },
      data: {
        ordem: k + 1, descricao: i.descricao.trim().slice(0, 120), unidade: i.unidade.trim().toUpperCase().slice(0, 6),
        quantidade: i.quantidade, vUnitario: i.vUnitario, vDesconto: r2(i.vDesconto), vTotal: r2(i.quantidade * i.vUnitario),
      },
    })),
    ...(vFrete != null && vFrete >= 0 ? [db.notaFiscal.update({ where: { id: notaId }, data: { vFrete: r2(vFrete) } })] : []),
  ]);
  // Tributos dependem dos valores: refaz pelas regras (sem operação, só os totais).
  await recalcularTributos(notaId).catch(() => refazerTotais(notaId));
}

/** O que falta para a nota poder ser transmitida (lista vazia = pronta). */
export function pendenciasDaNota(nota: { destSnapshot: unknown; itens: { ordem: number; descricao: string; ncm: string; cfop: string; cstIcms: string | null }[] }) {
  const p: string[] = [];
  const d = nota.destSnapshot as DestSnapshot;
  if (!d.cpfCnpj) p.push("Destinatário sem CPF/CNPJ.");
  if (!d.endereco) p.push("Destinatário sem endereço completo (logradouro, cidade, UF).");
  else {
    if (!d.endereco.codigoMunicipioIBGE) p.push(`Código IBGE do município do destinatário não encontrado (${d.endereco.municipio}/${d.endereco.uf}).`);
    if (somenteDigitos(d.endereco.cep).length !== 8) p.push("CEP do destinatário inválido.");
    if (!d.endereco.bairro) p.push("Destinatário sem bairro.");
  }
  if (d.indIE === 1 && !d.ie) p.push("Destinatário contribuinte (indIE 1) sem inscrição estadual.");
  for (const i of nota.itens) {
    if (i.ncm.length !== 8) p.push(`Item ${i.ordem} (${i.descricao}): NCM ausente ou inválido — complete no cadastro do produto.`);
    if (!i.cfop) p.push(`Item ${i.ordem} (${i.descricao}): sem tributação (CFOP/CST) — falta regra em Fiscal → Regras de Tributação.`);
  }
  return p;
}

/** Atualiza o snapshot da nota com o cadastro atual do cliente/produtos (rascunho). */
export async function recarregarCadastros(notaId: string) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { itens: true } });
  if (!nota || !["EM_DIGITACAO", "REJEITADA"].includes(nota.status)) throw new EmissaoError("Só em rascunho ou rejeitada.");
  if (nota.clienteId) {
    const c = await db.cliente.findUnique({ where: { id: nota.clienteId } });
    if (c) {
      let ibge = c.codigoMunicipioIBGE;
      if (!ibge) { ibge = await codigoIbge(c.cidade, c.estado); if (ibge) await db.cliente.update({ where: { id: c.id }, data: { codigoMunicipioIBGE: ibge } }); }
      const cpfNota = nota.pedidoVendaId ? (await db.pedidoVenda.findUnique({ where: { id: nota.pedidoVendaId }, select: { cpfNota: true } }))?.cpfNota : null;
      const dest: DestSnapshot = {
        nome: c.razaoSocial, cpfCnpj: cpfNota ? somenteDigitos(cpfNota) : c.cpfCnpj ? somenteDigitos(c.cpfCnpj) : null, ie: c.ie ? somenteDigitos(c.ie) : null, indIE: c.indIE ?? 9, email: c.email ?? null,
        endereco: c.logradouro && c.cidade && c.estado ? { logradouro: c.logradouro, numero: c.numero || "SN", complemento: null, bairro: c.bairro || "", municipio: c.cidade, uf: c.estado, cep: somenteDigitos(c.cep), codigoMunicipioIBGE: ibge ?? "" } : null,
      };
      await db.notaFiscal.update({ where: { id: notaId }, data: { destSnapshot: dest as unknown as Prisma.InputJsonValue } });
    }
  }
  const prods = await db.item.findMany({ where: { id: { in: nota.itens.map((i) => i.itemId).filter((x): x is string => !!x) } }, select: { id: true, ncm: true, cest: true, gtin: true, origem: true } });
  for (const i of nota.itens) {
    const pr = prods.find((x) => x.id === i.itemId);
    if (pr) await db.notaFiscalItem.update({ where: { id: i.id }, data: { ncm: somenteDigitos(pr.ncm), cest: pr.cest ? somenteDigitos(pr.cest) : null, gtin: pr.gtin || "SEM GTIN", origem: pr.origem ?? 0 } });
  }
}

/** Transmite a nota (reserva número na 1ª vez; rejeitada reenvia com o MESMO número). */
export async function emitirNota(notaId: string, usuario: string) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { itens: { orderBy: { ordem: "asc" } } } });
  if (!nota) throw new EmissaoError("Nota não encontrada.");
  if (!["EM_DIGITACAO", "REJEITADA", "ERRO"].includes(nota.status)) throw new EmissaoError("Esta nota já foi transmitida.");
  const pend = pendenciasDaNota(nota);
  if (pend.length) throw new EmissaoError(`Corrija antes de emitir: ${pend.join(" ")}`);
  const { provider, credencial, empresaFiscal } = await getFiscalProvider(nota.empresaId);
  const ambiente = credencial.ambiente;

  // Número: reservado uma vez (rejeitada/erro reaproveita).
  let { serie, numero } = nota;
  if (numero <= 0 || nota.ambiente !== ambiente) {
    const s = await db.serieFiscal.findFirst({ where: { empresaId: nota.empresaId, modelo: "NFE", ambiente, ativo: true }, orderBy: { serie: "asc" } });
    if (!s) throw new FiscalConfigError(`Nenhuma série de NF-e ativa em ${ambiente.toLowerCase()} — cadastre em Fiscal → Séries Fiscais (ou na integração da empresa).`);
    serie = s.serie;
    numero = await db.$transaction((tx) => proximoNumeroFiscal(tx, { empresaId: nota.empresaId, modelo: "NFE", serie: s.serie, ambiente }));
  }
  await db.notaFiscal.update({ where: { id: notaId }, data: { serie, numero, ambiente, status: "ENVIANDO", dataEmissao: new Date(), codigoRejeicao: null, motivoRejeicao: null, atualizadoPor: usuario } });

  const dest = nota.destSnapshot as unknown as DestSnapshot;
  const payload: NfePayload = {
    serie, numero, naturezaOperacao: nota.naturezaOperacao, tipoOperacao: nota.tipoOperacao as 0 | 1, finalidade: nota.finalidade as 1 | 2 | 3 | 4,
    dataEmissao: new Date().toISOString(), consumidorFinal: dest.indIE !== 1, presencial: false, crt: empresaFiscal.crt,
    destinatario: { cpfCnpj: dest.cpfCnpj, nome: dest.nome, ie: dest.ie, indIE: dest.indIE, email: dest.email, endereco: dest.endereco },
    itens: nota.itens.map((i) => {
      const t = (i.tributosJson ?? {}) as { aliqPis?: number | null; aliqCofins?: number | null };
      return {
        ordem: i.ordem, codigo: i.codigo, descricao: i.descricao, ncm: i.ncm, cest: i.cest, gtin: i.gtin, cfop: i.cfop, unidade: i.unidade,
        quantidade: num(i.quantidade), vUnitario: num(i.vUnitario), vDesconto: num(i.vDesconto), vTotal: num(i.vTotal), origem: i.origem,
        cstIcms: i.cstIcms, aliqIcms: i.aliqIcms != null ? num(i.aliqIcms) : null, vBcIcms: i.vBcIcms != null ? num(i.vBcIcms) : null, vIcms: i.vIcms != null ? num(i.vIcms) : null,
        cstIpi: i.cstIpi, vIpi: i.vIpi != null ? num(i.vIpi) : null, cstPis: i.cstPis, aliqPis: t.aliqPis ?? null, vPis: i.vPis != null ? num(i.vPis) : null,
        cstCofins: i.cstCofins, aliqCofins: t.aliqCofins ?? null, vCofins: i.vCofins != null ? num(i.vCofins) : null, cClassTrib: i.cClassTrib,
      };
    }),
    totais: {
      vProdutos: num(nota.vProdutos), vDesconto: num(nota.vDesconto), vFrete: num(nota.vFrete), vSeguro: num(nota.vSeguro), vOutro: num(nota.vOutro),
      vBcIcms: num(nota.vBcIcms), vIcms: num(nota.vIcms), vIcmsSt: num(nota.vIcmsSt), vIpi: num(nota.vIpi), vPis: num(nota.vPis), vCofins: num(nota.vCofins), vTotal: num(nota.vTotal),
    },
    modalidadeFrete: num(nota.vFrete) > 0 ? 0 : 9,
    chaveReferenciada: nota.chaveReferenciada, observacoes: nota.observacoes,
  };
  let res: ResultadoEmissao;
  try { res = await provider.emitirNfe(credencial, nota.id, payload); }
  catch (e) { res = { situacao: "ERRO", mensagem: e instanceof Error ? e.message : String(e) }; }
  await aplicarResultado(notaId, res);
  return db.notaFiscal.findUnique({ where: { id: notaId } });
}

/** Grava o resultado do provedor; autorizada → baixa XML/DANFE para o blob. */
export async function aplicarResultado(notaId: string, res: ResultadoEmissao) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId } });
  if (!nota) return;
  switch (res.situacao) {
    case "PROCESSANDO":
      await db.notaFiscal.update({ where: { id: notaId }, data: { status: "ENVIANDO", provedorRef: nota.id } });
      return;
    case "REJEITADA":
    case "DENEGADA":
    case "ERRO":
      await db.notaFiscal.update({
        where: { id: notaId },
        data: { status: res.situacao, codigoRejeicao: "codigo" in res ? res.codigo ?? null : null, motivoRejeicao: res.mensagem },
      });
      return;
    case "CANCELADA":
      await db.notaFiscal.update({ where: { id: notaId }, data: { status: "CANCELADA" } });
      return;
    case "AUTORIZADA": {
      const data: Prisma.NotaFiscalUpdateInput = {
        status: "AUTORIZADA", chave: res.chave || null, protocolo: res.protocolo || null, dataAutorizacao: nota.dataAutorizacao ?? new Date(),
        codigoRejeicao: null, motivoRejeicao: null, provedorRef: nota.id,
        ...(res.numero ? { numero: res.numero } : {}), ...(res.serie ? { serie: res.serie } : {}),
      };
      if (!nota.xmlUrl || !nota.danfeUrl) {
        const { provider, credencial } = await getFiscalProvider(nota.empresaId);
        const base = `fiscal/saida/${nota.empresaId}/${res.chave || nota.id}`;
        if (!nota.xmlUrl && res.xmlPath) data.xmlUrl = (await uploadBlob(`${base}.xml`, await provider.baixarArquivo(credencial, res.xmlPath), "application/xml").catch(() => null))?.url ?? null;
        if (!nota.danfeUrl && res.danfePath) data.danfeUrl = (await uploadBlob(`${base}.pdf`, await provider.baixarArquivo(credencial, res.danfePath), "application/pdf").catch(() => null))?.url ?? null;
      }
      await db.notaFiscal.update({ where: { id: notaId }, data });
      return;
    }
  }
}

/** Consulta a situação no provedor (botão "Atualizar" e cron). */
export async function atualizarSituacao(notaId: string) {
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId } });
  if (!nota) throw new EmissaoError("Nota não encontrada.");
  if (nota.status === "EM_DIGITACAO") return nota;
  const { provider, credencial } = await getFiscalProvider(nota.empresaId);
  const res = await provider.consultar(credencial, nota.id);
  if (!(res.situacao === "ERRO" && /não encontrada/i.test(res.mensagem))) await aplicarResultado(notaId, res);
  return db.notaFiscal.findUnique({ where: { id: notaId } });
}

/** Pendentes de retorno (cron): ENVIANDO há mais de 1 min, e autorizadas sem arquivo. */
export async function atualizarPendentes(limite = 30) {
  const pend = await db.notaFiscal.findMany({
    where: { OR: [{ status: "ENVIANDO", updatedAt: { lt: new Date(Date.now() - 60_000) } }, { status: "AUTORIZADA", OR: [{ xmlUrl: null }, { danfeUrl: null }] }] },
    select: { id: true }, take: limite,
  });
  let n = 0;
  for (const p of pend) { await atualizarSituacao(p.id).then(() => n++).catch(() => {}); }
  return n;
}

/** Algum material do pedido saiu do pátio (entrega na rua ou feita, ou retirada). */
export async function materialSaiu(pedidoVendaId: string): Promise<boolean> {
  return (await db.minuta.count({ where: { pedidoVendaId, status: { in: ["SAIU_PARA_ENTREGA", "ENTREGUE"] } } })) > 0;
}

export async function cancelarNota(notaId: string, justificativa: string, usuario: string) {
  if (justificativa.trim().length < 15) throw new EmissaoError("Justificativa precisa de no mínimo 15 caracteres.");
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId } });
  if (!nota || nota.status !== "AUTORIZADA") throw new EmissaoError("Só nota autorizada pode ser cancelada.");
  if (nota.dataAutorizacao && Date.now() - nota.dataAutorizacao.getTime() > 24 * 3600_000) {
    throw new EmissaoError("Passou o prazo de 24 h para cancelar — emita uma nota de devolução/entrada.");
  }
  // A SEFAZ só cancela nota de mercadoria que ainda não circulou.
  if (nota.pedidoVendaId && (await materialSaiu(nota.pedidoVendaId))) {
    throw new EmissaoError("O material desta nota já saiu: ela não pode ser cancelada. Registre a devolução.");
  }
  const { provider, credencial } = await getFiscalProvider(nota.empresaId);
  const ev = await provider.cancelar(credencial, nota.id, justificativa.trim());
  await db.notaFiscalEvento.create({ data: { notaFiscalId: notaId, tipo: "CANCELAMENTO", status: ev.status, justificativa: justificativa.trim(), protocolo: ev.protocolo ?? null, criadoPor: usuario } });
  if (ev.status !== "REGISTRADO") throw new EmissaoError(ev.mensagem ?? "A SEFAZ não aceitou o cancelamento.");
  await db.notaFiscal.update({ where: { id: notaId }, data: { status: "CANCELADA", atualizadoPor: usuario } });
}

export async function cartaCorrecao(notaId: string, correcao: string, usuario: string) {
  if (correcao.trim().length < 15) throw new EmissaoError("A correção precisa de no mínimo 15 caracteres.");
  const nota = await db.notaFiscal.findUnique({ where: { id: notaId }, include: { eventos: { where: { tipo: "CARTA_CORRECAO" } } } });
  if (!nota || nota.status !== "AUTORIZADA") throw new EmissaoError("Carta de correção só em nota autorizada.");
  if (nota.eventos.length >= 20) throw new EmissaoError("Limite de 20 cartas de correção atingido.");
  const { provider, credencial } = await getFiscalProvider(nota.empresaId);
  const ev = await provider.cartaCorrecao(credencial, nota.id, correcao.trim());
  await db.notaFiscalEvento.create({ data: { notaFiscalId: notaId, tipo: "CARTA_CORRECAO", sequencia: nota.eventos.length + 1, status: ev.status, correcao: correcao.trim(), protocolo: ev.protocolo ?? null, criadoPor: usuario } });
  if (ev.status !== "REGISTRADO") throw new EmissaoError(ev.mensagem ?? "A SEFAZ não registrou a carta de correção.");
}
