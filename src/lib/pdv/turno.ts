// Contas do caixa (abertura, sangria, suprimento, fechamento). Puras: o aparelho
// fecha o caixa sem internet.
import { round2 } from "./calculo";
import type { PdvTurnoLocal, TurnoEntrada } from "./tipos";

const soma = (xs: { valor: number }[]) => round2(xs.reduce((s, x) => s + x.valor, 0));

/** O que entrou de cada forma numa venda, já sem o troco (que sai do dinheiro). */
export function entradasDaVenda(
  ref: string, pagamentos: { forma: string; valor: number }[], aPagar: number, ehDinheiro: (forma: string) => boolean,
): TurnoEntrada[] {
  let troco = Math.max(0, round2(soma(pagamentos) - aPagar));
  return pagamentos.map((p) => {
    const dinheiro = ehDinheiro(p.forma);
    const volta = dinheiro ? Math.min(troco, p.valor) : 0;
    troco = round2(troco - volta);
    return { ref, forma: p.forma, dinheiro, valor: round2(p.valor - volta) };
  }).filter((e) => e.valor > 0);
}

export function totaisDoTurno(t: Pick<PdvTurnoLocal, "inicial" | "entradas" | "movimentos">) {
  const porForma = new Map<string, number>();
  for (const e of t.entradas) porForma.set(e.forma, round2((porForma.get(e.forma) ?? 0) + e.valor));
  const dinheiro = soma(t.entradas.filter((e) => e.dinheiro));
  const suprimentos = soma(t.movimentos.filter((m) => m.tipo === "SUPRIMENTO"));
  const sangrias = soma(t.movimentos.filter((m) => m.tipo === "SANGRIA"));
  return {
    dinheiro, suprimentos, sangrias,
    formas: Array.from(porForma, ([forma, valor]) => ({ forma, valor })).sort((a, b) => a.forma.localeCompare(b.forma)),
    /** Quanto deveria haver na gaveta. */
    esperado: round2(t.inicial + dinheiro + suprimentos - sangrias),
  };
}
