"use client";

// Programa do PDV › Caixa: pedidos esperando pagamento. O cliente chega com o
// número impresso, o caixa digita e recebe. Sem internet, mostra a fila da
// última atualização e o pagamento vai para o ERP depois.
import { useCallback, useEffect, useRef, useState } from "react";
import { cn, formatBRL } from "@/lib/utils";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { CaixaFechadoError, JaRecebidoError, salvarRecebimento } from "@/lib/pdv/banco";
import { diaSP, FORMA_CREDITO, round2 } from "@/lib/pdv/calculo";
import { lerPdv } from "@/lib/pdv/leitura";
import { ehDinheiro, trocoDe } from "@/lib/pdv/recebimento";
import { entradasDaVenda } from "@/lib/pdv/turno";
import { DOCUMENTO_PADRAO, avisoDocumento, emiteNoFiscal, linkEmitirNota, opcoesDocumento } from "@/lib/pdv/documento";
import { saidaDe } from "@/lib/pdv/recebimento";
import { vale } from "@/lib/pdv/vale";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import SelectMenu from "@/components/shared/SelectMenu";
import type { DocumentoFiscal, PdvDados, PdvPedidoFila, PdvRecebimento, PdvRecebimentoLocal } from "@/lib/pdv/tipos";
import Guardado from "./Guardado";
import Receber from "./Receber";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

const SAIDA = { AGORA: "", DEPOSITO: "Retira no depósito", ENTREGA: "Entrega" } as const;
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

async function imprimir(p: PedidoPrintData) {
  try { await printEscPosUSB(buildPedidoEscPos(p, 48)); }
  catch { try { printPedidoTermicaDialog(p); } catch { /* "Imprimir de novo" continua na tela */ } }
}

const temVale = (r: PdvRecebimentoLocal) => r.pedido.itens.some((i) => saidaDe(i, r.pedido.entrega) === "DEPOSITO");
const valeDe = (r: PdvRecebimentoLocal) => vale(r.print, r.pedido.pdvNumero ?? r.pedido.numero, (i) => saidaDe(r.pedido.itens[i], r.pedido.entrega) === "DEPOSITO");

