// O que os aparelhos trocam pela rede da loja (central/) e como isso se junta ao
// que cada um já tem. Puro, para dar para testar; a conexão fica em rede.ts.
import { diaSP, FORMA_CREDITO, round2 } from "./calculo";
import { ehDinheiro, levaTudo, type SaidaDeOutro } from "./recebimento";
import { entradasDaVenda } from "./turno";
import type { PdvClienteNovo, PdvDados, PdvOrigemRede, PdvPedidoFila, PdvPedidoHist, PdvPedidoLocal, PdvRecebimentoLocal, PdvSaida } from "./tipos";

/** `p:<número>`: pedido feito num aparelho. */
export type PedidoRede = PdvOrigemRede & {
  tipo: "pedido"; terminalId: string; aparelho: string; print: PdvPedidoLocal["print"]; clienteNome: string; total: number;
  situacao: PdvPedidoLocal["situacao"]; numeroErp: string | null; enviadoEm: string | null;
};
/** `r:<chave>`: pagamento de um pedido da fila, para ninguém cobrar de novo. */
export type PagoRede = {
  tipo: "pago"; terminalId: string; aparelho: string; chave: string; recebidoEm: string; enviadoEm: string | null;
  entrega: "RETIRADA" | "ENTREGA"; itens: { itemId: string; quantidade: number; saida?: PdvSaida }[]; pagos: [forma: string, valor: number][];
};
export type ItemRede = PedidoRede | PagoRede;
export type RedeDaLoja = { pedidos: PedidoRede[]; pagos: Map<string, PagoRede> };
export const REDE_VAZIA: RedeDaLoja = { pedidos: [], pagos: new Map() };

/** O mesmo pedido tem um id em cada lugar; o número do balcão é um só. */
export const chaveDoPedido = (p: { id: string; pdvNumero: string | null }) => p.pdvNumero ?? p.id;
export const chaveDoRecebimento = (r: PdvRecebimentoLocal) => chaveDoPedido({ id: r.pedidoId, pdvNumero: r.pedido.pdvNumero });

const COMPARTILHAR_MS = 2 * 86_400_000; // a central guarda 3 dias

/** O que este aparelho deve manter na central: pendentes e os dos últimos 2 dias. */
export function itensDoAparelho(dados: PdvDados, pedidos: PdvPedidoLocal[], recebimentos: PdvRecebimentoLocal[], clientesNovos: PdvClienteNovo[]): Map<string, ItemRede> {
  const desde = new Date(Date.now() - COMPARTILHAR_MS).toISOString();
  const { id: terminalId, nome: aparelho } = dados.terminal;
  const m = new Map<string, ItemRede>();
  for (const p of pedidos) {
    if (p.situacao === "ENVIADO" && p.envio.vendidoEm < desde) continue;
    m.set(`p:${p.envio.numero}`, {
      tipo: "pedido", terminalId, aparelho, envio: p.envio, print: p.print, clienteNome: p.clienteNome, total: p.total, situacao: p.situacao,
      numeroErp: p.numeroErp ?? null, enviadoEm: p.enviadoEm ?? null, clienteNovo: clientesNovos.find((c) => c.id === p.envio.clienteId)?.dados ?? null,
      emitidoPor: p.emitidoPor ?? null,
    });
  }
  for (const r of recebimentos) {
    if (r.situacao === "ENVIADO" && r.recebimento.recebidoEm < desde) continue;
    m.set(`r:${chaveDoRecebimento(r)}`, {
      tipo: "pago", terminalId, aparelho, chave: r.chave, recebidoEm: r.recebimento.recebidoEm, enviadoEm: r.enviadoEm ?? null,
      entrega: r.pedido.entrega, itens: r.pedido.itens.map((i) => ({ itemId: i.itemId, quantidade: i.quantidade, saida: i.saida })),
      pagos: pagosDe(dados, r.chave, r.recebimento.pagamentos, round2(r.pedido.total - r.credito), r.credito),
    });
  }
  return m;
}

/** Entradas por forma, já sem o troco, com o crédito do cliente na frente. */
export function pagosDe(dados: PdvDados, chave: string, pagamentos: { forma: string; valor: number }[], aPagar: number, credito: number): [string, number][] {
  const { caixa } = dados;
  return [
    ...(credito > 0 ? [[FORMA_CREDITO, credito] as [string, number]] : []),
    ...entradasDaVenda(chave, pagamentos, aPagar, (f) => (caixa ? ehDinheiro(f, caixa) : /dinheiro/i.test(f))).map((e) => [e.forma, e.valor] as [string, number]),
  ];
}

export function naFila(p: Pick<PedidoRede, "envio" | "print" | "clienteNome" | "total" | "numeroErp">, feitoEm?: string): PdvPedidoFila {
  const { envio, print } = p;
  return {
    id: `rede:${envio.numero}`, numero: p.numeroErp ?? envio.numero, pdvNumero: envio.numero, emitidoEm: envio.vendidoEm, clienteId: envio.clienteId, frete: envio.frete, cpfNota: envio.cpfNota, clienteNome: p.clienteNome, total: p.total,
    credito: envio.credito, forma: envio.forma, condicao: print.condicaoPagamento ?? null, prazo: envio.prazo, entrega: envio.entrega, observacoes: envio.observacoes, conferir: false, feitoEm,
    itens: print.itens.map((i, n) => ({
      itemId: envio.itens[n].itemId, codigo: i.codigo, descricao: i.descricao, un: i.un, quantidade: envio.itens[n].quantidade, precoUnitario: i.precoUnitario,
      valorDesconto: i.valorDesconto, valorTotal: i.valorTotal, saida: envio.itens[n].saida,
    })),
  };
}

