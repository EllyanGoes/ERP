"use client";

// Programa do PDV › Caixa: pedidos esperando pagamento. O cliente chega com o
// número impresso, o caixa digita e recebe. Sem internet, mostra a fila da
// última atualização, mais o que os aparelhos ligados à rede da loja acabaram de
// fazer, e o pagamento vai para o ERP depois.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn, formatBRL } from "@/lib/utils";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { CaixaFechadoError, JaRecebidoError, salvarRecebimento } from "@/lib/pdv/banco";
import { diaSP, FORMA_CREDITO, round2 } from "@/lib/pdv/calculo";
import { lerPdv } from "@/lib/pdv/leitura";
import { ehDinheiro, trocoDe } from "@/lib/pdv/recebimento";
import { pegarPedido, soltarPedido, useRede } from "@/lib/pdv/rede";
import { chaveDoPedido, juntarFila, type NaFila } from "@/lib/pdv/rede-dados";
import { entradasDaVenda } from "@/lib/pdv/turno";
import { DOCUMENTO_PADRAO, avisoDocumento, emiteNoFiscal, linkEmitirNota, opcoesDocumento } from "@/lib/pdv/documento";
import { saidaDe } from "@/lib/pdv/recebimento";
import { vale } from "@/lib/pdv/vale";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import SelectMenu from "@/components/shared/SelectMenu";
import type { DocumentoFiscal, PdvClienteNovo, PdvDados, PdvPedidoFila, PdvPedidoLocal, PdvRecebimento, PdvRecebimentoLocal } from "@/lib/pdv/tipos";
import Guardado from "./Guardado";
import Receber from "./Receber";
import ReceberMotorista, { useDinheiroDoMotorista } from "./ReceberMotorista";
import { TelaDoFiscal } from "./telas/Fiscal";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

const SAIDA = { DEPOSITO: "Retira", ENTREGA: "Entrega" } as const;
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

async function imprimir(p: PedidoPrintData) {
  try { await printEscPosUSB(buildPedidoEscPos(p, 48)); }
  catch { try { printPedidoTermicaDialog(p); } catch { /* "Imprimir de novo" continua na tela */ } }
}

// Vale só do que o vendedor liberou para retirar agora (minuta de retirada).
const temVale = (r: PdvRecebimentoLocal) => r.pedido.itens.some((i) => saidaDe(i, r.pedido.entrega) === "DEPOSITO" && (i.liberar ?? 1) > 0);
const valeDe = (r: PdvRecebimentoLocal) => vale(r.print, r.pedido.pdvNumero ?? r.pedido.numero, (i) => saidaDe(r.pedido.itens[i], r.pedido.entrega) === "DEPOSITO", (i) => r.pedido.itens[i].liberar);

