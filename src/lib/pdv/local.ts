// Responde às telas do PDV com o que está no aparelho, no mesmo formato das
// rotas /api/pdv. Puro: recebe tudo pronto, para dar para testar.
import { diaSP, FORMA_CREDITO, round2 } from "./calculo";
import { levaTudo, saidasNaoRefletidas } from "./recebimento";
import { chaveDoPedido, chaveDoRecebimento, histDaRede, pagosDe, saidasDaRede, type RedeDaLoja } from "./rede-dados";
import { totaisDoTurno } from "./turno";
import type { PdvClienteNovo, PdvDados, PdvHistorico, PdvPedidoHist, PdvPedidoLocal, PdvRecebimentoLocal, PdvTurnoLocal } from "./tipos";

export type Guardado = {
  dados: PdvDados; historico: PdvHistorico | null; pedidos: PdvPedidoLocal[]; recebimentos: PdvRecebimentoLocal[];
  turnos: PdvTurnoLocal[]; clientesNovos: PdvClienteNovo[];
  /** O que os outros aparelhos contaram pela rede da loja. */
  rede?: RedeDaLoja;
};

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const soma = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));
const lojaDe = (d: PdvDados) => d.empresa.nomeFantasia || d.empresa.razaoSocial;

/** Histórico do ERP somado ao que só existe neste aparelho e na rede da loja. Mais novo primeiro. */
export function pedidosDoAparelho(g: Guardado): PdvPedidoHist[] {
  const { dados } = g;
  const doErp = g.historico?.pedidos ?? [];
  // Pagamento que o ERP ainda não mostra: deste aparelho ou de outro caixa da rede.
  const pagos = new Map(Array.from(g.rede?.pagos ?? [], ([k, r]) => [k, { dia: diaSP(new Date(r.recebidoEm)), levou: levaTudo(r), pagos: r.pagos }]));
  for (const r of g.recebimentos) if (!r.conferir) pagos.set(chaveDoRecebimento(r), {
    dia: diaSP(new Date(r.recebimento.recebidoEm)), levou: levaTudo(r.pedido),
    pagos: pagosDe(dados, r.chave, r.recebimento.pagamentos, round2(r.pedido.total - r.credito), r.credito),
  });
  const comPagamento = (p: PdvPedidoHist): PdvPedidoHist => {
    const r = pagos.get(chaveDoPedido(p));
    if (!r || p.situacao === "RECEBIDO" || p.situacao === "CANCELADO") return p;
    return { ...p, pdv: true, situacao: "RECEBIDO", pagoDia: r.dia, entregue: p.entregue || r.levou, pagos: r.pagos };
  };
  const lista = doErp.map(comPagamento);
  const numeros = new Set(doErp.map((p) => p.pdvNumero).filter(Boolean));
  for (const p of g.pedidos) {
    const rec = p.envio.recebimento;
    if (numeros.has(p.envio.numero) || (p.situacao === "ERRO" && !rec)) continue; // recusada e paga ainda conta: o dinheiro está aqui
    numeros.add(p.envio.numero);
    lista.push(comPagamento({
      id: `local:${p.chave}`, numero: p.numeroErp ?? p.envio.numero, pdvNumero: p.envio.numero, dia: diaSP(new Date(p.envio.vendidoEm)), hora: p.envio.vendidoEm, total: p.total,
      clienteId: dados.apelidos?.[p.envio.clienteId] ?? p.envio.clienteId, cliente: p.clienteNome, forma: p.print.formaPagamento, vendedor: dados.usuario?.nome ?? null,
      entrega: p.envio.entrega === "RETIRADA" ? "Retirada" : "Entregar", entregue: !!rec && levaTudo(p.envio),
      situacao: p.conferir || p.situacao === "ERRO" ? "CONFERIR" : rec ? "RECEBIDO" : p.envio.prazo ? "A_PRAZO" : "A_RECEBER",
      whatsapp: !!p.envio.waConversaId, balcao: true, pdv: true, pagoDia: rec ? diaSP(new Date(rec.recebidoEm)) : null,
      pagos: rec ? pagosDe(dados, p.chave, rec.pagamentos, round2(p.total - p.envio.credito), p.envio.credito) : [],
      itens: p.envio.itens.map((i, n) => [i.itemId, i.quantidade, p.print.itens[n]?.valorTotal ?? 0]),
    }));
  }
  for (const p of g.rede?.pedidos ?? []) {
    if (p.terminalId === dados.terminal.id || numeros.has(p.envio.numero) || (p.situacao === "ERRO" && !p.envio.recebimento)) continue;
    lista.push(comPagamento(histDaRede(p, dados)));
  }
  return lista.sort((a, b) => b.dia.localeCompare(a.dia) || b.hora.localeCompare(a.hora));
}

