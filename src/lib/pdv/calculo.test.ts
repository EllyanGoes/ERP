// Testes das contas do PDV. Sem framework: rode com
//   npx ts-node --compiler-options '{"module":"CommonJS"}' src/lib/pdv/calculo.test.ts
// Sai com código !=0 se algum caso falhar.
import assert from "node:assert/strict";
import { calcularLinha, descontarItem, descontoMaximo, foraDoLimite, ratearDesconto, round2, totalDasLinhas } from "./calculo";

const soma = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));

assert.equal(totalDasLinhas([{ quantidade: 650, precoUnitario: 1.45, descontoPct: 0 }, { quantidade: 10, precoUnitario: 46, descontoPct: 0 }]), 1402.5);
assert.equal(descontoMaximo(1402.5, 5), 70.13);
assert.deepEqual(ratearDesconto([{ valorDesconto: 0, valorTotal: 100 }], 0)[0], { descontoPdv: 0, valorDesconto: 0, valorTotal: 100, descontoPct: 0 });
// Desconto maior que o pedido é limitado ao pedido.
assert.equal(ratearDesconto([{ valorDesconto: 0, valorTotal: 10 }], 50)[0].valorTotal, 0);

// Limite por produto e na soma.
const it = [{ valorTotal: 942.5, desconto: 0 }, { valorTotal: 460, desconto: 23 }];
assert.equal(foraDoLimite(it, 0, 5), null);
assert.equal(foraDoLimite([it[0], { valorTotal: 460, desconto: 30 }], 0, 5), 1); // 30 cabe no pedido, não no produto
assert.equal(foraDoLimite(it, 50, 5), "pedido"); // 23 + 50 > 70,13
assert.equal(foraDoLimite(it, 47.13, 5), null);
// Produto + pedido juntos fecham.
const j = ratearDesconto([{ valorDesconto: 0, valorTotal: 942.5 }, descontarItem({ valorDesconto: 0, valorTotal: 460 }, 23)], 40);
assert.equal(soma(j.map((l) => l.valorTotal)), 1339.5);
assert.equal(soma(j.map((l) => l.valorDesconto)), 63);

// Propriedade: os centavos sempre fecham e nenhuma linha fica negativa.
let s = 7;
const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 20000; k++) {
  const linhas = Array.from({ length: 1 + Math.floor(rnd() * 12) }, () =>
    calcularLinha({ quantidade: 1 + Math.floor(rnd() * 5000), precoUnitario: round2(0.01 + rnd() * 90), descontoPct: rnd() < 0.3 ? 7.5 : 0 }));
  const base = soma(linhas.map((l) => l.valorTotal));
  const desconto = round2(base * rnd());
  const r = ratearDesconto(linhas, desconto);
  assert.equal(soma(r.map((l) => l.descontoPdv)), desconto);
  assert.equal(soma(r.map((l) => l.valorTotal)), round2(base - desconto));
  r.forEach((l, i) => {
    assert.ok(l.valorTotal >= 0 && l.descontoPdv >= 0);
    // dá para desfazer: é o que o caixa faz ao trocar o desconto
    assert.equal(round2(l.valorTotal + l.descontoPdv), linhas[i].valorTotal);
    assert.equal(round2(l.valorDesconto - l.descontoPdv), linhas[i].valorDesconto);
  });
}
console.log("ok");
