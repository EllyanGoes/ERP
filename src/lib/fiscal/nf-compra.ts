// NF da compra — ponte entre o radar fiscal (DocumentoFiscalRecebido) e a
// compra (PedidoCompra + Documento de Entrada). Usada pela tela fiscal
// ("Vincular pedido") e pela página da compra ("Vincular NF"), para os dois
// caminhos gravarem a mesma coisa:
//  • a nota do radar fica VINCULADA ao pedido (pedidoCompraId);
//  • o pedido guarda a NF (nf*), com origem RADAR ou PAPEL;
//  • o DE do pedido recebe número/série/chave/emissão (sem DE, o pedido guarda
//    e a criação do DE herda — criarConferenciaDePedido / POST conferencias).
// Não mexe em valores, estoque nem financeiro do DE.
import { prismaSemEscopo as db } from "@/lib/prisma";
import { dadosDaChave } from "@/lib/fiscal/entrada";

const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Dígito verificador da chave de acesso (módulo 11, pesos 2..9 da direita p/ a esquerda). */
export function chaveNfeValida(chave: string): boolean {
  const c = digitos(chave);
  if (c.length !== 44) return false;
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) {
    soma += Number(c[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(c[43]);
}

export type DadosNf = {
  numero: string | null; serie: string | null; chave: string | null; dataEmissao: Date | null; valor: number | null;
};

/** Pedido + DE da compra, com o necessário para a regra de edição. */
export async function carregarPedidoNf(pedidoId: string) {
  return db.pedidoCompra.findUnique({
    where: { id: pedidoId },
    select: {
      id: true, empresaId: true, numero: true, status: true, fornecedorId: true,
      nfOrigem: true, nfChave: true, nfRecebidaId: true, nfAnexoUrl: true,
      conferencia: { select: { id: true, numero: true, status: true, numeroNF: true, serie: true, chaveNFe: true, dtEmissao: true } },
    },
  });
}

/**
 * Regra de edição (a mesma do PATCH do DE): DE concluído só ADMIN; compra
 * cancelada não recebe NF.
 */
export function bloqueioEdicaoNf(p: NonNullable<Awaited<ReturnType<typeof carregarPedidoNf>>>, isAdmin: boolean): string | null {
  if (p.status === "CANCELADO") return "Compra cancelada.";
  if (p.conferencia?.status === "CONCLUIDA" && !isAdmin) return "A entrada desta compra já foi concluída — só administradores alteram a NF.";
  return null;
}

/**
 * Grava a NF no pedido e no DE do pedido (se houver).
 * `sobrescreverDE`: true (vínculo pela compra, escolha explícita) substitui
 * número/série/chave/emissão do DE; false (vínculo pela tela fiscal) só
 * preenche o que estiver vazio — como era antes.
 */
async function gravarNfNoPedido(pedidoId: string, nf: DadosNf, extra: { origem: "RADAR" | "PAPEL"; recebidaId: string | null; anexoUrl?: string | null; anexoNome?: string | null; usuario: string | null }, sobrescreverDE: boolean) {
  await db.pedidoCompra.update({
    where: { id: pedidoId },
    data: {
      nfOrigem: extra.origem, nfNumero: nf.numero, nfSerie: nf.serie, nfChave: nf.chave, nfDataEmissao: nf.dataEmissao, nfValor: nf.valor,
      nfRecebidaId: extra.recebidaId, nfVinculadaEm: new Date(), nfVinculadaPor: extra.usuario,
      ...(extra.anexoUrl !== undefined ? { nfAnexoUrl: extra.anexoUrl, nfAnexoNome: extra.anexoNome ?? null } : {}),
    },
  });
  const de = await db.conferenciaCompra.findUnique({ where: { pedidoId }, select: { id: true, numeroNF: true, serie: true, chaveNFe: true, dtEmissao: true } });
  if (!de) return { deAtualizado: false };
  const data: Record<string, unknown> = {};
  const set = (campo: "numeroNF" | "serie" | "chaveNFe" | "dtEmissao", valor: unknown) => {
    if (valor == null || valor === "") return;
    if (sobrescreverDE || de[campo] == null || de[campo] === "") data[campo] = valor;
  };
  set("numeroNF", nf.numero); set("serie", nf.serie); set("chaveNFe", nf.chave); set("dtEmissao", nf.dataEmissao);
  if (Object.keys(data).length) await db.conferenciaCompra.update({ where: { id: de.id }, data });
  return { deAtualizado: Object.keys(data).length > 0 };
}

/** Liga uma nota do radar fiscal a um pedido (tela fiscal ou página da compra). */
export async function vincularNotaRadar(opts: { empresaId: string; notaId: string; pedidoId: string; usuario: string | null; sobrescreverDE: boolean }) {
  const nota = await db.documentoFiscalRecebido.findFirst({
    where: { id: opts.notaId, empresaId: opts.empresaId },
    select: { id: true, chave: true, dataEmissao: true, valorTotal: true, pedidoCompraId: true },
  });
  if (!nota) throw new Error("Nota não encontrada no radar fiscal desta empresa.");
  const dc = dadosDaChave(nota.chave);
  // Nota que estava em OUTRO pedido: limpa a NF de lá (se era esta).
  if (nota.pedidoCompraId && nota.pedidoCompraId !== opts.pedidoId) {
    await db.pedidoCompra.updateMany({ where: { id: nota.pedidoCompraId, nfRecebidaId: nota.id }, data: limparNfPedido() });
  }
  await db.documentoFiscalRecebido.update({ where: { id: nota.id }, data: { pedidoCompraId: opts.pedidoId, statusVinculo: "VINCULADA", atualizadoPor: opts.usuario } });
  return gravarNfNoPedido(opts.pedidoId, {
    numero: dc?.numero ?? null, serie: dc?.serie ?? null, chave: nota.chave, dataEmissao: nota.dataEmissao,
    valor: nota.valorTotal != null ? Number(nota.valorTotal) : null,
  }, { origem: "RADAR", recebidaId: nota.id, usuario: opts.usuario }, opts.sobrescreverDE);
}

/**
 * NF recebida em papel. Com chave que existe no radar fiscal, liga as duas
 * (origem continua PAPEL — foi quem informou — mas a nota do radar fica vinculada).
 */
export async function vincularNfPapel(opts: { empresaId: string; pedidoId: string; nf: DadosNf; anexo?: { url: string; nome: string }; usuario: string | null }) {
  let recebidaId: string | null = null;
  if (opts.nf.chave) {
    const nota = await db.documentoFiscalRecebido.findUnique({ where: { empresaId_chave: { empresaId: opts.empresaId, chave: opts.nf.chave } }, select: { id: true, pedidoCompraId: true } });
    if (nota) {
      recebidaId = nota.id;
      if (nota.pedidoCompraId && nota.pedidoCompraId !== opts.pedidoId) {
        await db.pedidoCompra.updateMany({ where: { id: nota.pedidoCompraId, nfRecebidaId: nota.id }, data: limparNfPedido() });
      }
      await db.documentoFiscalRecebido.update({ where: { id: nota.id }, data: { pedidoCompraId: opts.pedidoId, statusVinculo: "VINCULADA", atualizadoPor: opts.usuario } });
    }
  }
  const r = await gravarNfNoPedido(opts.pedidoId, opts.nf, { origem: "PAPEL", recebidaId, ...(opts.anexo ? { anexoUrl: opts.anexo.url, anexoNome: opts.anexo.nome } : {}), usuario: opts.usuario }, true);
  return { ...r, ligadaAoRadar: !!recebidaId };
}

function limparNfPedido() {
  return {
    nfOrigem: null, nfNumero: null, nfSerie: null, nfChave: null, nfDataEmissao: null, nfValor: null,
    nfAnexoUrl: null, nfAnexoNome: null, nfRecebidaId: null, nfVinculadaEm: null, nfVinculadaPor: null,
  };
}

/**
 * Desfaz o vínculo da NF com o pedido: limpa a NF do pedido, devolve a(s)
 * nota(s) do radar para "sem vínculo" e tira do DE o que veio desta NF (para o
 * vínculo automático não religar pela chave). Devolve a URL do anexo (se houver)
 * para quem chamou decidir apagar.
 */
export async function desvincularNfDoPedido(opts: { pedidoId: string; usuario: string | null }) {
  const p = await db.pedidoCompra.findUnique({ where: { id: opts.pedidoId }, select: { id: true, nfChave: true, nfNumero: true, nfAnexoUrl: true } });
  if (!p) throw new Error("Pedido não encontrado.");
  const notas = await db.documentoFiscalRecebido.findMany({ where: { pedidoCompraId: p.id }, select: { id: true, chave: true } });
  const chaves = new Set([p.nfChave, ...notas.map((n) => n.chave)].filter((c): c is string => !!c));
  if (notas.length) await db.documentoFiscalRecebido.updateMany({ where: { id: { in: notas.map((n) => n.id) } }, data: { pedidoCompraId: null, statusVinculo: "NOVA", atualizadoPor: opts.usuario } });
  const de = await db.conferenciaCompra.findUnique({ where: { pedidoId: p.id }, select: { id: true, chaveNFe: true, numeroNF: true } });
  if (de) {
    const data: Record<string, null> = {};
    if (de.chaveNFe && chaves.has(de.chaveNFe)) data.chaveNFe = null;
    const numeros = new Set([p.nfNumero, ...Array.from(chaves).map((c) => dadosDaChave(c)?.numero)].filter(Boolean).map((x) => digitos(x).replace(/^0+/, "")));
    if (de.numeroNF && numeros.has(digitos(de.numeroNF).replace(/^0+/, ""))) { data.numeroNF = null; data.serie = null; data.dtEmissao = null; }
    if (Object.keys(data).length) await db.conferenciaCompra.update({ where: { id: de.id }, data });
  }
  await db.pedidoCompra.update({ where: { id: p.id }, data: limparNfPedido() });
  return { anexoUrl: p.nfAnexoUrl };
}

/** Desvínculo feito pela tela fiscal (só esta nota). */
export async function desvincularNotaRadar(opts: { empresaId: string; notaId: string; usuario: string | null }) {
  const nota = await db.documentoFiscalRecebido.findFirst({ where: { id: opts.notaId, empresaId: opts.empresaId }, select: { id: true, pedidoCompraId: true } });
  if (!nota) throw new Error("Nota não encontrada.");
  if (nota.pedidoCompraId) {
    const p = await db.pedidoCompra.findUnique({ where: { id: nota.pedidoCompraId }, select: { nfRecebidaId: true, nfOrigem: true } });
    // NF da compra era esta nota do radar → desfaz tudo (pedido + DE).
    if (p?.nfRecebidaId === nota.id && p.nfOrigem === "RADAR") return desvincularNfDoPedido({ pedidoId: nota.pedidoCompraId, usuario: opts.usuario });
    if (p?.nfRecebidaId === nota.id) await db.pedidoCompra.update({ where: { id: nota.pedidoCompraId }, data: { nfRecebidaId: null } });
  }
  await db.documentoFiscalRecebido.update({ where: { id: nota.id }, data: { pedidoCompraId: null, statusVinculo: "NOVA", atualizadoPor: opts.usuario } });
  return { anexoUrl: null };
}