/** Estoque guardado menos o que este aparelho (e a rede da loja) já entregou desde então. */
export function comSaidas(dados: PdvDados, pedidos: PdvPedidoLocal[], recebimentos: PdvRecebimentoLocal[], rede?: RedeDaLoja): PdvDados {
  const saidas = saidasNaoRefletidas(pedidos, dados.atualizadoEm, recebimentos, rede && saidasDaRede(rede, dados.terminal.id));
  if (saidas.size === 0) return dados;
  return { ...dados, produtos: dados.produtos.map((p) => (p.estoque != null && saidas.has(p.id) ? { ...p, estoque: Math.round((p.estoque - saidas.get(p.id)!) * 1000) / 1000 } : p)) };
}

export function responderLocal(url: string, g: Guardado): { data: unknown; guardado: string } | { erro: string } | null {
  const u = new URL(url, "http://x");
  const sp = u.searchParams;
  const { dados, historico } = g;
  const hoje = diaSP(new Date());
  const quando = historico && historico.geradoEm > dados.atualizadoEm ? historico.geradoEm : dados.atualizadoEm;
  const item = new Map(dados.produtos.map((p) => [p.id, p]));
  const ok = (data: unknown, guardado = quando) => ({ data, guardado });

  switch (u.pathname) {
    case "/api/pdv/fila": {
      const pagos = new Set(g.recebimentos.map(chaveDoRecebimento));
      return ok((dados.fila ?? []).filter((p) => !pagos.has(chaveDoPedido(p))), dados.atualizadoEm);
    }

    case "/api/pdv/estoque": {
      const d = comSaidas(dados, g.pedidos, g.recebimentos, g.rede);
      const usados = new Set(d.produtos.flatMap((p) => Object.entries(p.locais ?? {}).filter(([, q]) => q !== 0).map(([id]) => id)));
      return ok({
        locais: (d.locais ?? []).filter((l) => usados.has(l.id)), atualizadoEm: d.atualizadoEm,
        produtos: d.produtos.map((p) => ({ id: p.id, codigo: p.codigo, descricao: p.descricao, un: p.unidades[0].sigla, preco: p.preco, minimo: p.minimo ?? null, total: p.estoque, locais: p.locais ?? {} })),
      }, d.atualizadoEm);
    }

    case "/api/pdv/clientes": {
      const novos = g.clientesNovos.map((c) => ({ id: c.id, nome: c.dados.nome, doc: c.dados.cpfCnpj.replace(/\D/g, "").slice(-4), credito: 0 }));
      const todos = [...novos, ...dados.clientes].filter((c) => c.id !== "cli_consumidor_final");
      const final = (d: string | null) => (d ? `final ${d}` : null);
      const id = sp.get("id");
      if (!id) {
        const q = semAcento((sp.get("q") ?? "").trim()), digitos = q.replace(/\D/g, "");
        return ok(todos
          .filter((c) => (sp.get("credito") !== "1" || c.credito > 0) && (!q || semAcento(c.nome).includes(q) || (digitos.length >= 3 && !!c.doc && digitos.endsWith(c.doc))))
          .sort((a, b) => a.nome.localeCompare(b.nome)).slice(0, 50).map((c) => ({ id: c.id, nome: c.nome, doc: final(c.doc), saldo: c.credito })));
      }
      const c = todos.find((x) => x.id === id);
      if (!c) return { erro: "Este cliente não está guardado no aparelho." };
      const novo = g.clientesNovos.find((x) => x.id === id)?.dados;
      const base = historico?.clientes[id] ?? { compras: 0, total: 0, ultima: null, aberto: 0, vencido: 0 };
      const pedidos = pedidosDoAparelho(g).filter((p) => p.clienteId === id);
      const daqui = pedidos.filter((p) => p.id.startsWith("local:") && p.situacao !== "CANCELADO");
      return ok({
        id: c.id, nome: c.nome, razaoSocial: c.nome, doc: novo?.cpfCnpj ?? final(c.doc), telefone: novo?.telefone || null, email: null,
        endereco: novo ? [[novo.logradouro, novo.numero].filter(Boolean).join(", "), novo.bairro, novo.cidade].filter(Boolean).join(" - ") || null : null,
        compras: base.compras + daqui.length, totalComprado: round2(base.total + soma(daqui.map((p) => p.total))),
        ultimaCompra: daqui[0] ? `${daqui[0].dia}T00:00:00.000Z` : base.ultima, emAberto: base.aberto, vencido: base.vencido,
        pedidos: pedidos.slice(0, 30).map((p) => ({
          id: p.id, numero: p.numero, data: `${p.dia}T00:00:00.000Z`, total: p.total, forma: p.forma, cancelado: p.situacao === "CANCELADO", pago: p.situacao === "RECEBIDO", entregue: p.entregue,
          itens: p.itens.map(([itemId, quantidade], n) => ({ id: `${p.id}:${n}`, descricao: item.get(itemId)?.descricao ?? "Produto", quantidade, un: item.get(itemId)?.unidades[0].sigla ?? "" })),
        })),
      });
    }

    case "/api/pdv/pedidos": {
      const dia = sp.get("dia") || hoje;
      const erro = foraDoGuardado(dia, historico, hoje);
      if (erro) return { erro };
      return ok({
        configurado: dados.configurado,
        pedidos: pedidosDoAparelho(g).filter((p) => p.balcao && p.dia === dia).map((p) => ({
          id: p.id, numero: p.numero, pdvNumero: p.pdvNumero, hora: p.hora, total: p.total, cliente: p.cliente, forma: p.forma, emitidoPor: p.vendedor, whatsapp: p.whatsapp,
          entrega: p.entrega, situacao: p.situacao, aEnviar: /^(local|rede):/.test(p.id) && p.numero === p.pdvNumero,
          status: p.status ?? (/^(local|rede):/.test(p.id) ? "ABERTO" : undefined),
        })),
      });
    }

    case "/api/pdv/resumo/loja": {
      const de = sp.get("de") || hoje, ate = sp.get("ate") || hoje;
      const erro = foraDoGuardado(de, historico, hoje);
      if (erro) return { erro };
      const todos = pedidosDoAparelho(g).filter((p) => p.pdv && p.situacao !== "CANCELADO");
      const vendas = todos.filter((p) => p.dia >= de && p.dia <= ate);
      const pagos = todos.filter((p) => p.situacao === "RECEBIDO" && p.pagoDia && p.pagoDia >= de && p.pagoDia <= ate).flatMap((p) => p.pagos);
      const juntar = (xs: [string, number][]) => { const m = new Map<string, number>(); for (const [k, v] of xs) m.set(k, round2((m.get(k) ?? 0) + v)); return m; };
      const recebido = Array.from(juntar(pagos.filter(([f]) => f !== FORMA_CREDITO)), ([forma, valor]) => ({ forma, valor })).sort((a, b) => a.forma.localeCompare(b.forma));
      const grupo = (chave: (p: PdvPedidoHist) => string) => {
        const total = juntar(vendas.map((p) => [chave(p), p.total])), qtd = juntar(vendas.map((p) => [chave(p), 1]));
        return Array.from(total, ([nome, t]) => ({ nome, total: t, pedidos: qtd.get(nome) ?? 0 })).sort((a, b) => b.total - a.total);
      };
      const itens = vendas.flatMap((p) => p.itens);
      const quantidades = juntar(itens.map(([i, q]) => [i, q]));
      return ok({
        lojas: [{ id: dados.empresaId ?? "", nome: lojaDe(dados) }], pedidos: vendas.length, vendido: soma(vendas.map((p) => p.total)),
        aReceber: soma(vendas.filter((p) => p.situacao !== "RECEBIDO").map((p) => p.total)), recebido, totalRecebido: soma(recebido.map((r) => r.valor)),
        creditoUsado: soma(pagos.filter(([f]) => f === FORMA_CREDITO).map(([, v]) => v)),
        porLoja: grupo(() => lojaDe(dados)), porVendedor: grupo((p) => p.vendedor ?? "Sem nome"),
        produtos: Array.from(juntar(itens.map(([i, , v]) => [i, v])), ([id, total]) => ({ id, total, descricao: item.get(id)?.descricao ?? "Produto", un: item.get(id)?.unidades[0].sigla ?? "", quantidade: quantidades.get(id) ?? 0 }))
          .sort((a, b) => b.total - a.total).slice(0, 10),
      });
    }

    case "/api/pdv/turnos": {
      const de = sp.get("de") || hoje, ate = sp.get("ate") || hoje;
      const dentro = (iso: string) => { const d = diaSP(new Date(iso)); return d >= de && d <= ate; };
      const conta = (id: string | null) => (id ? dados.caixa?.contas.find((c) => c.id === id)?.nome ?? "" : null);
      return ok(g.turnos.filter((t) => t.empresaId === dados.empresaId && (!t.fechamento || dentro(t.abertoEm) || dentro(t.fechamento.fechadoEm))).map((t) => {
        const x = totaisDoTurno(t), f = t.fechamento;
        return {
          id: t.chave, loja: lojaDe(dados), aparelho: t.aparelho, conta: conta(t.contaId) ?? "", operador: t.operador, abertoEm: t.abertoEm, inicial: t.inicial,
          fechadoEm: f?.fechadoEm ?? null, fechadoPor: f?.operador ?? null, suprimentos: x.suprimentos, sangrias: x.sangrias, recebido: f ? x.dinheiro : null,
          esperado: f?.esperado ?? null, contado: f?.contado ?? null, diferenca: f ? round2(f.contado - f.esperado) : null, formas: f?.formas ?? [], observacao: f?.observacao ?? null,
          dinheiroErp: x.dinheiro, confere: true,
          movimentos: t.movimentos.map((m) => ({ id: m.chave, tipo: m.tipo, valor: m.valor, motivo: m.motivo, conta: conta(m.contaId), operador: m.operador, feitoEm: m.feitoEm, pendencia: null })),
        };
      }), new Date().toISOString());
    }
  }
  return null;
}

function foraDoGuardado(dia: string, h: PdvHistorico | null, hoje: string): string | null {
  if (h ? dia >= h.desde : dia >= hoje) return null;
  return h ? `Sem internet, dá para ver a partir de ${h.desde.split("-").reverse().join("/")}.` : "Sem internet, só aparece o dia de hoje neste aparelho.";
}
