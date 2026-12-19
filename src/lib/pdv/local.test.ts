// Testes das telas sem internet. Rode como calculo.test.ts, com
// -r tsconfig-paths/register (ou TS_NODE_BASEURL) para resolver "@/".
import assert from "node:assert/strict";
import { diaSP } from "./calculo";
import { responderLocal, type Guardado } from "./local";
import type { PdvPedidoHist, PdvPedidoLocal } from "./tipos";

const agora = new Date().toISOString(), hoje = diaSP(new Date()), ontem = diaSP(new Date(Date.now() - 86_400_000));
const hist = (p: Partial<PdvPedidoHist>): PdvPedidoHist => ({
  id: "p1", numero: "PV-0001", pdvNumero: "B2-0001", dia: hoje, hora: agora, total: 100, clienteId: "c1", cliente: "Ana", forma: "Pix", vendedor: "Zé",
  entrega: "Retirada", entregue: true, situacao: "RECEBIDO", whatsapp: false, pdv: true, balcao: true, pagoDia: hoje, pagos: [["Pix", 100]], itens: [["i1", 2, 100]], ...p,
});
const local = (numero: string, extra: Partial<PdvPedidoLocal> = {}, pago = true): PdvPedidoLocal => ({
  chave: numero, situacao: "PENDENTE", clienteNome: "Ana", total: 50, print: { formaPagamento: "Dinheiro", itens: [{ valorTotal: 50 }] } as PdvPedidoLocal["print"],
  envio: {
    chave: numero, terminalId: "t", numero, vendidoEm: agora, clienteId: "c1", entrega: "RETIRADA", desconto: 0, credito: 0, forma: "Dinheiro", prazo: false, observacoes: null,
    itens: [{ itemId: "i1", quantidade: 1, precoUnitario: 50, descontoPct: 0, desconto: 0 }],
    ...(pago ? { recebimento: { recebidoEm: agora, localEstoqueId: "l", pagamentos: [{ forma: "Dinheiro", valor: 60, troco: true, contaBancariaId: "cx", maquinetaId: null }] } } : {}),
  }, ...extra,
});
const g: Guardado = {
  dados: {
    terminal: { id: "t", numero: 1, nome: "Loja" }, empresaId: "e", empresa: { razaoSocial: "Loja" } as Guardado["dados"]["empresa"], vendedor: null, configurado: true, permitePrazo: true, permiteCredito: true,
    descontoMaxPct: 5, condicaoVista: "À vista", condicaoPrazo: null, formas: [], atualizadoEm: new Date(Date.now() - 60_000).toISOString(),
    caixa: { empresaId: "e", operador: "Zé", formas: [{ nome: "Dinheiro", tipo: "DINHEIRO" }, { nome: "Pix", tipo: "PIX" }], contas: [], maquinetas: [], locais: [] },
    produtos: [{ id: "i1", codigo: "1", descricao: "Cimento", preco: 50, descontoPct: 0, estoque: 10, locais: { l: 10 }, minimo: null, unidades: [{ sigla: "UN", fator: 1 }] }],
    clientes: [{ id: "c1", nome: "Ana", doc: "4725", credito: 0 }, { id: "cli_consumidor_final", nome: "Consumidor Final", doc: null, credito: 0 }],
  },
  historico: { geradoEm: agora, desde: ontem, clientes: { c1: { compras: 1, total: 100, ultima: agora, aberto: 30, vencido: 0 } }, pedidos: [hist({}), hist({ id: "p0", numero: "PV-0000", pdvNumero: "B2-0000", situacao: "CANCELADO", pagos: [] }), hist({ id: "p2", numero: "PV-0002", pdvNumero: "B1-0001", situacao: "A_RECEBER", total: 50, pagos: [], pagoDia: null })] },
  pedidos: [local("B1-0001"), local("B1-0002"), local("B1-0003", {}, false), local("B1-0004", { situacao: "ERRO" }), local("B1-0005", { situacao: "ERRO" }, false)],
  recebimentos: [], turnos: [], clientesNovos: [{ id: "novo:1", criadoEm: agora, dados: { nome: "Bia", cpfCnpj: "529.982.247-25", telefone: "", logradouro: "", numero: "", bairro: "", cidade: "", estado: "" } }],
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ler = (url: string): any => { const r = responderLocal(url, g); assert.ok(r && "data" in r, url); return r.data; };

// A venda que já está no histórico não conta duas vezes; a recusada só conta se foi paga.
const r = ler(`/api/pdv/resumo/loja?de=${hoje}&ate=${hoje}`);
assert.deepEqual([r.pedidos, r.vendido, r.aReceber, r.totalRecebido], [5, 300, 150, 150]);
assert.deepEqual(r.recebido, [{ forma: "Dinheiro", valor: 50 }, { forma: "Pix", valor: 100 }]); // troco fora
assert.equal(r.produtos[0].total, 350); // três itens do histórico, um cancelado, e três daqui
assert.ok("erro" in responderLocal("/api/pdv/resumo/loja?de=2020-01-01&ate=2020-01-02", g)!);
assert.equal(ler("/api/pdv/estoque").produtos[0].total, 10); // vender não tira do pátio
assert.equal(ler("/api/pdv/estoque").produtos[0].vendido, 3); // 0001, 0002 e 0004: só o disponível diminui
assert.deepEqual(ler("/api/pdv/clientes?q=").map((c: { nome: string }) => c.nome), ["Ana", "Bia"]);
assert.deepEqual(ler("/api/pdv/clientes?q=529.982.247-25").map((c: { nome: string }) => c.nome), ["Ana", "Bia"]); // só o fim do documento é guardado
const ana = ler("/api/pdv/clientes?id=c1");
assert.deepEqual([ana.compras, ana.totalComprado, ana.emAberto, ana.doc], [4, 250, 30, "final 4725"]);
assert.equal(ler("/api/pdv/clientes?id=novo:1").doc, "529.982.247-25");
assert.equal(ler(`/api/pdv/pedidos?dia=${hoje}`).pedidos.length, 6);
assert.equal(responderLocal("/api/pdv/creditos?clienteId=c1", g), null);
console.log("local: ok");
