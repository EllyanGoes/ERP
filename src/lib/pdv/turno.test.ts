// Testes do caixa. Rode como calculo.test.ts.
import assert from "node:assert/strict";
import { entradasDaVenda, totaisDoTurno } from "./turno";

const din = (f: string) => f === "Dinheiro";
const e = (pags: [string, number][], aPagar: number) => entradasDaVenda("x", pags.map(([forma, valor]) => ({ forma, valor })), aPagar, din).map((x) => [x.forma, x.valor, x.dinheiro]);

assert.deepEqual(e([["Dinheiro", 500]], 460), [["Dinheiro", 460, true]]);
assert.deepEqual(e([["Pix", 300], ["Dinheiro", 200]], 460), [["Pix", 300, false], ["Dinheiro", 160, true]]);
// Troco espalhado em duas linhas de dinheiro; a que zera some.
assert.deepEqual(e([["Dinheiro", 50], ["Dinheiro", 100]], 80), [["Dinheiro", 80, true]]);
assert.deepEqual(e([], 0), []);

const mov = (tipo: "SANGRIA" | "SUPRIMENTO", valor: number) => ({ chave: "m", tipo, valor, motivo: "", contaId: null, operador: "", feitoEm: "" });
const t = totaisDoTurno({
  inicial: 100,
  entradas: [
    { ref: "1", forma: "Dinheiro", valor: 0.1, dinheiro: true }, { ref: "2", forma: "Dinheiro", valor: 0.2, dinheiro: true },
    { ref: "3", forma: "Pix", valor: 300, dinheiro: false }, { ref: "4", forma: "Dinheiro", valor: -0.1, dinheiro: true },
  ],
  movimentos: [mov("SUPRIMENTO", 50), mov("SANGRIA", 20.05)],
});
assert.equal(t.esperado, 130.15);
assert.deepEqual(t.formas, [{ forma: "Dinheiro", valor: 0.2 }, { forma: "Pix", valor: 300 }]);
// Estorno do Fechamento: dinheiro devolvido sai da gaveta e o esperado cai junto.
const est = totaisDoTurno({
  inicial: 100,
  entradas: [{ ref: "v", forma: "Dinheiro", valor: 80, dinheiro: true }, { ref: "v:estorno", forma: "Estorno (dinheiro)", valor: -80, dinheiro: true }],
  movimentos: [],
});
assert.equal(est.esperado, 100);
console.log("turno: ok");