export default function FilaDoCaixa({ dados, conectado, turnoId, recebimentos, abrirCaixa, aoReceber }: {
  dados: PdvDados; conectado: boolean; turnoId: string | null; recebimentos: PdvRecebimentoLocal[]; abrirCaixa: () => void; aoReceber: () => void;
}) {
  const caixa = dados.caixa!;
  const [fila, setFila] = useState<PdvPedidoFila[] | null>(null);
  const [guardado, setGuardado] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<PdvPedidoFila | null>(null);
  const [nota, setNota] = useState<DocumentoFiscal>(DOCUMENTO_PADRAO);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [pronto, setPronto] = useState<PdvRecebimentoLocal | null>(null);
  const buscaRef = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    const r = await lerPdv<PdvPedidoFila[]>(`/api/pdv/fila?terminalId=${encodeURIComponent(dados.terminal.id)}`);
    if (r.ok) { setFila(r.data); setGuardado(r.guardado); setErro(""); } else setErro(r.erro);
  }, [dados.terminal.id]);
  useEffect(() => { void carregar(); }, [carregar, conectado]);
  usePollingVisivel(carregar, 30_000, conectado && !sel, false);

  const recebidos = new Set(recebimentos.map((r) => r.pedidoId));
  const termo = semAcento(q.trim()), numero = termo.replace(/\D/g, "").replace(/^0+/, "");
  const abertos = (fila ?? []).filter((p) => !recebidos.has(p.id));
  // "84" acha o PV-0084 e o B1-0084; nome procura pelo cliente.
  const doNumero = (p: PdvPedidoFila) => !!numero && [p.numero, p.pdvNumero].some((n) => n && n.split("-").pop()!.replace(/^0+/, "") === numero);
  const lista = !termo ? abertos : abertos.filter((p) => doNumero(p) || semAcento(`${p.numero} ${p.pdvNumero ?? ""} ${p.clienteNome}`).includes(termo));
  const abrir = (p: PdvPedidoFila) => { setSel(p); setNota(DOCUMENTO_PADRAO); setErro(""); setQ(""); };

  async function confirmar(p: PdvPedidoFila, rec: PdvRecebimento) {
    if (!turnoId) return;
    setSalvando(true); setErro("");
    const aPagar = round2(p.total - p.credito), troco = trocoDe(rec, aPagar);
    const chave = crypto.randomUUID();
    const print: PedidoPrintData = {
      numero: p.numero, status: "CONFIRMADO", dataEmissao: `${diaSP(new Date())}T00:00:00.000Z`, condicaoPagamento: p.condicao,
      formaPagamento: [p.credito > 0 ? `${FORMA_CREDITO} ${formatBRL(p.credito)}` : "", ...rec.pagamentos.map((x) => (rec.pagamentos.length > 1 ? `${x.forma} ${formatBRL(x.valor)}` : x.forma))].filter(Boolean).join(" + "),
      vendedor: null, observacoes: [p.observacoes, ...p.itens.filter((i) => saidaDe(i, p.entrega) !== "AGORA").map((i) => `${SAIDA[saidaDe(i, p.entrega)]}: ${i.descricao}`), `RECEBIDO${troco > 0 ? ` - troco ${formatBRL(troco)}` : ""}`].filter(Boolean).join("\n"),
      valorProdutos: round2(p.total - (p.frete ?? 0)), valorDesconto: 0, valorFrete: p.frete ?? 0, valorTotal: p.total, empresa: dados.empresa,
      cliente: { razaoSocial: p.clienteNome, nomeFantasia: null, cpfCnpj: p.cpfNota ?? null, logradouro: null, numero: null, bairro: null, cidade: null, estado: null, telefone: null },
      itens: p.itens.map((i) => ({ codigo: i.codigo, descricao: i.descricao, un: i.un, quantidade: i.quantidade, precoUnitario: i.precoUnitario, valorDesconto: i.valorDesconto, valorTotal: i.valorTotal })),
    };
    const novo: PdvRecebimentoLocal = { pedidoId: p.id, chave, terminalId: dados.terminal.id, situacao: "PENDENTE", pedido: p, recebimento: { ...rec, turnoId, documentoFiscal: nota }, credito: p.credito, print };
    try {
      await salvarRecebimento(novo, turnoId, entradasDaVenda(chave, rec.pagamentos, aPagar, (f) => ehDinheiro(f, caixa)));
      setPronto(novo); setSel(null);
      aoReceber();
      await imprimir(print);
      if (temVale(novo)) void imprimir(valeDe(novo));
    } catch (e) {
      setErro(e instanceof JaRecebidoError ? "Este pedido já foi recebido neste aparelho." : e instanceof CaixaFechadoError ? "O caixa foi fechado. Volte e abra o caixa para receber." : "Não foi possível gravar neste aparelho. Tente de novo.");
    } finally { setSalvando(false); }
  }

  if (pronto) {
    const atual = recebimentos.find((r) => r.pedidoId === pronto.pedidoId) ?? pronto;
    const troco = trocoDe(atual.recebimento, round2(atual.pedido.total - atual.credito));
    return (
      <section className="space-y-5 rounded-xl border border-border bg-card p-6">
        <h2 className="text-2xl font-bold">{atual.pedido.numero} recebido</h2>
        {troco > 0 && <p className="flex items-center justify-between rounded-lg bg-green-100 px-4 py-3 text-lg font-semibold text-green-800 dark:bg-green-500/20 dark:text-green-200"><span>Troco</span><span className="text-3xl tabular-nums">{formatBRL(troco)}</span></p>}
        <p aria-live="polite" className={atual.conferir ? "rounded-lg bg-amber-100 p-3 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "text-muted-foreground"}>
          {atual.conferir ?? (atual.situacao === "ENVIADO" ? "Estoque e caixa já registrados no ERP." : atual.erro ?? "Salvo neste aparelho. O ERP registra quando houver internet.")}
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" autoFocus onClick={() => { setPronto(null); void carregar(); }} className={cn(PRIMARIO, "min-h-12 flex-1")}>Próximo cliente</button>
          <button type="button" onClick={() => void imprimir(atual.print)} className={cn(SECUNDARIO, "min-h-12")}>Imprimir de novo</button>
          {temVale(atual) && <button type="button" onClick={() => void imprimir(valeDe(atual))} className={cn(SECUNDARIO, "min-h-12")}>Vale-retirada</button>}
          {emiteNoFiscal(atual.recebimento.documentoFiscal) && atual.situacao === "ENVIADO" && !atual.conferir && (
            <a href={linkEmitirNota(atual.pedidoId, atual.pedido.numero)} target="_blank" rel="noreferrer" className={cn(SECUNDARIO, "min-h-12")}>Emitir NF-e no Fiscal</a>
          )}
        </div>
      </section>
    );
  }

  if (sel) {
    const semCredito = sel.credito > 0 && !conectado;
    return (
      <section className="space-y-4">
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-xl font-bold">{sel.numero} <span className="font-normal text-muted-foreground">{[sel.pdvNumero, sel.clienteNome].filter(Boolean).join(", ")}</span></h2>
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {sel.itens.map((i, n) => (
              <li key={n} className="flex items-baseline gap-4 py-2">
                <span className="min-w-0 flex-1">{i.descricao}{SAIDA[saidaDe(i, sel.entrega)] && <span className="block text-sm font-semibold text-amber-800 dark:text-amber-200">{SAIDA[saidaDe(i, sel.entrega)]}</span>}</span><span className="text-muted-foreground">{i.quantidade.toLocaleString("pt-BR")} {i.un}</span>
                <span className="w-28 text-right font-semibold tabular-nums">{formatBRL(i.valorTotal)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted-foreground">{sel.itens.every((i) => saidaDe(i, sel.entrega) === "AGORA") ? "Leva tudo agora." : "O que não sai agora vai para a Expedição."}{(sel.frete ?? 0) > 0 && ` Frete: ${formatBRL(sel.frete!)}.`}{sel.cpfNota && ` CPF na nota: ${sel.cpfNota}.`}{sel.observacoes && <span className="block whitespace-pre-line">{sel.observacoes}</span>}</p>
        </div>
        {semCredito ? (
          <div className="space-y-3 rounded-xl border border-border bg-card p-5">
            <p>Este pedido usa {formatBRL(sel.credito)} de crédito do cliente, e o saldo só pode ser conferido com internet.</p>
            <button type="button" className={SECUNDARIO} onClick={() => setSel(null)}>Voltar</button>
          </div>
        ) : !turnoId ? (
          <button type="button" className={cn(PRIMARIO, "min-h-14 w-full text-lg")} onClick={abrirCaixa}>Abrir o caixa para receber</button>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-5">
              <span className="font-semibold">Documento</span>
              <SelectMenu title="Documento" value={nota} onChange={(v) => setNota(v as DocumentoFiscal)} triggerClassName="h-11 w-72 rounded-lg"
                options={opcoesDocumento(!sel.clienteId || sel.clienteId === CONSUMIDOR_FINAL_ID)} />
              <span className="text-sm text-muted-foreground">{avisoDocumento(nota)}</span>
            </div>
            <Receber key={sel.id} caixa={caixa} aPagar={round2(sel.total - sel.credito)} credito={sel.credito} formaInicial={caixa.formas.some((f) => f.nome === sel.forma) ? sel.forma! : ""}
            salvando={salvando} erro={erro} voltar={() => { setSel(null); setErro(""); buscaRef.current?.focus(); }} confirmar={(r) => void confirmar(sel, r)} />
          </>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <Guardado quando={guardado} />
      <form onSubmit={(e) => { e.preventDefault(); const exato = abertos.filter(doNumero); const p = exato.length === 1 ? exato[0] : lista.length === 1 ? lista[0] : null; if (p && !p.conferir) abrir(p); }}>
        <label htmlFor="pedido" className="block text-sm font-semibold">Número do pedido ou nome do cliente</label>
        <input id="pedido" ref={buscaRef} type="search" autoComplete="off" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: 84, e aperte Enter" className={cn(CAMPO, "mt-1.5 h-14 text-lg")} />
      </form>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!fila && !erro && <p className="text-muted-foreground">Carregando…</p>}
      {fila && lista.length === 0 && <p className="py-6 text-muted-foreground">{termo ? "Nenhum pedido em aberto com esse número ou nome." : "Nenhum pedido esperando pagamento."}</p>}
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card empty:hidden">
        {lista.map((p) => (
          <li key={p.id}>
            <button type="button" disabled={p.conferir} onClick={() => abrir(p)} className="flex min-h-16 w-full flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3 text-left hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed">
              <span className="w-28"><span className="block font-bold">{p.numero}</span><span className="text-sm text-muted-foreground">{p.pdvNumero}</span></span>
              <span className="min-w-0 flex-1 truncate">{p.clienteNome}{p.conferir && <span className="block text-sm font-semibold text-amber-800 dark:text-amber-200">Já recebido: conferir na tela Caixa do ERP</span>}</span>
              <span className="text-sm text-muted-foreground">{p.forma ?? (p.prazo ? "A prazo" : "")}</span>
              <span className="w-32 text-right text-lg font-bold tabular-nums">{formatBRL(p.total)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