const FOLGA_MS = 10 * 60_000; // relógios dos computadores diferentes
export type NaFila = { pedido: PdvPedidoFila; origem?: PdvOrigemRede };

/**
 * A fila do caixa: a do ERP, mais os pedidos feitos aqui e nos outros aparelhos
 * que ela ainda não mostra, menos os que alguém já recebeu. `filaEm` é de
 * quando é a fila do ERP: pedido enviado depois disso ainda não está nela.
 */
export function juntarFila(a: {
  fila: PdvPedidoFila[]; filaEm: string; guardada: boolean; terminalId: string; aqui: PdvPedidoLocal[]; clientesNovos: PdvClienteNovo[]; recebimentos: PdvRecebimentoLocal[]; rede: RedeDaLoja;
}): NaFila[] {
  const recebidosAqui = new Set(a.recebimentos.map(chaveDoRecebimento));
  const pago = (p: PdvPedidoFila) => recebidosAqui.has(chaveDoPedido(p)) || (!p.conferir && a.rede.pagos.has(chaveDoPedido(p)));
  const lista: NaFila[] = a.fila.map((pedido) => ({ pedido }));
  const tem = new Set(a.fila.map(chaveDoPedido));
  const corte = new Date(Date.parse(a.filaEm) - (a.guardada ? FOLGA_MS : 0)).toISOString();
  const falta = (p: { envio: PedidoRede["envio"]; situacao: string; enviadoEm?: string | null }) =>
    !p.envio.recebimento && !(p.envio.prazo && p.envio.faturar !== false) && !tem.has(p.envio.numero) && (p.situacao === "PENDENTE" || (p.situacao === "ENVIADO" && (p.enviadoEm ?? "") > corte));
  for (const p of a.aqui) {
    if (!falta(p)) continue;
    tem.add(p.envio.numero);
    lista.push({
      pedido: naFila({ ...p, numeroErp: p.numeroErp ?? null }),
      origem: { envio: p.envio, clienteNovo: a.clientesNovos.find((c) => c.id === p.envio.clienteId)?.dados ?? null, emitidoPor: p.emitidoPor ?? null },
    });
  }
  for (const p of a.rede.pedidos) {
    if (p.terminalId === a.terminalId || !falta(p)) continue;
    tem.add(p.envio.numero);
    lista.push({ pedido: naFila(p, p.aparelho), origem: { envio: p.envio, clienteNovo: p.clienteNovo, emitidoPor: p.emitidoPor } });
  }
  return lista.filter((x) => !pago(x.pedido)).sort((x, y) => y.pedido.emitidoEm.localeCompare(x.pedido.emitidoEm));
}

/** O que saiu pelos outros aparelhos, para descontar do estoque guardado. */
export function saidasDaRede(rede: RedeDaLoja, terminalId: string): SaidaDeOutro[] {
  return [
    ...rede.pedidos.filter((p) => p.envio.recebimento).map((p) => ({ ...p, itens: p.envio.itens, entrega: p.envio.entrega })),
    ...Array.from(rede.pagos.values()),
  ].filter((x) => x.terminalId !== terminalId)
    .map((x) => ({ itens: x.itens, entrega: x.entrega, situacao: x.enviadoEm ? "ENVIADO" : "PENDENTE", enviadoEm: x.enviadoEm ?? undefined }));
}

/** Pedido de outro aparelho no formato das telas (Da loja no dia, Resumo). */
export function histDaRede(p: PedidoRede, dados: PdvDados): PdvPedidoHist {
  const { envio } = p, rec = envio.recebimento;
  return {
    id: `rede:${envio.numero}`, numero: p.numeroErp ?? envio.numero, pdvNumero: envio.numero, dia: diaSP(new Date(envio.vendidoEm)), hora: envio.vendidoEm, total: p.total,
    clienteId: envio.clienteId, cliente: p.clienteNome, forma: p.print.formaPagamento, vendedor: p.emitidoPor?.nome ?? null,
    entrega: envio.entrega === "RETIRADA" ? "Retirada" : "Entregar", entregue: !!rec && levaTudo(envio),
    situacao: p.situacao === "ERRO" ? "CONFERIR" : rec ? "RECEBIDO" : envio.prazo ? "A_PRAZO" : "A_RECEBER", whatsapp: !!envio.waConversaId, balcao: true, pdv: true,
    pagoDia: rec ? diaSP(new Date(rec.recebidoEm)) : null, pagos: rec ? pagosDe(dados, envio.chave, rec.pagamentos, round2(p.total - envio.credito), envio.credito) : [],
    itens: envio.itens.map((i, n) => [i.itemId, i.quantidade, p.print.itens[n]?.valorTotal ?? 0]),
  };
}