export default function FilaDoCaixa({ dados, conectado, turnoId, pedidos, clientesNovos, recebimentos, aoReceber }: {
  dados: PdvDados; conectado: boolean; turnoId: string | null; pedidos: PdvPedidoLocal[]; clientesNovos: PdvClienteNovo[]; recebimentos: PdvRecebimentoLocal[]; aoReceber: () => void;
}) {
  const caixa = dados.caixa!;
  const [fila, setFila] = useState<PdvPedidoFila[] | null>(null);
  const [guardado, setGuardado] = useState<string | null>(null);
  const [filaEm, setFilaEm] = useState("");
  const rede = useRede();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<NaFila | null>(null);
  const [abrindo, setAbrindo] = useState("");
  const [nota, setNota] = useState<DocumentoFiscal>(DOCUMENTO_PADRAO);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [pronto, setPronto] = useState<PdvRecebimentoLocal | null>(null);
  const [emitir, setEmitir] = useState(false);
  // Troca de condição no caixa: escolher uma a prazo fatura o pedido (sem pagamento agora).
  const condicoesPrazo = (dados.condicoes ?? []).filter((c) => c.prazo && c.id) as { id: string; nome: string; prazo: true }[];
  const [condicaoCaixa, setCondicaoCaixa] = useState(""); // "" = à vista (receber agora)
  const [faturando, setFaturando] = useState(false);
  const [faturado, setFaturado] = useState<{ numero: string; condicao: string } | null>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const [aba, setAba] = useState<"fila" | "motorista">("fila");
  const motoristas = useDinheiroDoMotorista(conectado);

  const carregar = useCallback(async () => {
    const pedidoEm = new Date().toISOString();
    const r = await lerPdv<PdvPedidoFila[]>(`/api/pdv/fila?terminalId=${encodeURIComponent(dados.terminal.id)}`);
    if (r.ok) { setFila(r.data); setGuardado(r.guardado); setFilaEm(r.guardado ?? pedidoEm); setErro(""); } else setErro(r.erro);
  }, [dados.terminal.id]);
  useEffect(() => { void carregar(); }, [carregar, conectado]);
  usePollingVisivel(carregar, 30_000, conectado && !sel, false);

  const termo = semAcento(q.trim()), numero = termo.replace(/\D/g, "").replace(/^0+/, "");
  const naFila = useMemo(
    () => (fila ? juntarFila({ fila, filaEm, guardada: !!guardado, terminalId: dados.terminal.id, aqui: pedidos, clientesNovos, recebimentos, rede }) : []),
    [fila, filaEm, guardado, dados.terminal.id, pedidos, clientesNovos, recebimentos, rede],
  );
  const abertos = naFila.map((x) => x.pedido);
  // "84" acha o PV-0084 e o B1-0084; nome procura pelo cliente.
  const doNumero = (p: PdvPedidoFila) => !!numero && [p.numero, p.pdvNumero].some((n) => n && n.split("-").pop()!.replace(/^0+/, "") === numero);
  const lista = !termo ? abertos : abertos.filter((p) => doNumero(p) || semAcento(`${p.numero} ${p.pdvNumero ?? ""} ${p.clienteNome}`).includes(termo));
  // Com a central, o pedido aberto aqui fica reservado: dois caixas não cobram o mesmo cliente.
  async function abrir(p: PdvPedidoFila) {
    const x = naFila.find((n) => n.pedido.id === p.id);
    if (!x || abrindo) return;
    setAbrindo(p.id); setErro("");
    const vez = await pegarPedido(chaveDoPedido(p));
    setAbrindo("");
    if (!vez.ok) { setErro(vez.motivo); return; }
    setSel(x); setNota(DOCUMENTO_PADRAO); setQ("");
    // A prazo que o vendedor mandou para o caixa: já vem na condição dele.
    setCondicaoCaixa(x.pedido.prazo ? condicoesPrazo.find((c) => c.nome === x.pedido.condicao)?.id ?? condicoesPrazo[0]?.id ?? "" : "");
  }
  const voltar = () => { if (sel) soltarPedido(chaveDoPedido(sel.pedido)); setSel(null); setErro(""); buscaRef.current?.focus(); };

  async function faturar({ pedido: p }: NaFila) {
    if (!condicaoCaixa || faturando) return;
    setFaturando(true); setErro("");
    try {
      const res = await fetch(`/api/pdv/pedidos/${p.id}/faturar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ terminalId: dados.terminal.id, condicaoId: condicaoCaixa }) });
      const j = await res.json().catch(() => null);
      if (!res.ok) { setErro(j?.error ?? "Não foi possível faturar."); return; }
      soltarPedido(chaveDoPedido(p));
      setFaturado(j.data); setSel(null);
      if (j.data?.aviso) setErro(j.data.aviso);
      void carregar();
    } catch { setErro("Sem internet. Faturar a prazo precisa de conexão."); }
    finally { setFaturando(false); }
  }

  async function confirmar({ pedido: p, origem }: NaFila, rec: PdvRecebimento) {
    if (!turnoId) return;
    setSalvando(true); setErro("");
    const vez = await pegarPedido(chaveDoPedido(p)); // a tela pode ter ficado aberta muito tempo
    if (!vez.ok) { setErro(`${vez.motivo} Não cobre de novo.`); setSalvando(false); return; }
    const aPagar = round2(p.total - p.credito), troco = trocoDe(rec, aPagar);
    const chave = crypto.randomUUID();
    const print: PedidoPrintData = {
      numero: p.numero, status: "CONFIRMADO", dataEmissao: `${diaSP(new Date())}T00:00:00.000Z`, condicaoPagamento: p.condicao,
      formaPagamento: [p.credito > 0 ? `${FORMA_CREDITO} ${formatBRL(p.credito)}` : "", ...rec.pagamentos.map((x) => (rec.pagamentos.length > 1 ? `${x.forma} ${formatBRL(x.valor)}` : x.forma))].filter(Boolean).join(" + "),
      vendedor: null, observacoes: [p.observacoes, ...p.itens.map((i) => `${SAIDA[saidaDe(i, p.entrega)]}: ${i.descricao}`), `RECEBIDO${troco > 0 ? ` - troco ${formatBRL(troco)}` : ""}`].filter(Boolean).join("\n"),
      valorProdutos: round2(p.total - (p.frete ?? 0)), valorDesconto: 0, valorFrete: p.frete ?? 0, valorTotal: p.total, empresa: dados.empresa,
      cliente: { razaoSocial: p.clienteNome, nomeFantasia: null, cpfCnpj: p.cpfNota ?? null, logradouro: null, numero: null, bairro: null, cidade: null, estado: null, telefone: null },
      itens: p.itens.map((i) => ({ codigo: i.codigo, descricao: i.descricao, un: i.un, quantidade: i.quantidade, precoUnitario: i.precoUnitario, valorDesconto: i.valorDesconto, valorTotal: i.valorTotal })),
    };
    const novo: PdvRecebimentoLocal = { pedidoId: p.id, chave, terminalId: dados.terminal.id, situacao: "PENDENTE", pedido: p, recebimento: { ...rec, turnoId, documentoFiscal: nota }, credito: p.credito, print, origem };
    try {
      await salvarRecebimento(novo, turnoId, entradasDaVenda(chave, rec.pagamentos, aPagar, (f) => ehDinheiro(f, caixa)));
      setPronto(novo); setSel(null);
      aoReceber();
      await imprimir(print);
      if (temVale(novo)) void imprimir(valeDe(novo));
    } catch (e) {
      setErro(e instanceof JaRecebidoError ? "Este pedido já foi recebido neste aparelho." : e instanceof CaixaFechadoError ? "Não foi possível registrar no caixa deste aparelho. Volte e tente de novo." : "Não foi possível gravar neste aparelho. Tente de novo.");
    } finally { setSalvando(false); }
  }

  if (faturado) return (
    <section className="space-y-5 rounded-xl border border-border bg-card p-6">
      <h2 className="text-2xl font-bold">{faturado.numero} faturado a prazo</h2>
      <p className="text-muted-foreground">Condição {faturado.condicao}. O título está no Contas a Receber (recebe no financeiro) e o material está liberado na Expedição.</p>
      <button type="button" autoFocus onClick={() => { setFaturado(null); buscaRef.current?.focus(); }} className={cn(PRIMARIO, "min-h-12 w-full")}>Próximo cliente</button>
    </section>
  );

  if (pronto) {
    const atual = recebimentos.find((r) => r.pedidoId === pronto.pedidoId) ?? pronto;
    const troco = trocoDe(atual.recebimento, round2(atual.pedido.total - atual.credito));
    return (
      <section className="space-y-5 rounded-xl border border-border bg-card p-6">
        <h2 className="text-2xl font-bold">{atual.pedido.numero} recebido</h2>
        {troco > 0 && <p className="flex items-center justify-between rounded-lg bg-green-100 px-4 py-3 text-lg font-semibold text-green-800 dark:bg-green-500/20 dark:text-green-200"><span>Troco</span><span className="text-3xl tabular-nums">{formatBRL(troco)}</span></p>}
        <p aria-live="polite" className={atual.conferir ? "rounded-lg bg-amber-100 p-3 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "text-muted-foreground"}>
          {atual.conferir ?? (atual.situacao === "ENVIADO" ? "Registrado no ERP. O material está liberado na Expedição." : atual.erro ?? "Salvo neste aparelho. O ERP registra quando houver internet.")}
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" autoFocus onClick={() => { setPronto(null); setEmitir(false); void carregar(); }} className={cn(PRIMARIO, "min-h-12 flex-1")}>Próximo cliente</button>
          <button type="button" onClick={() => void imprimir(atual.print)} className={cn(SECUNDARIO, "min-h-12")}>Imprimir de novo</button>
          {temVale(atual) && <button type="button" onClick={() => void imprimir(valeDe(atual))} className={cn(SECUNDARIO, "min-h-12")}>Vale-retirada</button>}
          {emiteNoFiscal(atual.recebimento.documentoFiscal) && atual.idErp && !atual.conferir && (
            <button type="button" onClick={() => setEmitir(true)} className={cn(SECUNDARIO, "min-h-12")}>Emitir NF-e</button>
          )}
        </div>
        {emitir && atual.idErp && <TelaDoFiscal titulo={`NF-e do pedido ${atual.pedido.numero}`} url={linkEmitirNota(atual.idErp, atual.pedido.numero)} fechar={() => setEmitir(false)} />}
      </section>
    );
  }

  if (sel) {
    const { pedido } = sel;
    const semCredito = pedido.credito > 0 && !conectado;
    return (
      <section className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="rounded-xl border border-border bg-card p-5 lg:sticky lg:top-4">
          <h2 className="text-xl font-bold">{pedido.numero} <span className="font-normal text-muted-foreground">{[pedido.pdvNumero !== pedido.numero && pedido.pdvNumero, pedido.clienteNome].filter(Boolean).join(", ")}</span></h2>
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {pedido.itens.map((i, n) => (
              <li key={n} className="flex items-baseline gap-4 py-2">
                <span className="min-w-0 flex-1">{i.descricao}<span className="block text-sm text-muted-foreground">{SAIDA[saidaDe(i, pedido.entrega)]}</span></span><span className="text-muted-foreground">{i.quantidade.toLocaleString("pt-BR")} {i.un}</span>
                <span className="w-28 text-right font-semibold tabular-nums">{formatBRL(i.valorTotal)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 flex justify-between text-lg font-bold"><dt>Total do pedido</dt><dd className="tabular-nums">{formatBRL(pedido.total)}</dd></dl>
          <p className="mt-3 text-sm text-muted-foreground">Depois de receber, o material é liberado para retirada ou entrega.{(pedido.frete ?? 0) > 0 && ` Frete: ${formatBRL(pedido.frete!)}.`}{pedido.cpfNota && ` CPF na nota: ${pedido.cpfNota}.`}{pedido.observacoes && <span className="block whitespace-pre-line">{pedido.observacoes}</span>}</p>
        </div>
        {semCredito ? (
          <div className="space-y-3 rounded-xl border border-border bg-card p-5">
            <p>Este pedido usa {formatBRL(pedido.credito)} de crédito do cliente, e o saldo só pode ser conferido com internet.</p>
            <button type="button" className={SECUNDARIO} onClick={voltar}>Voltar</button>
          </div>
        ) : !turnoId ? (
          <p role="alert" className="rounded-xl border border-border bg-card p-5">O caixa deste aparelho ainda não está pronto: a empresa precisa de uma conta do tipo Caixa (Financeiro › Contas). Depois de cadastrada, toque em Atualizar em &quot;Este aparelho&quot;.</p>
        ) : (
          <div className="space-y-4">
          {condicoesPrazo.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-border bg-card p-4 text-sm font-semibold">Condição de pagamento
              <SelectMenu title="Condição" value={condicaoCaixa} onChange={(v) => { setCondicaoCaixa(v); setErro(""); }} triggerClassName="h-11 w-full rounded-lg"
                options={[{ value: "", label: `${(dados.condicoes ?? []).find((c) => !c.prazo)?.nome ?? "À vista"}: receber agora` }, ...condicoesPrazo.map((c) => ({ value: c.id, label: `${c.nome}: faturar a prazo` }))]} />
              <span className="block font-normal text-muted-foreground">
                {condicaoCaixa ? "Não recebe nada agora: o título vai para o Contas a Receber e é recebido no financeiro." : `Sugerido pelo vendedor: ${pedido.condicao ?? "à vista"}. O cliente pode decidir aqui.`}
              </span>
            </div>
          )}
          {condicaoCaixa ? (
            <div className="space-y-3 rounded-xl border border-border bg-card p-5">
              {(!pedido.clienteId || pedido.clienteId === CONSUMIDOR_FINAL_ID) && <p className="text-sm text-danger">Venda a prazo exige cliente cadastrado. Este pedido é de consumidor final: receba à vista ou troque o cliente no ERP.</p>}
              {!conectado && <p className="text-sm text-danger">Faturar a prazo precisa de internet.</p>}
              {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={voltar} className={cn(SECUNDARIO, "min-h-14")}>Voltar</button>
                <button type="button" data-f10 disabled={faturando || !conectado || !pedido.clienteId || pedido.clienteId === CONSUMIDOR_FINAL_ID} onClick={() => void faturar(sel)} className={cn(PRIMARIO, "min-h-14 flex-1 text-lg")}>
                  {faturando ? "Faturando…" : "Faturar a prazo"}<kbd className="ml-2 hidden text-sm font-normal opacity-80 lg:inline">F10</kbd>
                </button>
              </div>
            </div>
          ) : (
          <Receber key={pedido.id} caixa={caixa} aPagar={round2(pedido.total - pedido.credito)} credito={pedido.credito} formaInicial={caixa.formas.some((f) => f.nome === pedido.forma) ? pedido.forma! : ""}
            sugestao={{ condicao: pedido.condicao, forma: pedido.forma }}
            documento={
              <div className="space-y-1.5 text-sm font-semibold">Documento
                <SelectMenu title="Documento" value={nota} onChange={(v) => setNota(v as DocumentoFiscal)} triggerClassName="h-11 w-full rounded-lg"
                  options={opcoesDocumento(!pedido.clienteId || pedido.clienteId === CONSUMIDOR_FINAL_ID)} />
                <span className="block font-normal text-muted-foreground">{avisoDocumento(nota)}</span>
              </div>
            }
            salvando={salvando} erro={erro} voltar={voltar} confirmar={(r) => void confirmar(sel, r)} />
          )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div role="tablist" aria-label="Caixa" className="flex flex-wrap items-center gap-2">
        {([["fila", "Fila para receber", lista.length], ["motorista", "Receber do motorista", motoristas.cargas.length]] as const).map(([a, r, n]) => (
          <button key={a} type="button" role="tab" aria-selected={aba === a} onClick={() => setAba(a)} className={cn(SECUNDARIO, aba === a && "border-blue-700 bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100")}>{r}{n > 0 && <span className="ml-2 rounded-full bg-blue-700 px-2 py-0.5 text-xs tabular-nums text-white">{n}</span>}</button>
        ))}
        {aba === "fila" && (
          <form className="min-w-64 flex-1" onSubmit={(e) => { e.preventDefault(); const exato = abertos.filter(doNumero); const p = exato.length === 1 ? exato[0] : lista.length === 1 ? lista[0] : null; if (p && !p.conferir) void abrir(p); }}>
            <label htmlFor="pedido" className="sr-only">Número do pedido ou nome do cliente</label>
            <input id="pedido" ref={buscaRef} type="search" autoComplete="off" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número do pedido ou nome do cliente, e Enter" className={cn(CAMPO, "h-12 max-w-xl text-base")} />
          </form>
        )}
      </div>
      {aba === "motorista" && <ReceberMotorista cargas={motoristas.cargas} caixa={caixa} turnoId={turnoId} conectado={conectado} recarregar={motoristas.carregar} aoReceber={aoReceber} />}
      {aba === "fila" && <>
      <Guardado quando={guardado} />
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!fila && !erro && <p className="text-muted-foreground">Carregando…</p>}
      {fila && lista.length === 0 && <p className="py-6 text-muted-foreground">{termo ? "Nenhum pedido em aberto com esse número ou nome." : "Nenhum pedido esperando pagamento."}</p>}
      {lista.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr>{["Pedido", "Emissão", "Cliente", "Forma prevista"].map((t) => <th key={t} className="px-4 py-2 font-semibold">{t}</th>)}<th className="px-4 py-2 text-right font-semibold">Total</th><th /></tr></thead>
          <tbody className="divide-y divide-border">{lista.map((p) => (
            <tr key={p.id}>
              <th scope="row" className="whitespace-nowrap px-4 py-2 font-bold">{p.pdvNumero ?? p.numero}{p.pdvNumero !== p.numero && p.pdvNumero && <span className="block text-xs font-normal text-muted-foreground">{p.numero}</span>}</th>
              <td className="whitespace-nowrap px-4 py-2 tabular-nums text-muted-foreground">{p.emitidoEm ? new Date(p.emitidoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</td>
              <td className="px-4 py-2">{p.clienteNome}{p.feitoEm && <span className="block text-xs text-muted-foreground">Feito em {p.feitoEm}</span>}{p.conferir && <span className="block text-xs font-semibold text-amber-800 dark:text-amber-200">Já recebido: conferir na tela Caixa do ERP</span>}</td>
              <td className="px-4 py-2 text-muted-foreground">{p.prazo ? p.condicao ?? "A prazo" : p.forma ?? "—"}</td>
              <td className="whitespace-nowrap px-4 py-2 text-right text-base font-bold tabular-nums">{formatBRL(p.total)}</td>
              <td className="px-4 py-1.5 text-right"><button type="button" disabled={p.conferir || !!abrindo} onClick={() => void abrir(p)} className={cn(PRIMARIO, "min-h-10")}>{p.prazo ? "Faturar" : "Receber"}</button></td>
            </tr>))}</tbody></table></div>
      )}
      </>}
    </section>
  );
}
