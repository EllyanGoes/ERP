// Testes do que os aparelhos trocam pela rede da loja. Rode como local.test.ts.
import assert from "node:assert/strict";
import { responderLocal } from "./local";
import { itensDoAparelho, juntarFila, naFila, saidasDaRede, type ItemRede, type PedidoRede, type RedeDaLoja } from "./rede-dados";
import type { PdvDados, PdvPedidoLocal, PdvRecebimentoLocal } from "./tipos";

const agora = new Date().toISOString(), antes = new Date(Date.now() - 3_600_000).toISOString();
const dados = (id: string, numero: number): PdvDados => ({
  terminal: { id, numero, nome: `Aparelho ${numero}` }, empresaId: "e", empresa: { razaoSocial: "Loja" } as PdvDados["empresa"], vendedor: null, configurado: true, permitePrazo: true, permiteCredito: true,
  descontoMaxPct: 5, condicaoVista: "À vista", condicaoPrazo: null, formas: [], atualizadoEm: antes, clientes: [],
  caixa: { empresaId: "e", operador: "Zé", formas: [{ nome: "Dinheiro", tipo: "DINHEIRO" }], contas: [], maquinetas: [], locais: [] },
  produtos: [{ id: "i1", codigo: "1", descricao: "Cimento", preco: 50, descontoPct: 0, estoque: 10, locais: {}, minimo: null, unidades: [{ sigla: "UN", fator: 1 }] }],
});
const pedido = (numero: string, extra: Partial<PdvPedidoLocal> = {}, pago = false): PdvPedidoLocal => ({
  chave: `c-${numero}`, situacao: "PENDENTE", clienteNome: "Ana", total: 50, emitidoPor: { id: "u1", nome: "Ven" },
  print: { formaPagamento: "Dinheiro", condicaoPagamento: "À vista", itens: [{ codigo: "1", descricao: "Cimento", un: "UN", precoUnitario: 50, valorDesconto: 0, valorTotal: 50 }] } as unknown as PdvPedidoLocal["print"],
  envio: {
    chave: `c-${numero}`, terminalId: "t2", numero, vendidoEm: agora, clienteId: "novo:1", entrega: "RETIRADA", desconto: 0, credito: 0, forma: "Dinheiro", prazo: false, observacoes: null,
    itens: [{ itemId: "i1", quantidade: 2, precoUnitario: 25, descontoPct: 0, desconto: 0 }],
    ...(pago ? { recebimento: { recebidoEm: agora, localEstoqueId: "l", pagamentos: [{ forma: "Dinheiro", valor: 60, troco: true, contaBancariaId: "cx", maquinetaId: null }] } } : {}),
  }, ...extra,
});
const rede = (m: Map<string, ItemRede>): RedeDaLoja => ({
  pedidos: Array.from(m.values()).filter((x): x is PedidoRede => x.tipo === "pedido"),
  pagos: new Map(Array.from(m).flatMap(([k, v]) => (v.tipo === "pago" ? [[k.slice(2), v] as const] : []))),
});
const novoCliente = { id: "novo:1", criadoEm: agora, dados: { nome: "Ana", cpfCnpj: "1", telefone: "", logradouro: "", numero: "", bairro: "", cidade: "", estado: "" } };
const base = { fila: [], filaEm: antes, guardada: true, terminalId: "t1", aqui: [], clientesNovos: [], recebimentos: [], rede: rede(new Map()) };

// O balcão (t2) fez quatro pedidos: em aberto, recusado pelo ERP, pago lá mesmo e já enviado.
const doBalcao = itensDoAparelho(dados("t2", 2), [pedido("B2-1"), pedido("B2-2", { situacao: "ERRO" }), pedido("B2-3", {}, true), pedido("B2-4", { situacao: "ENVIADO", numeroErp: "PV-9", enviadoEm: agora })], [], [novoCliente]);
const r = rede(doBalcao);
const fila = juntarFila({ ...base, rede: r });
assert.deepEqual(fila.map((x) => x.pedido.numero).sort(), ["B2-1", "PV-9"]);
assert.equal(fila[0].pedido.feitoEm, "Aparelho 2");
assert.equal(fila.find((x) => x.pedido.numero === "B2-1")!.origem!.clienteNovo!.nome, "Ana");
assert.equal(fila[0].pedido.itens[0].quantidade, 2);

