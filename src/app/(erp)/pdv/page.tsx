"use client";

// Caixa (Cimento e Mix): fila de pedidos abertos à esquerda; cobrança à
// direita. O caixa cobra na maquininha (Sicredi/Caixa/Stone — sem integração
// de API nesta fase), confirma o pagamento aprovado e o sistema executa a
// venda balcão (baixa estoque, conta recebida, lançamento no caixa) e imprime
// o cupom na térmica automaticamente (ESC/POS WebUSB → fallback diálogo 80mm).

import { useCallback, useEffect, useRef, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { cn, formatBRL, decimalToNumber, parseDecimal } from "@/lib/utils";
import { enviarPermitindoSaldoNegativo } from "@/lib/saldo-negativo-retry";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { printEscPosUSB } from "@/lib/webusb-print";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { FORMA_CREDITO, round2 } from "@/lib/pdv/calculo";
import { mudarTurno } from "@/lib/pdv/banco";
import { enviarTurnos } from "@/lib/pdv/envio";
import { entradasDaVenda } from "@/lib/pdv/turno";
import CaixaDoTurno, { useTurno } from "@/components/pdv/CaixaDoTurno";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import SelectMenu from "@/components/shared/SelectMenu";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { DOCUMENTO_PADRAO, avisoDocumento, emiteNoFiscal, linkEmitirNota, opcoesDocumento } from "@/lib/pdv/documento";
import PagamentosInput, {
  novaLinhaPagamento, parseValorBR, pagamentosPayload, pagamentosValidos,
  contaPadraoParaForma, pagamentoContaInvalida, pagamentoCartaoSemMaquineta,
  type LinhaPagamento, type FormaOpt,
} from "@/components/pedidos-venda/PagamentosInput";
import { Search, RefreshCw, Loader2, Receipt, CheckCircle2, Printer } from "lucide-react";

/** Pagamento que o balcão já recebeu, mas o ERP não conseguiu registrar. */
type RecebidoNoBalcao = {
  recebidoEm: string; localEstoqueId: string; credito?: number; motivo?: string;
  pagamentos: { forma: string; valor: number; contaBancariaId: string | null; maquinetaId: string | null }[];
};

type FilaPedido = {
  id: string;
  numero: string;
  pdvNumero?: string | null;
  createdAt?: string;
  pdvRecebimento?: RecebidoNoBalcao | null;
  dataEmissao: string;
  valorTotal: unknown;
  formaPagamento: string | null;
  condicaoPagamento: string | null;
  necessidadePagamento?: string | null;
  cliente: { razaoSocial: string; nomeFantasia: string | null };
};

type PedidoCompleto = {
  id: string;
  numero: string;
  pdvNumero?: string | null;
  necessidadeEntrega?: string | null;
  status?: string;
  pdvRecebimento?: RecebidoNoBalcao | null;
  observacoes?: string | null;
  documentoFiscal?: string | null;
  cpfNota?: string | null;
  comprador?: string | null;
  vendedor?: { nome: string } | null;
  valorFrete?: unknown;
  valorTotal: unknown;
  formaPagamento: string | null;
  condicaoPagamento?: string | null;
  necessidadePagamento?: string | null;
  pagamentos?: { forma: string; valor: unknown }[];
  estoqueOrigemEmpresa?: { id: string; razaoSocial: string; nomeFantasia: string | null } | null;
  cliente: { id: string; razaoSocial: string; nomeFantasia: string | null };
  itens: Array<{
    id: string;
    quantidade: unknown;
    precoUnitario: unknown;
    valorTotal: unknown;
    descontoPdv?: unknown;
    descontoPdvItem?: unknown;
    pdvSaida?: string | null;
    item: { codigo: string; descricao: string; unidadeMedida: string | null; unidade: { sigla: string } | null };
  }>;
};

const ROTULO_SAIDA: Record<string, string> = { AGORA: "leva agora", DEPOSITO: "retira no depósito", ENTREGA: "entrega" };

/** "1-42", "b1-42" ou "B1-0042" → B1-0042 (número do balcão). Outro texto fica como está. */
function codigoBalcao(t: string) {
  const m = t.trim().match(/^b?(\d+)-(\d+)$/i);
  return m ? `B${Number(m[1])}-${m[2].padStart(4, "0")}` : t.trim();
}

// Rótulo da condição de pagamento: usa a condição cadastrada; senão cai no
// "À vista / A prazo" derivado da necessidade de pagamento do pedido.
function condPagamentoLabel(p: { condicaoPagamento?: string | null; necessidadePagamento?: string | null }): string | null {
  if (p.condicaoPagamento && p.condicaoPagamento.trim()) return p.condicaoPagamento.trim();
  if (p.necessidadePagamento === "A_VISTA") return "À vista";
  if (p.necessidadePagamento === "A_PRAZO") return "A prazo";
  return null;
}

function hojeInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Data (Date|string) → "YYYY-MM-DD" para o <input type=date>. Os campos de data
// pura (ex.: dataEmissao) são gravados como meia-noite UTC, então lê-se em UTC
// para não recuar um dia em fusos negativos (SP = UTC-3).
function dataInput(value: Date | string | null | undefined) {
  if (!value) return hojeInput();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return hojeInput();
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}


export default function PdvPage() {
  useTabTitle("Caixa");

  // ── Fila ──────────────────────────────────────────────────────────────────
  const [fila, setFila] = useState<FilaPedido[]>([]);
  const [filaLoading, setFilaLoading] = useState(true);
  const [busca, setBusca] = useState("");

  // ── Pedido selecionado / cobrança ────────────────────────────────────────
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [pedido, setPedido] = useState<PedidoCompleto | null>(null);
  const [pedidoLoading, setPedidoLoading] = useState(false);

  const [locais, setLocais] = useState<{ id: string; nome: string }[]>([]);
  const [formas, setFormas] = useState<FormaOpt[]>([]);
  const [contas, setContas] = useState<{ id: string; nome: string; tipo?: string; ativo?: boolean; compensacao?: boolean }[]>([]);

  const [localId, setLocalId] = useState("");
  const [data, setData] = useState(hojeInput());
  const [pagamentos, setPagamentos] = useState<LinhaPagamento[]>([novaLinhaPagamento()]);

  // Venda à ordem: o pedido pode já vir marcado (estoqueOrigemEmpresa) ou ser
  // marcado aqui no caixa (origemSel). O estoque sai de outra empresa do grupo.
  const { user } = useSession();
  const activeEmpresaId = user?.activeEmpresaId;
  // Caixa aberto neste computador (a mesma gaveta do Balcão, se usado aqui).
  const { turno, ultimo, pronto: turnoLido, recarregar: recarregarTurno } = useTurno(activeEmpresaId);
  const [verCaixa, setVerCaixa] = useState(false);
  const turnoMudou = useCallback(async () => {
    await recarregarTurno();
    void enviarTurnos().then(recarregarTurno);
  }, [recarregarTurno]);
  useEffect(() => { void enviarTurnos().then(recarregarTurno); }, [recarregarTurno]); // o que ficou sem internet
  // Origem da venda à ordem = qualquer empresa ativa do grupo (não só as do
  // caixa). Ex.: caixa da Cimento aciona o estoque da Tramontin.
  const [grupoEmpresas, setGrupoEmpresas] = useState<{ id: string; nome: string }[]>([]);
  const [origemSel, setOrigemSel] = useState("");      // A2: marcar à ordem no caixa
  const [precoTransf, setPrecoTransf] = useState("");  // preço de transferência (total)
  // Crédito (vale) do cliente: saldo disponível + quanto abater nesta venda.
  const [creditoSaldo, setCreditoSaldo] = useState(0);
  const [creditoUsadoStr, setCreditoUsadoStr] = useState("");

  const [concluindo, setConcluindo] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState<{ numero: string; troco: number | null; print: PedidoPrintData | null; vale: PedidoPrintData | null; pendente: string | null; pedidoId: string; documento: string } | null>(null);
  const [nota, setNota] = useState<string>(DOCUMENTO_PADRAO);

  const [descTxt, setDescTxt] = useState("");
  const [descAlvo, setDescAlvo] = useState(""); // "" = pedido inteiro; senão, id da linha
  const [descPct, setDescPct] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [maisOpcoes, setMaisOpcoes] = useState(false);
  const [permiteCredito, setPermiteCredito] = useState(true);
  const [resumo, setResumo] = useState<{ formas: { forma: string; valor: number }[]; total: number } | null>(null);
  const carregarResumo = useCallback(() => {
    fetch("/api/pdv/resumo").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setResumo(j.data); }).catch(() => {});
  }, []);

  const buscaRef = useRef(busca);
  buscaRef.current = busca;

  const carregarFila = useCallback(async (comSpinner = false) => {
    if (comSpinner) setFilaLoading(true);
    try {
      const res = await fetch(`/api/pedidos-venda?pdv=1&limit=100&q=${encodeURIComponent(buscaRef.current)}`);
      const j = await res.json();
      if (res.ok) setFila(j.data ?? []);
    } catch { /* mantém a fila atual */ }
    finally { if (comSpinner) setFilaLoading(false); }
  }, []);

  // primeira carga + busca (debounce) + poll leve
  useEffect(() => {
    const t = setTimeout(() => carregarFila(true), busca ? 300 : 0);
    return () => clearTimeout(t);
  }, [busca, carregarFila]);
  // Poll da fila a cada 30s, só com a aba visível (a carga inicial e a busca
  // ficam no efeito acima; ao voltar para a aba atualiza na hora).
  const pollFila = useCallback(() => carregarFila(false), [carregarFila]);
  // Tempo real: a pré-venda manda o pedido e ele aparece aqui em segundos.
  usePollingVisivel(pollFila, 5_000, true, false);

  /** Enter no campo: puxa o pedido pelo código do vendedor (B1-0042, 1-42) ou número. */
  async function puxarPorCodigo() {
    const codigo = codigoBalcao(busca);
    if (!codigo) return;
    setBusca(codigo);
    const res = await fetch(`/api/pedidos-venda?pdv=1&limit=5&q=${encodeURIComponent(codigo)}`).catch(() => null);
    const j = await res?.json().catch(() => null);
    const achados: FilaPedido[] = j?.data ?? [];
    const exato = achados.find((p) => p.pdvNumero === codigo || p.numero === codigo) ?? (achados.length === 1 ? achados[0] : null);
    if (exato) void selecionar(exato.id);
    else setErro(achados.length ? "Mais de um pedido com esse código. Escolha na lista." : `Nenhum pedido aberto com o código ${codigo}.`);
  }

  // cadastros (uma vez)
  useEffect(() => {
    carregarResumo();
    fetch("/api/pdv/config").then((r) => (r.ok ? r.json() : null)).then((j) => setPermiteCredito(j?.data?.config?.permiteCredito ?? true)).catch(() => {});
    fetch("/api/suprimentos/locais-estoque").then((r) => r.json()).then((j) => {
      const ls = Array.isArray(j) ? j : (j.data ?? []);
      setLocais(ls);
      const salvo = localStorage.getItem("pdv_local");
      if (salvo && ls.some((l: { id: string }) => l.id === salvo)) setLocalId(salvo);
      else if (ls.length === 1) setLocalId(ls[0].id);
      else setMaisOpcoes(true); // primeira vez: o local precisa ser escolhido
    }).catch(() => {});
    fetch("/api/suprimentos/formas-pagamento").then((r) => r.json()).then((j) => setFormas(Array.isArray(j) ? j : (j.data ?? []))).catch(() => {});
    fetch("/api/financeiro/contas").then((r) => r.json()).then((j) => setContas(Array.isArray(j) ? j : (j.data ?? []))).catch(() => {});
    fetch("/api/empresa/grupo").then((r) => r.json()).then((j) => setGrupoEmpresas(j.data ?? [])).catch(() => {});
  }, [carregarResumo]);

  async function selecionar(id: string) {
    setSelecionadoId(id);
    setSucesso(null);
    setErro("");
    setData(hojeInput());
    setOrigemSel("");
    setPrecoTransf("");
    setDescTxt("");
    setDescAlvo("");
    setCreditoUsadoStr("");
    setCreditoSaldo(0);
    setPedidoLoading(true);
    try {
      const res = await fetch(`/api/pedidos-venda/${id}`);
      const j = await res.json();
      if (res.ok) {
        setPedido(j.data);
        setNota(["INTERNO", "NFCE", "NFE"].includes(j.data?.documentoFiscal) ? j.data.documentoFiscal : DOCUMENTO_PADRAO);
        // Saldo de crédito (vale) do cliente — pode ser abatido nesta venda.
        const cliId = j.data?.cliente?.id;
        let saldo = 0;
        if (cliId) saldo = await fetch(`/api/comercial/creditos?clienteId=${cliId}`).then((r) => r.json()).then((cj) => cj.saldo ?? 0).catch(() => 0);
        setCreditoSaldo(saldo);
        // Recebimento puxa a data de emissão (pagamento na hora); editável.
        setData(dataInput(j.data?.dataEmissao));
        const tot = decimalToNumber(j.data?.valorTotal ?? 0);
        // Já recebido no balcão: repete exatamente o que foi recebido lá.
        const rec: RecebidoNoBalcao | null = j.data?.pdvRecebimento ?? null;
        if (rec) {
          setData(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(rec.recebidoEm)));
          setLocalId(rec.localEstoqueId);
          if (rec.credito) setCreditoUsadoStr(Math.min(rec.credito, saldo).toFixed(2).replace(".", ","));
          setPagamentos(rec.pagamentos.map((p) => ({
            ...novaLinhaPagamento(p.forma, p.contaBancariaId ?? "", p.valor.toFixed(2).replace(".", ",")),
            ...(p.maquinetaId ? { maquinetaId: p.maquinetaId } : {}),
          })));
          return;
        }
        // Crédito escolhido no balcão: vale até o saldo de AGORA (o aparelho podia
        // estar sem internet); o que o saldo não cobrir volta para a cobrança.
        const previstos: { forma: string; valor: unknown }[] = j.data?.pagamentos ?? [];
        const pedidoEmCredito = previstos.filter((p) => p.forma === FORMA_CREDITO).reduce((s, p) => s + decimalToNumber(p.valor), 0);
        const abate = Math.min(pedidoEmCredito, saldo, tot);
        const faltou = Math.round((pedidoEmCredito - abate) * 100) / 100;
        if (pedidoEmCredito > 0) {
          setCreditoUsadoStr(abate > 0 ? abate.toFixed(2).replace(".", ",") : "");
          if (faltou > 0) setErro(`O saldo de crédito do cliente agora é ${formatBRL(saldo)}. Faltam ${formatBRL(faltou)}: cobre em outra forma.`);
        }
        const pags = previstos.filter((p) => p.forma !== FORMA_CREDITO);
        if (pags.length === 1 && faltou > 0) pags[0] = { ...pags[0], valor: decimalToNumber(pags[0].valor) + faltou };
        if (pags.length > 0) {
          // Pré-carrega as formas previstas no pedido (vendedor já definiu); o
          // caixa só confirma. A conta default segue a forma: dinheiro → Caixa;
          // eletrônica fica vazia para o caixa escolher o banco de destino.
          setPagamentos(pags.map((p) =>
            novaLinhaPagamento(p.forma, contaPadraoParaForma(p.forma, formas, contas), decimalToNumber(p.valor).toFixed(2).replace(".", ",")),
          ));
        } else {
          // Sem pagamentos previstos: 1 linha com o total e a forma do pedido.
          const forma = pedidoEmCredito > 0 ? "" : j.data?.formaPagamento ?? "";
          const aCobrar = tot - abate;
          setPagamentos([novaLinhaPagamento(
            forma,
            contaPadraoParaForma(forma, formas, contas),
            aCobrar > 0 ? aCobrar.toFixed(2).replace(".", ",") : "",
          )]);
        }
      }
    } finally { setPedidoLoading(false); }
  }

  // Desconto do caixa: o servidor divide entre os itens e devolve o pedido pronto
  // para cobrar. `valor` é o desconto do alvo (pedido inteiro ou um
  // produto), não um acréscimo; 0 tira.
  async function aplicarDesconto(valor: number) {
    if (!pedido) return;
    setAplicando(true); setErro("");
    try {
      const res = await fetch(`/api/pdv/pedidos/${pedido.id}/desconto`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ desconto: valor, ...(descAlvo ? { itemId: descAlvo } : {}) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErro(j.error ?? "Não foi possível aplicar o desconto."); return; }
      await selecionar(pedido.id);
      void carregarFila(false);
    } catch { setErro("Sem conexão. Tente de novo."); }
    finally { setAplicando(false); }
  }

  // Abater crédito muda o que falta pagar: com uma forma só, ajusta o valor dela.
  function mudarCredito(texto: string) {
    setCreditoUsadoStr(texto);
    const abate = Math.min(Math.max(0, parseValorBR(texto) || 0), creditoSaldo, total);
    setPagamentos((ls) => ls.length === 1 ? [{ ...ls[0], valor: Math.max(0, total - abate).toFixed(2).replace(".", ",") }] : ls);
  }

  async function imprimir(print: PedidoPrintData) {
    try {
      await printEscPosUSB(buildPedidoEscPos(print, 48));
    } catch {
      // qualquer falha do WebUSB → diálogo do navegador formatado em 80mm
      try { printPedidoTermicaDialog(print); } catch { /* reimpressão disponível no pedido */ }
    }
  }

  async function confirmarPagamento() {
    if (!pedido) return;
    // O que o balcão já recebeu está no caixa de lá: aqui só falta registrar.
    const doBalcao = !!pedido.pdvRecebimento;
    if (!turno && !doBalcao) { setVerCaixa(true); return; }
    if (!localId) { setMaisOpcoes(true); setErro("Informe o local de estoque da retirada."); return; }
    const total = decimalToNumber(pedido.valorTotal);
    // Cartão (crédito/débito) exige a maquineta — a conta da administradora e
    // a taxa derivam dela (venda no cartão = troca de credor).
    const cartaoSemMaq = alvoCash > 0.001 ? pagamentoCartaoSemMaquineta(pagamentos, formas) : undefined;
    if (cartaoSemMaq) {
      setErro(`Selecione a maquineta para "${cartaoSemMaq.forma}" — sem maquineta cadastrada, cadastre em Financeiro → Cartões.`);
      return;
    }
    if (alvoCash > 0.001 && !pagamentosValidos(pagamentos, formas, alvoCash, true)) {
      setErro("Confira as formas de pagamento — a soma precisa cobrir o total (troco só em dinheiro).");
      return;
    }
    const contaRuim = alvoCash > 0.001 ? pagamentoContaInvalida(pagamentos, formas, contas) : undefined;
    if (contaRuim) {
      setErro(`Selecione a conta bancária de destino para "${contaRuim.forma || "a forma eletrônica"}" — formas que não são dinheiro não podem cair no Caixa em Dinheiro.`);
      return;
    }
    setConcluindo(true);
    setErro("");
    try {
      const res = await enviarPermitindoSaldoNegativo((permitirSaldoNegativo) =>
        fetch(`/api/pedidos-venda/${pedido.id}/balcao`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            localEstoqueId: localId,
            pagamentos: alvoCash > 0.001 ? pagamentosPayload(pagamentos, formas) : [],
            dataRecebimento: data || null,
            permitirSaldoNegativo,
            ...(turno && !doBalcao ? { pdvTurnoId: turno.chave } : {}),
            // Venda à ordem marcada aqui no caixa (se o pedido ainda não era).
            ...(origemSel && !jaAOrdem ? {
              estoqueOrigemEmpresaId: origemSel,
              precoTransferencia: precoTransf ? parseDecimal(precoTransf) : undefined,
            } : {}),
            // Crédito (vale) do cliente abatido nesta venda.
            ...(creditoUsadoNum > 0 ? { creditoUsado: creditoUsadoNum } : {}),
            documentoFiscal: nota,
          }),
        }),
      );
      if (!res) return; // usuário recusou o aviso de saldo negativo
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErro(j.error ?? "Não foi possível concluir a venda."); return; }

      localStorage.setItem("pdv_local", localId);
      if (turno && !doBalcao && alvoCash > 0.001) {
        const entradas = entradasDaVenda(pedido.id, pagamentos.map((l) => ({ forma: l.forma, valor: parseValorBR(l.valor) })), alvoCash,
          (forma) => formas.find((f) => f.nome === forma)?.tipo === "DINHEIRO");
        await mudarTurno(turno.chave, (t) => (t.fechamento ? null : { ...t, entradas: [...t.entradas, ...entradas] }));
        void recarregarTurno();
      }
      const pago = pagamentos.reduce((s, l) => s + parseValorBR(l.valor), 0);
      const troco = alvoCash > 0.001 && pago > alvoCash + 0.001 ? pago - alvoCash : null;
      const print: PedidoPrintData | null = j.data?.print ?? null;
      const valeImpresso: PedidoPrintData | null = j.data?.vale?.print ?? null;
      const pendente = [
        j.data?.vale?.minutaNumero ? `Retirada no depósito: ${j.data.vale.minutaNumero}` : "",
        j.data?.entregaMinuta ? `Entrega: ${j.data.entregaMinuta} (Agenda de Entregas)` : "",
      ].filter(Boolean).join(" · ") || null;

      setSucesso({ numero: pedido.numero, troco, print, vale: valeImpresso, pendente, pedidoId: pedido.id, documento: nota });
      setPedido(null);
      setSelecionadoId(null);
      setFila((prev) => prev.filter((p) => p.id !== pedido.id));
      carregarResumo();

      if (print) await imprimir(print); // cupom sai automaticamente
      if (valeImpresso) await imprimir(valeImpresso); // vale-retirada do depósito
    } finally {
      setConcluindo(false);
    }
  }

  const total = pedido ? decimalToNumber(pedido.valorTotal) : 0;
  const d = (v: unknown) => decimalToNumber(v ?? 0);
  const descPedido = pedido ? round2(pedido.itens.reduce((s, i) => s + d(i.descontoPdv), 0)) : 0;
  const itemAlvo = pedido?.itens.find((i) => i.id === descAlvo);
  const descAtual = itemAlvo ? d(itemAlvo.descontoPdvItem) : descPedido;
  // Base do %: o produto cheio, ou o pedido já sem os descontos por produto.
  const descBase = itemAlvo ? d(itemAlvo.valorTotal) + d(itemAlvo.descontoPdv) + d(itemAlvo.descontoPdvItem) : total + descPedido;
  const descNum = parseDecimal(descTxt) || 0;
  const descNovo = descPct ? round2((descBase * descNum) / 100) : round2(descNum);
  // Crédito abatido (limitado ao saldo e ao total) → o caixa cobre o restante.
  const creditoUsadoNum = Math.min(Math.max(0, parseValorBR(creditoUsadoStr) || 0), creditoSaldo, total);
  const alvoCash = Math.max(0, Math.round((total - creditoUsadoNum) * 100) / 100);
  const pagoNum = pagamentos.reduce((s, l) => s + parseValorBR(l.valor), 0);
  const pagamentoOk = alvoCash <= 0.001 ? true : pagamentosValidos(pagamentos, formas, alvoCash, true);

  // Venda à ordem: marcada no pedido OU escolhida aqui no caixa (origemSel).
  const aOrdemEmpresa = pedido?.estoqueOrigemEmpresa ?? null;
  const jaAOrdem = !!aOrdemEmpresa;
  const origemEfetivaId = aOrdemEmpresa?.id || origemSel || "";
  const aOrdem = !!origemEfetivaId;
  const origemNome = aOrdemEmpresa
    ? (aOrdemEmpresa.nomeFantasia || aOrdemEmpresa.razaoSocial)
    : (grupoEmpresas.find((e) => e.id === origemSel)?.nome ?? "");

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title="Caixa"
        subtitle="Receba os pedidos do balcão. O cupom sai na impressora térmica."
        breadcrumbs={[{ label: "PDV" }, { label: "Caixa" }]}
        action={<div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2">{resumo && (
          <dl className="flex flex-wrap justify-end gap-x-6 gap-y-1">
            {[...resumo.formas, { forma: "Recebido hoje", valor: resumo.total }].map((r) => (
              <div key={r.forma} className="text-right"><dt className="text-xs text-muted-foreground">{r.forma}</dt><dd className="text-base font-bold tabular-nums">{formatBRL(r.valor)}</dd></div>
            ))}
          </dl>
        )}
        {turnoLido && <Button variant={turno ? "outline" : "default"} onClick={() => setVerCaixa(true)}>{turno ? "Caixa aberto" : "Abrir caixa"}</Button>}
        </div>}
      />

      <Dialog open={verCaixa} onOpenChange={setVerCaixa}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-6 text-base sm:max-w-xl">
          <DialogTitle className="sr-only">Caixa deste computador</DialogTitle>
          {activeEmpresaId && user && (
            <CaixaDoTurno empresaId={activeEmpresaId} aparelho={`Caixa de ${user.nome}`} operador={user.nome} turno={turno} ultimo={ultimo}
              contas={contas.filter((c) => c.ativo !== false && !c.compensacao)} aoMudar={turnoMudou} aoAbrir={() => setVerCaixa(false)} />
          )}
        </DialogContent>
      </Dialog>

      <div className="flex-1 min-h-0 px-8 pb-8 grid grid-cols-[340px_1fr] gap-4">
        {/* ── Fila de pedidos abertos ─────────────────────────────────────── */}
        <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0">
          <div className="p-3 border-b border-border space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-foreground">Pedidos abertos</h2>
              <button onClick={() => carregarFila(true)} className="p-1.5 rounded-md text-muted-foreground hover:text-muted-foreground hover:bg-muted" title="Atualizar fila">
                <RefreshCw className={cn("w-4 h-4", filaLoading && "animate-spin")} />
              </button>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void puxarPorCodigo(); } }}
                placeholder="Código do vendedor (B1-42) + Enter, ou cliente"
                className="w-full h-9 rounded-lg border border-border pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-gray-50">
            {fila.length === 0 && !filaLoading && (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">Nenhum pedido aberto para o caixa.</p>
            )}
            {fila.map((p) => (
              <button
                key={p.id}
                onClick={() => selecionar(p.id)}
                className={cn(
                  "w-full text-left px-4 py-3 hover:bg-info/10 transition-colors",
                  selecionadoId === p.id && "bg-info/10 border-l-2 border-blue-600",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-foreground">{p.numero}</span>
                  <span className="text-sm font-bold text-foreground tabular-nums">{formatBRL(decimalToNumber(p.valorTotal))}</span>
                </div>
                <div className="flex justify-between gap-2 text-xs text-muted-foreground mt-0.5">
                  <span className="truncate">{p.cliente.nomeFantasia || p.cliente.razaoSocial}</span>
                  {p.pdvNumero && <span className="whitespace-nowrap">{p.pdvNumero}</span>}
                </div>
                {p.pdvRecebimento && <p className="mt-1 text-xs font-semibold text-warning">Já recebido no balcão: conferir</p>}
                {condPagamentoLabel(p) && (
                  <p className="text-[11px] text-muted-foreground/80 truncate mt-0.5">{condPagamentoLabel(p)}</p>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* ── Painel de cobrança ──────────────────────────────────────────── */}
        <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col min-h-0">
          {sucesso ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
              <CheckCircle2 className="w-14 h-14 text-emerald-500" />
              <p className="text-lg font-bold text-foreground">Venda {sucesso.numero} concluída</p>
              {sucesso.troco != null && (
                <p className="text-2xl font-bold text-warning">Troco: {formatBRL(sucesso.troco)}</p>
              )}
              <p className="text-sm text-muted-foreground">Recebimento lançado no caixa e cupom enviado para impressão.{sucesso.pendente ? " O que não saiu agora foi para a Expedição." : " Estoque baixado."}</p>
              {sucesso.pendente && <p className="text-sm font-medium text-foreground">{sucesso.pendente}</p>}
              <div className="flex gap-2 mt-2">
                {sucesso.print && (
                  <Button variant="outline" size="sm" onClick={() => sucesso.print && imprimir(sucesso.print)}>
                    <Printer className="w-4 h-4 mr-1.5" /> Reimprimir cupom
                  </Button>
                )}
                {sucesso.vale && (
                  <Button variant="outline" size="sm" onClick={() => sucesso.vale && imprimir(sucesso.vale)}>
                    <Printer className="w-4 h-4 mr-1.5" /> Vale-retirada
                  </Button>
                )}
                {emiteNoFiscal(sucesso.documento) && (
                  <Button variant="outline" size="sm" asChild>
                    <a href={linkEmitirNota(sucesso.pedidoId, sucesso.numero)} data-sem-popup>Emitir NF-e no Fiscal</a>
                  </Button>
                )}
                <Button size="sm" onClick={() => setSucesso(null)}>Próxima venda</Button>
              </div>
            </div>
          ) : !selecionadoId ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground/60">
              <Receipt className="w-14 h-14" />
              <p className="text-sm text-muted-foreground">Selecione um pedido na fila para cobrar.</p>
            </div>
          ) : pedidoLoading || !pedido ? (
            <div className="flex-1 flex items-center justify-center text-muted-foreground gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando pedido…
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Itens */}
              <div className="px-5 py-3 border-b border-border flex items-center justify-between">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-bold text-foreground">{pedido.numero}</p>
                  <p className="text-xs text-muted-foreground">
                    {pedido.cliente.nomeFantasia || pedido.cliente.razaoSocial}
                    {pedido.pdvNumero && `, balcão ${pedido.pdvNumero}`}
                    {!pedido.itens.some((i) => i.pdvSaida) && pedido.necessidadeEntrega && (pedido.necessidadeEntrega === "RETIRADA" ? ", retira agora" : ", entregar depois")}
                    {pedido.cpfNota && `, CPF na nota ${pedido.cpfNota}`}
                    {pedido.vendedor && `, vendedor ${pedido.vendedor.nome}`}
                    {pedido.comprador && `, comprador ${pedido.comprador}`}
                  </p>
                  {/* Informações de pagamento do pedido */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {pedido.necessidadePagamento && (
                      <span className={cn(
                        "inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold",
                        pedido.necessidadePagamento === "A_VISTA" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700",
                      )}>
                        {pedido.necessidadePagamento === "A_VISTA" ? "À vista" : "A prazo"}
                      </span>
                    )}
                    {pedido.condicaoPagamento && pedido.condicaoPagamento.trim() && (
                      <span><span className="font-medium text-foreground">Condição:</span> {pedido.condicaoPagamento.trim()}</span>
                    )}
                    {pedido.formaPagamento && (
                      <span><span className="font-medium text-foreground">Forma:</span> {pedido.formaPagamento}</span>
                    )}
                  </div>
                </div>
                <p className="text-3xl font-bold text-foreground tabular-nums shrink-0">{formatBRL(total)}</p>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-2">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-gray-50">
                    {pedido.itens.map((i) => (
                      <tr key={i.id}>
                        <td className="py-1.5 text-foreground">
                          {i.item.descricao}
                          {d(i.descontoPdvItem) > 0 && <span className="ml-2 text-xs text-muted-foreground">desconto {formatBRL(d(i.descontoPdvItem))}</span>}
                          {i.pdvSaida && i.pdvSaida !== "AGORA" && <span className="ml-2 rounded-full bg-warning/15 px-1.5 py-0.5 text-[11px] font-semibold text-warning">{ROTULO_SAIDA[i.pdvSaida]}</span>}
                        </td>
                        <td className="py-1.5 text-right text-xs text-muted-foreground whitespace-nowrap">
                          {decimalToNumber(i.quantidade).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {i.item.unidade?.sigla || i.item.unidadeMedida} × {formatBRL(decimalToNumber(i.precoUnitario))}
                        </td>
                        <td className="py-1.5 text-right font-medium text-foreground tabular-nums w-28">{formatBRL(decimalToNumber(i.valorTotal))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Cobrança */}
              <div className="border-t border-border px-5 py-4 space-y-3 bg-muted/60 rounded-b-xl">
                {erro && <p className="text-sm text-danger bg-danger/10 px-3 py-2 rounded-lg">{erro}</p>}

                <button type="button" aria-expanded={maisOpcoes} onClick={() => setMaisOpcoes((v) => !v)} className="min-h-9 text-sm font-semibold text-info hover:underline">
                  {maisOpcoes ? "Esconder opções" : "Mais opções: estoque, data e outra empresa"}
                </button>

                {/* Venda à ordem: estoque sai de outra empresa do grupo. */}
                {aOrdem && (
                  <div className="rounded-lg border border-violet-200 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/15 px-3 py-2 text-xs text-violet-800 dark:text-violet-300">
                    <span className="font-semibold">Venda à ordem</span> — o estoque sai de <span className="font-semibold">{origemNome}</span>.
                    O local abaixo é só onde os movimentos são registrados nesta empresa.
                  </div>
                )}
                {/* A2: marcar à ordem aqui no caixa (se o pedido ainda não era). */}
                {maisOpcoes && !jaAOrdem && grupoEmpresas.length > 1 && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      Estoque de outra empresa (à ordem)
                      <ComboboxWithCreate
                        value={origemSel}
                        onChange={(v) => setOrigemSel(v)}
                        noneLabel="— Esta empresa (normal) —"
                        triggerClassName="h-10 rounded-lg font-normal normal-case"
                        options={grupoEmpresas.filter((e) => e.id !== activeEmpresaId).map((e) => ({ value: e.id, label: e.nome }))}
                      />
                    </label>
                    {origemSel && (
                      <label className="space-y-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                        Preço de transferência (total) <span className="font-normal normal-case text-muted-foreground">(opcional)</span>
                        <input inputMode="decimal" value={precoTransf} onChange={(e) => setPrecoTransf(e.target.value.replace(/[^0-9.,]/g, ""))} placeholder="0,00" className="w-full h-10 rounded-lg border border-border px-2 text-sm font-normal text-right bg-card focus:outline-none focus:ring-2 focus:ring-blue-500" />
                      </label>
                    )}
                  </div>
                )}

                {maisOpcoes && <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {aOrdem ? `Local p/ registro${origemNome ? "" : ""} *` : "Local de estoque *"}
                    <ComboboxWithCreate
                      value={localId}
                      onChange={(v) => setLocalId(v)}
                      noneLabel="— Selecionar —"
                      triggerClassName="h-10 rounded-lg font-normal normal-case"
                      options={locais.map((l) => ({ value: l.id, label: l.nome }))}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Data do recebimento
                    <DatePicker value={data} onChange={(v) => setData(v)} className="w-full" />
                  </label>
                </div>}

                {pedido.pdvRecebimento && (
                  <div className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-foreground">
                    <p className="font-semibold">O balcão já recebeu este pagamento. Não cobre o cliente de novo.</p>
                    <p>{pedido.pdvRecebimento.pagamentos.map((p) => `${p.forma} ${formatBRL(p.valor)}`).join(", ")}. Corrija o que faltou e confirme para registrar.</p>
                    {pedido.pdvRecebimento.motivo && <p className="text-muted-foreground">Motivo: {pedido.pdvRecebimento.motivo}</p>}
                  </div>
                )}
                {pedido.observacoes && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-foreground whitespace-pre-line">{pedido.observacoes}</p>}

                {/* Desconto no pedido (só antes de receber). */}
                {pedido.status === "ORCAMENTO" && !pedido.pdvRecebimento && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <label htmlFor="desconto-caixa" className="mr-auto font-semibold text-foreground">
                      Desconto {descAtual > 0 && <span className="font-normal text-muted-foreground">dado: {formatBRL(descAtual)}</span>}
                    </label>
                    <SelectMenu title="Onde dar o desconto" value={descAlvo} onChange={(v) => { setDescAlvo(v); setDescTxt(""); }} triggerClassName="h-9 max-w-52 rounded-lg"
                      options={[{ value: "", label: "Pedido inteiro" }, ...pedido.itens.map((i) => ({ value: i.id, label: i.item.descricao }))]} />
                    {descAtual > 0 && <Button type="button" variant="ghost" size="sm" disabled={aplicando} onClick={() => aplicarDesconto(0)}>Tirar</Button>}
                    <Button type="button" size="sm" variant={descPct ? "outline" : "secondary"} aria-pressed={!descPct} onClick={() => { setDescPct(false); setDescTxt(""); }}>R$</Button>
                    <Button type="button" size="sm" variant={descPct ? "secondary" : "outline"} aria-pressed={descPct} onClick={() => { setDescPct(true); setDescTxt(""); }}>%</Button>
                    <input id="desconto-caixa" inputMode="decimal" placeholder="0" value={descTxt} onChange={(e) => setDescTxt(e.target.value.replace(/[^0-9.,]/g, ""))}
                      onKeyDown={(e) => { if (e.key === "Enter" && descNovo > 0 && !aplicando) void aplicarDesconto(descNovo); }}
                      className="h-9 w-24 rounded-lg border border-border bg-card px-2 text-right" />
                    <Button type="button" size="sm" disabled={aplicando || descNovo <= 0} onClick={() => aplicarDesconto(descNovo)}>{aplicando ? "Aplicando…" : "Aplicar"}</Button>
                  </div>
                )}

                {/* Crédito do cliente: uma forma de pagamento (total ou parcial). */}
                {permiteCredito && creditoSaldo > 0 && (
                  <div className={cn("flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2", creditoUsadoStr ? "border-primary bg-info/10" : "border-border bg-card")}>
                    <label className="flex min-h-9 flex-1 cursor-pointer items-center gap-3 text-sm font-semibold text-foreground">
                      <input type="checkbox" className="h-4 w-4" checked={creditoUsadoStr !== ""}
                        onChange={(e) => mudarCredito(e.target.checked ? Math.min(creditoSaldo, total).toFixed(2).replace(".", ",") : "")} />
                      Crédito do cliente <span className="font-normal text-muted-foreground">saldo {formatBRL(creditoSaldo)}</span>
                    </label>
                    {creditoUsadoStr !== "" && (
                      <label className="flex items-center gap-2 text-sm text-muted-foreground">Abater R$
                        <input inputMode="decimal" value={creditoUsadoStr} onChange={(e) => mudarCredito(e.target.value.replace(/[^0-9.,]/g, "") || "0")} className="h-9 w-32 rounded-lg border border-border bg-card px-2 text-right text-sm text-foreground" />
                      </label>
                    )}
                  </div>
                )}
                {creditoUsadoNum > 0 && alvoCash > 0.001 && <p className="text-sm text-muted-foreground">Faltam {formatBRL(alvoCash)} em outra forma:</p>}

                {/* Formas de pagamento (misto: PIX + dinheiro etc.) */}
                {alvoCash > 0.001 && <PagamentosInput linhas={pagamentos} setLinhas={setPagamentos} formas={formas} contas={contas} total={alvoCash} usarMaquinetas />}
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-semibold text-foreground">Documento</span>
                  <SelectMenu value={nota} onChange={setNota} triggerClassName="h-9 w-72 rounded-lg" title="Documento"
                    options={opcoesDocumento(pedido.cliente.id === CONSUMIDOR_FINAL_ID)} />
                  <span className="text-xs text-muted-foreground">{avisoDocumento(nota)}</span>
                </div>

                {descTxt !== "" && <p className="text-sm text-muted-foreground">Aplique ou apague o desconto digitado antes de confirmar.</p>}
                <div className="flex items-center gap-3 pt-1">
                  <span className="text-sm text-muted-foreground">
                    Total <span className="font-bold text-foreground tabular-nums">{formatBRL(total)}</span>
                    {creditoUsadoNum > 0 && <span className="ml-2 text-teal-700 dark:text-teal-300">− crédito {formatBRL(creditoUsadoNum)} = <span className="font-semibold">{formatBRL(alvoCash)}</span></span>}
                  </span>
                  <div className="flex-1" />
                  <Button
                    onClick={confirmarPagamento}
                    disabled={concluindo || aplicando || descTxt !== "" || !pagamentoOk || (pagoNum <= 0 && creditoUsadoNum <= 0)}
                    className="h-12 px-6 bg-emerald-600 hover:bg-emerald-700 text-base font-bold"
                  >
                    {concluindo ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Printer className="w-5 h-5 mr-2" />}
                    {concluindo ? "Concluindo..." : turnoLido && !turno && !pedido.pdvRecebimento ? "Abrir o caixa para receber" : "Confirmar pagamento e imprimir"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
