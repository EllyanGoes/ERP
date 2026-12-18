// Contas e conferência do recebimento feito no aparelho (sem internet). O
// servidor valida tudo de novo em POST /api/pedidos-venda/[id]/balcao.
import { round2 } from "./calculo";
import type { PdvCaixa, PdvPedidoLocal, PdvRecebimento, PdvRecebimentoLocal, PdvSaida } from "./tipos";

export type LinhaReceber = { forma: string; valor: number; contaBancariaId: string; maquinetaId: string };

const tipoDe = (forma: string, cx: PdvCaixa) => cx.formas.find((f) => f.nome === forma)?.tipo ?? "OUTROS";
export const ehDinheiro = (forma: string, cx: PdvCaixa) => tipoDe(forma, cx) === "DINHEIRO";
export const ehCartao = (forma: string, cx: PdvCaixa) => ["CARTAO_CREDITO", "CARTAO_DEBITO"].includes(tipoDe(forma, cx));

/** Maquinetas com taxa cadastrada para a forma (crédito ou débito). */
export const maquinetasDa = (forma: string, cx: PdvCaixa) => cx.maquinetas.filter((m) => m.tipos.includes(tipoDe(forma, cx)));

/** Contas que podem receber a forma: eletrônica não cai no caixa em dinheiro. */
export function contasDa(forma: string, cx: PdvCaixa) {
  if (ehDinheiro(forma, cx)) return cx.contas.filter((c) => c.tipo === "CAIXA");
  // Pix e transferência entram em qualquer conta que não seja a gaveta —
  // inclusive a da maquininha (tipo CARTAO), que é onde muita loja recebe o Pix.
  const bancos = cx.contas.filter((c) => c.tipo !== "CAIXA");
  return bancos.length ? bancos : cx.contas;
}

export function conferir(linhas: LinhaReceber[], total: number, cx: PdvCaixa): { erro: string; falta: number; troco: number } {
  const pago = round2(linhas.reduce((s, l) => s + l.valor, 0));
  const falta = Math.max(0, round2(total - pago));
  const troco = Math.max(0, round2(pago - total));
  const dinheiro = round2(linhas.filter((l) => ehDinheiro(l.forma, cx)).reduce((s, l) => s + l.valor, 0));
  const semDestino = linhas.find((l) => l.valor > 0 && (ehCartao(l.forma, cx) ? !l.maquinetaId : !l.contaBancariaId));
  const erro =
    linhas.some((l) => !l.forma) ? "Escolha a forma de pagamento." :
    linhas.some((l) => l.valor <= 0) ? "Informe o valor de cada forma." :
    semDestino ? (ehCartao(semDestino.forma, cx)
      ? (maquinetasDa(semDestino.forma, cx).length ? `Escolha a maquineta de ${semDestino.forma}.` : `Não há maquineta com taxa cadastrada para ${semDestino.forma}. O gerente cadastra em Financeiro, Cartões.`)
      : `Escolha a conta que recebeu ${semDestino.forma}.`) :
    falta > 0 ? "O valor recebido não cobre o total." :
    troco > dinheiro ? "Só dinheiro pode ter troco. Confira os valores." : "";
  return { erro, falta, troco };
}

/** Recebido neste aparelho num dia, por forma, já sem o troco: vendas daqui e pedidos da fila. */
export function resumoDoDia(
  pedidos: PdvPedidoLocal[], dia: string, diaDe: (iso: string) => string, recebimentos: PdvRecebimentoLocal[] = [],
): { forma: string; valor: number }[] {
  const soma = new Map<string, number>();
  const pagos = [
    ...pedidos.map((p) => ({ r: p.envio.recebimento, aPagar: round2(p.total - p.envio.credito) })),
    ...recebimentos.map((x) => ({ r: x.recebimento, aPagar: round2(x.pedido.total - x.credito) })),
  ];
  for (const { r, aPagar } of pagos) {
    if (!r || diaDe(r.recebidoEm) !== dia) continue;
    for (const x of r.pagamentos) soma.set(x.forma, round2((soma.get(x.forma) ?? 0) + x.valor));
    const forma = r.pagamentos.find((x) => x.troco)?.forma;
    if (forma) soma.set(forma, round2((soma.get(forma) ?? 0) - trocoDe(r, aPagar)));
  }
  return Array.from(soma, ([forma, valor]) => ({ forma, valor })).sort((x, y) => x.forma.localeCompare(y.forma));
}

export const trocoDe = (r: PdvRecebimento, aPagar: number) => Math.max(0, round2(r.pagamentos.reduce((s, x) => s + x.valor, 0) - aPagar));

/** Como o item sai; pedido antigo (sem `saida`) usa a entrega do pedido inteiro. */
export const saidaDe = (i: { saida?: PdvSaida }, entrega: "RETIRADA" | "ENTREGA"): PdvSaida => i.saida ?? (entrega === "ENTREGA" ? "ENTREGA" : "AGORA");
/** O cliente levou tudo ao pagar: não sobra nada para a Expedição. */
export const levaTudo = (p: { entrega: "RETIRADA" | "ENTREGA"; itens: { saida?: PdvSaida }[] }) => p.itens.every((i) => saidaDe(i, p.entrega) === "AGORA");

export type SaidaDeOutro = { entrega: "RETIRADA" | "ENTREGA"; itens: { itemId: string; quantidade: number; saida?: PdvSaida }[]; situacao: string; enviadoEm?: string };

/**
 * O que já saiu da loja por este aparelho (e pelos `outros` da rede) e o saldo guardado ainda não mostra:
 * retiradas recebidas que não foram enviadas, ou foram depois da atualização.
 */
export function saidasNaoRefletidas(pedidos: PdvPedidoLocal[], atualizadoEm: string, recebimentos: PdvRecebimentoLocal[] = [],
  outros: SaidaDeOutro[] = []): Map<string, number> {
  const m = new Map<string, number>();
  const refletida = (x: { situacao: string; enviadoEm?: string }) => x.situacao === "ENVIADO" && (x.enviadoEm ?? "") <= atualizadoEm;
  const somar = (p: { entrega: "RETIRADA" | "ENTREGA"; itens: { itemId: string; quantidade: number; saida?: PdvSaida }[] }) => {
    for (const i of p.itens) if (saidaDe(i, p.entrega) === "AGORA") m.set(i.itemId, (m.get(i.itemId) ?? 0) + i.quantidade);
  };
  // Recebido no balcão ou faturado a prazo: o "Leva agora" sai junto nos dois.
  const saiu = (e: PdvPedidoLocal["envio"]) => !!e.recebimento || (e.prazo && e.faturar !== false);
  for (const p of pedidos) if (saiu(p.envio) && !refletida(p)) somar(p.envio);
  for (const r of recebimentos) if (!refletida(r)) somar(r.pedido);
  for (const o of outros) if (!refletida(o)) somar(o);
  return m;
}