// Com internet, a fila do ERP (mais nova que o envio) manda: nada em dobro nem ressuscitado.
const depois = new Date(Date.now() + 1000).toISOString();
assert.deepEqual(juntarFila({ ...base, rede: r, guardada: false, filaEm: depois }).map((x) => x.pedido.numero), ["B2-1"]);
const doErp = { ...naFila(pedido("B2-1") as unknown as PedidoRede), id: "real", numero: "PV-8" };
assert.deepEqual(juntarFila({ ...base, rede: r, guardada: false, filaEm: depois, fila: [doErp] }).map((x) => x.pedido.id), ["real"]);

// O caixa t3 recebeu o B2-1: some da fila do t1, venha do ERP ou da rede.
const rec: PdvRecebimentoLocal = { pedidoId: "rede:B2-1", chave: "k", terminalId: "t3", situacao: "PENDENTE", pedido: fila.find((x) => x.pedido.numero === "B2-1")!.pedido, recebimento: pedido("x", {}, true).envio.recebimento!, credito: 0, print: pedido("x").print };
const tudo = rede(new Map([...Array.from(doBalcao), ...Array.from(itensDoAparelho(dados("t3", 3), [], [rec], []))]));
assert.deepEqual(juntarFila({ ...base, rede: tudo, fila: [doErp] }).map((x) => x.pedido.numero), ["PV-9"]);
assert.equal(juntarFila({ ...base, rede: tudo, fila: [{ ...doErp, conferir: true }] }).some((x) => x.pedido.id === "real"), true); // recusado pelo ERP: continua à vista
assert.deepEqual(juntarFila({ ...base, terminalId: "t3", rede: r, recebimentos: [rec], fila: [doErp] }).map((x) => x.pedido.numero), ["PV-9"]);

// Os próprios pedidos não enviados também estão na fila, com ou sem central.
assert.deepEqual(juntarFila({ ...base, terminalId: "t2", aqui: [pedido("B2-1")], rede: r, clientesNovos: [novoCliente] }).map((x) => x.pedido.numero), ["B2-1"]);

// Estoque: sai o que o t2 vendeu e o que o t3 entregou (2 + 2), não o que é só pedido.
assert.equal(saidasDaRede(tudo, "t1").length, 2);
assert.equal(saidasDaRede(tudo, "t3").length, 1);
const g = { dados: dados("t1", 1), historico: null, pedidos: [], recebimentos: [], turnos: [], clientesNovos: [], rede: tudo };
assert.equal((responderLocal("/api/pdv/estoque", g) as { data: { produtos: { vendido: number }[] } }).data.produtos[0].vendido, 4);

// Da loja no dia e resumo veem todos, com o pagamento feito em outro caixa.
const dia = (responderLocal("/api/pdv/pedidos", g) as { data: { pedidos: { pdvNumero: string; situacao: string; emitidoPor: string }[] } }).data.pedidos;
assert.deepEqual(Object.fromEntries(dia.map((p) => [p.pdvNumero, p.situacao])), { "B2-1": "RECEBIDO", "B2-3": "RECEBIDO", "B2-4": "A_RECEBER" });
assert.equal(dia[0].emitidoPor, "Ven");
const resumo = (responderLocal("/api/pdv/resumo/loja", g) as { data: { vendido: number; totalRecebido: number; aReceber: number } }).data;
assert.deepEqual([resumo.vendido, resumo.totalRecebido, resumo.aReceber], [150, 100, 50]);

// Antigos e enviados saem da central; pendente nunca.
const velho = new Date(Date.now() - 5 * 86_400_000).toISOString();
const antigos = [pedido("B2-7", { situacao: "ENVIADO" }), pedido("B2-8")].map((p) => ({ ...p, envio: { ...p.envio, vendidoEm: velho } }));
assert.deepEqual(Array.from(itensDoAparelho(dados("t2", 2), antigos, [], []).keys()), ["p:B2-8"]);
console.log("rede-dados: ok");
