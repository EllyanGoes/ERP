// Contas do PDV usadas no aparelho (offline) E no servidor: a mesma função nos
// dois lados garante que o total do comprovante é o total do pedido no ERP.
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type LinhaCalculo = { quantidade: number; precoUnitario: number; descontoPct: number };

export function calcularLinha(l: LinhaCalculo): { valorDesconto: number; valorTotal: number } {
  const bruto = round2(l.quantidade * l.precoUnitario);
  const valorDesconto = round2((bruto * l.descontoPct) / 100);
  return { valorDesconto, valorTotal: Math.max(0, round2(bruto - valorDesconto)) };
}

export const totalDasLinhas = (linhas: LinhaCalculo[]) =>
  round2(linhas.reduce((s, l) => s + calcularLinha(l).valorTotal, 0));

/** Número provisório do pedido no aparelho: B<terminal>-<sequência>. */
export const numeroBalcao = (terminal: number, seq: number) => `B${terminal}-${String(seq).padStart(4, "0")}`;

/** "YYYY-MM-DD" do instante em horário de Brasília (padrão das datas do ERP). */
export const diaSP = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);

/** Nome do crédito do cliente entre as formas de pagamento do pedido. */
export const FORMA_CREDITO = "Crédito do cliente";

export type LinhaComDesconto = { descontoPdv: number; valorDesconto: number; descontoPct: number; valorTotal: number };

/**
 * Divide o desconto do pedido entre as linhas, proporcional ao valor de cada
 * uma, fechando os centavos. Fica na linha (e não no total do pedido) porque a
 * receita, a devolução e os relatórios do ERP leem o valor por item.
 * `valorTotal` de entrada = linha sem o desconto do PDV.
 */
export function ratearDesconto(linhas: { valorDesconto: number; valorTotal: number }[], desconto: number): LinhaComDesconto[] {
  const base = round2(linhas.reduce((s, l) => s + l.valorTotal, 0));
  const alvo = Math.min(Math.max(0, round2(desconto)), base);
  let acumulado = 0, dado = 0;
  return linhas.map((l) => {
    acumulado += l.valorTotal;
    const ate = base > 0 ? round2((alvo * acumulado) / base) : 0;
    const descontoPdv = round2(ate - dado);
    dado = ate;
    const valorDesconto = round2(l.valorDesconto + descontoPdv);
    const valorTotal = round2(l.valorTotal - descontoPdv);
    const bruto = valorDesconto + valorTotal;
    return { descontoPdv, valorDesconto, valorTotal, descontoPct: bruto > 0 ? Math.round((valorDesconto / bruto) * 1e6) / 1e4 : 0 };
  });
}

/** Maior desconto em R$ que o limite (%) permite sobre o subtotal. */
export const descontoMaximo = (subtotal: number, limitePct: number) => round2((subtotal * limitePct) / 100);

/** Desconto dado só num produto, em R$ sobre o total da linha. */
export function descontarItem<T extends { valorDesconto: number; valorTotal: number }>(linha: T, desconto: number): { valorDesconto: number; valorTotal: number } {
  const d = Math.min(Math.max(0, round2(desconto)), linha.valorTotal);
  return { valorDesconto: round2(linha.valorDesconto + d), valorTotal: round2(linha.valorTotal - d) };
}

/**
 * Confere os descontos contra o limite. Vale nos dois níveis: nenhum produto
 * passa do limite sozinho, nem a soma (produtos + pedido) passa no total.
 * Devolve a posição do primeiro item fora, "pedido", ou null se está tudo certo.
 */
export function foraDoLimite(itens: { valorTotal: number; desconto: number }[], descontoPedido: number, limitePct: number): number | "pedido" | null {
  const i = itens.findIndex((x) => x.desconto > descontoMaximo(x.valorTotal, limitePct) + 0.001);
  if (i >= 0) return i;
  const subtotal = round2(itens.reduce((s, x) => s + x.valorTotal, 0));
  const soma = round2(descontoPedido + itens.reduce((s, x) => s + x.desconto, 0));
  return soma > descontoMaximo(subtotal, limitePct) + 0.001 ? "pedido" : null;
}
