"use client";

// Balcão: monta o pedido, salva no aparelho e envia ao ERP quando há internet.
// A venda NUNCA espera a rede: salvar é local; o envio corre por trás.
import EscClose from "@/components/shared/EscClose";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { calcularLinha, descontarItem, descontoMaximo, diaSP, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2, totalDasLinhas } from "@/lib/pdv/calculo";
import { gravarDados, lerDados, limparEnviados, listarPedidos, proximoNumero, salvarVenda, atualizarPedido, excluirPedido, CaixaFechadoError } from "@/lib/pdv/banco";
import { chamar, enviarPendentes } from "@/lib/pdv/envio";
import { ehDinheiro, resumoDoDia, saidasNaoRefletidas, trocoDe } from "@/lib/pdv/recebimento";
import { entradasDaVenda } from "@/lib/pdv/turno";
import { DOCUMENTO_PADRAO, avisoDocumento, emiteNoFiscal, linkEmitirNota, opcoesDocumento } from "@/lib/pdv/documento";
import type { DocumentoFiscal, PdvDados, PdvPedidoLocal, PdvProduto, PdvRecebimento, PdvSaida } from "@/lib/pdv/tipos";
import SelectMenu from "@/components/shared/SelectMenu";
import { documentoValido, soDigitos } from "@/lib/cpf-cnpj";
import { BOTAO, CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";
import Receber from "./Receber";
import NovoCliente, { type ClienteCriado } from "./NovoCliente";
import CaixaDoTurno, { useTurno } from "./CaixaDoTurno";

type Rede = "verificando" | "conectado" | "offline" | "login";
type Linha = {
  produto: PdvProduto; qtd: string; unidade: number;
  /** Desconto só neste produto. O campo fica escondido até abrir no "⋯". */
  desc?: string; descPct?: boolean;
  /** Desconto em R$ POR UNIDADE (linha de inclusão): vale qtd × valor. */
  descPorUn?: boolean;
  /** Como o item sai: leva na hora, retira no depósito ou entrega. */
  saida: PdvSaida;
};
/** Venda aberta por PDV › WhatsApp › "Fazer pedido no Balcão" (/balcao?wa=<conversa>). */
type PedidoWa = { conversaId: string; nome: string | null; telefone: string; clienteId: string | null };

type Tela = { t: "venda" } | { t: "pedidos" } | { t: "caixa" } | { t: "salvo"; pedido: PdvPedidoLocal };

const SAIDAS: { value: PdvSaida; label: string }[] = [
  { value: "AGORA", label: "Leva agora" },
  { value: "DEPOSITO", label: "Retira no depósito" },
  { value: "ENTREGA", label: "Entrega" },
];
const COR_SAIDA: Record<PdvSaida, string> = { AGORA: "bg-slate-400", DEPOSITO: "bg-blue-600", ENTREGA: "bg-green-600" };
// À vista recebe na hora; a prazo só prevê a forma (o título nasce no faturamento).
const TIPOS_VISTA = ["DINHEIRO", "PIX", "TRANSFERENCIA", "CARTAO_CREDITO", "CARTAO_DEBITO", "CHEQUE", "OUTROS"];
const TIPOS_PRAZO = ["BOLETO", "PIX", "TRANSFERENCIA", "CHEQUE", "OUTROS"];
type CondicaoPdv = { id: string | null; nome: string; prazo: boolean };
/** Condições do aparelho; pacote antigo (sem `condicoes`) cai nas duas padrão. */
function condicoesDe(d: PdvDados): CondicaoPdv[] {
  if (d.condicoes?.length) return d.condicoes;
  return [
    { id: null, nome: d.condicaoVista ?? "À vista", prazo: false },
    ...(d.permitePrazo ? [{ id: null, nome: d.condicaoPrazo ?? "A prazo", prazo: true }] : []),
  ];
}
const DADOS_A_CADA_MS = 5 * 60_000;
const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const opcao = (on: boolean) => cn(BOTAO, "px-2", on
  ? "border-2 border-blue-700 bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100"
  : "border border-border bg-card text-foreground hover:bg-muted");

export default function Balcao() {
  const [dados, setDados] = useState<PdvDados | null>(null);
  const [pronto, setPronto] = useState(false);
  const [semBanco, setSemBanco] = useState(false);
  const [rede, setRede] = useState<Rede>("verificando");
  const [avisoDados, setAvisoDados] = useState("");
  const [pedidos, setPedidos] = useState<PdvPedidoLocal[]>([]);
  const [tela, setTela] = useState<Tela>({ t: "venda" });
  const [wa, setWa] = useState<PedidoWa | null>(null);
  const [waId, setWaId] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("wa") ?? ""));

  const cx = dados?.caixa ?? null;
  const { turno, ultimo, recarregar: recarregarTurno } = useTurno(cx?.empresaId);

  const dadosRef = useRef<PdvDados | null>(null);
  dadosRef.current = dados;
  const ultimaCarga = useRef(0);

  const recarregarPedidos = useCallback(async () => setPedidos(await listarPedidos()), []);

  const buscarDados = useCallback(async (terminalId: string): Promise<Rede> => {
    const res = await chamar(`/api/pdv/dados?terminalId=${encodeURIComponent(terminalId)}`);
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.terminal) {
      await gravarDados(j.data);
      setDados(j.data);
      setAvisoDados("");
      ultimaCarga.current = Date.now();
      return "conectado";
    }
    // Recusa com resposta do ERP (aparelho desativado, sem permissão).
    if (j?.error && res.status < 500) { setAvisoDados(j.error); return "conectado"; }
    return "offline";
  }, []);

  /** Envia a fila, renova a sessão e atualiza preços quando for a hora. */
  const sincronizar = useCallback(async (incluirErros = false) => {
    const terminal = dadosRef.current?.terminal.id;
    if (!terminal) return;
    const envio = await enviarPendentes(incluirErros);
    await Promise.all([recarregarPedidos(), recarregarTurno()]);
    if (envio !== "ok") { setRede(envio); return; }
    if (Date.now() - ultimaCarga.current > DADOS_A_CADA_MS) {
      const r = await buscarDados(terminal);
      setRede(r);
      if (r === "conectado") void chamar("/api/auth/refresh", { method: "POST" });
      return;
    }
    const ping = await chamar("/api/versao");
    setRede(!ping ? "offline" : ping.status === 401 ? "login" : ping.ok ? "conectado" : "offline");
  }, [buscarDados, recarregarPedidos, recarregarTurno]);

  // Abertura: primeiro o que está no aparelho, depois a rede.
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw-balcao.js", { scope: "/balcao" }).catch(() => {});
    void navigator.storage?.persist?.(); // pede ao navegador para não limpar os pedidos
    (async () => {
      try {
        const d = await lerDados();
        dadosRef.current = d;
        setDados(d);
        await recarregarPedidos();
        await limparEnviados();
      } catch { setSemBanco(true); }
      setPronto(true);
      await sincronizar();
    })();
  }, [recarregarPedidos, sincronizar]);

  // Conversa do WhatsApp: precisa de internet (nome/telefone vêm do ERP).
  const terminalId = dados?.terminal.id;
  useEffect(() => {
    if (!waId || !terminalId || wa?.conversaId === waId) return;
    let vivo = true;
    (async () => {
      const res = await chamar(`/api/pdv/whatsapp/${encodeURIComponent(waId)}?terminalId=${encodeURIComponent(terminalId)}`);
      const j = await res?.json().catch(() => null);
      if (vivo && res?.ok && j?.data) setWa(j.data);
    })();
    return () => { vivo = false; };
  }, [waId, terminalId, wa?.conversaId, rede]);
  const largarWa = useCallback(() => {
    setWa(null); setWaId("");
    const u = new URL(window.location.href);
    if (u.searchParams.has("wa")) { u.searchParams.delete("wa"); window.history.replaceState(null, "", u.pathname + u.search); }
  }, []);

  useEffect(() => {
    const agora = () => { void sincronizar(); };
    const caiu = () => setRede("offline");
    const t = setInterval(agora, 30_000);
    window.addEventListener("online", agora);
    window.addEventListener("offline", caiu);
    return () => { clearInterval(t); window.removeEventListener("online", agora); window.removeEventListener("offline", caiu); };
  }, [sincronizar]);

  /** O cliente novo entra na lista guardada, sem esperar a próxima atualização. */
  const clienteCriado = useCallback(async (c: ClienteCriado) => {
    const d = dadosRef.current;
    if (!d || d.clientes.some((x) => x.id === c.id)) return;
    const novo = { ...d, clientes: [...d.clientes, { id: c.id, nome: c.nome, doc: c.doc, credito: 0 }] };
    await gravarDados(novo).catch(() => {}); // se falhar, ainda vale nesta tela
    setDados(novo);
  }, []);

  const pendentes = pedidos.filter((p) => p.situacao !== "ENVIADO").length;
  // Estoque guardado menos o que este aparelho já entregou desde então.
  const dadosTela = useMemo(() => {
    if (!dados) return null;
    const saidas = saidasNaoRefletidas(pedidos, dados.atualizadoEm);
    if (saidas.size === 0) return dados;
    return { ...dados, produtos: dados.produtos.map((p) => (p.estoque != null && saidas.has(p.id) ? { ...p, estoque: Math.round((p.estoque - saidas.get(p.id)!) * 1000) / 1000 } : p)) };
  }, [dados, pedidos]);

  let corpo: React.ReactNode;
  if (!pronto) corpo = <Centro><p className="text-muted-foreground">Abrindo…</p></Centro>;
  else if (semBanco) corpo = (
    <Centro><p className="max-w-md text-center">Este navegador não deixa guardar pedidos no aparelho. Abra fora da janela anônima, no Chrome ou no Edge.</p></Centro>
  );
  else if (!dados || !dadosTela) corpo = <Registrar aoRegistrar={async (id) => { const r = await buscarDados(id); setRede(r); return r; }} />;
  else {
    corpo = (
      <>
        {/* A venda em andamento fica montada ao olhar os pedidos: nada se perde. */}
        <div className={tela.t === "venda" ? "contents" : "hidden"}>
          <Venda
            dados={dadosTela}
            aviso={avisoDados}
            conectado={rede === "conectado"}
            aoCriarCliente={clienteCriado}
            turnoId={turno?.chave ?? null}
            abrirCaixa={() => setTela({ t: "caixa" })}
            wa={wa}
            largarWa={largarWa}
            aoSalvar={(p) => { largarWa(); setTela({ t: "salvo", pedido: p }); void recarregarPedidos(); void recarregarTurno(); void sincronizar(); }}
          />
        </div>
        {tela.t === "pedidos" && (
          <Pedidos
            pedidos={pedidos}
            tentar={async () => { for (const p of pedidos) if (p.situacao === "ERRO") await atualizarPedido(p.chave, { situacao: "PENDENTE", erro: undefined }); await sincronizar(); }}
            excluir={async (p) => { await excluirPedido(p.chave); await recarregarPedidos(); }}
            voltar={() => setTela({ t: "venda" })}
          />
        )}
        {tela.t === "caixa" && cx && (
          <main className="mx-auto w-full max-w-2xl flex-1 p-4 sm:p-6">
            <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
              <CaixaDoTurno empresaId={cx.empresaId} aparelho={dados.terminal.nome} operador={cx.operador} contas={cx.contas} turno={turno} ultimo={ultimo}
                aoMudar={async () => { await recarregarTurno(); void sincronizar(); }} aoAbrir={() => setTela({ t: "venda" })} />
            </div>
          </main>
        )}
        {tela.t === "salvo" && (
          <Salvo pedido={pedidos.find((p) => p.chave === tela.pedido.chave) ?? tela.pedido} nova={() => setTela({ t: "venda" })} />
        )}
      </>
    );
  }

  return (
    <div data-balcao className="flex min-h-screen flex-col bg-slate-100 text-foreground dark:bg-background">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2.5 sm:px-6">
        <h1 className="text-lg font-bold">{dados ? dados.terminal.nome : "Pedido de Venda (PDV)"}</h1>
        <SeloRede rede={rede} />
        <div className="flex-1" />
        {dados && <BotaoInstalar />}
        {cx && tela.t !== "caixa" && <button type="button" className={SECUNDARIO} onClick={() => setTela({ t: "caixa" })}>{turno ? "Caixa aberto" : "Abrir caixa"}</button>}
        {dados && (
          <button type="button" className={SECUNDARIO} onClick={() => setTela(tela.t === "pedidos" || tela.t === "caixa" ? { t: "venda" } : { t: "pedidos" })}>
            {tela.t === "pedidos" || tela.t === "caixa" ? "Voltar à venda" : pendentes === 0 ? "Pedidos" : pendentes === 1 ? "1 pedido para enviar" : `${pendentes} pedidos para enviar`}
          </button>
        )}
      </header>
      {corpo}
    </div>
  );
}

type AvisoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type JanelaInstalavel = Window & { __instalarBalcao?: AvisoInstalar };

/** Instala o balcão como programa do computador ou celular. Some depois de instalado. */
function BotaoInstalar() {
  const [pode, setPode] = useState(false);
  useEffect(() => {
    const ver = () => setPode(!!(window as JanelaInstalavel).__instalarBalcao);
    const instalou = () => { (window as JanelaInstalavel).__instalarBalcao = undefined; setPode(false); };
    ver();
    window.addEventListener("balcao-instalavel", ver);
    window.addEventListener("appinstalled", instalou);
    return () => { window.removeEventListener("balcao-instalavel", ver); window.removeEventListener("appinstalled", instalou); };
  }, []);
  if (!pode) return null;
  async function instalar() {
    const w = window as JanelaInstalavel;
    const aviso = w.__instalarBalcao;
    if (!aviso) return;
    w.__instalarBalcao = undefined; // o navegador só aceita usar cada aviso uma vez
    setPode(false);
    await aviso.prompt();
  }
  return <button type="button" className={SECUNDARIO} onClick={instalar}>Instalar neste aparelho</button>;
}

function Centro({ children }: { children: React.ReactNode }) {
  return <main className="flex flex-1 items-center justify-center p-6">{children}</main>;
}

function SeloRede({ rede }: { rede: Rede }) {
  if (rede === "login") return (
    <a href="/login?next=/balcao" className="rounded-lg bg-red-100 px-3 py-2 text-sm font-semibold text-red-800 underline dark:bg-red-500/20 dark:text-red-200">
      Entre de novo para enviar os pedidos
    </a>
  );
  const [texto, cor] =
    rede === "conectado" ? ["Conectado", "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200"] :
    rede === "offline" ? ["Sem internet: vendendo normal", "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200"] :
    ["Verificando conexão", "bg-muted text-muted-foreground"];
  return <span role="status" className={cn("rounded-lg px-3 py-2 text-sm font-semibold", cor)}>{texto}</span>;
}

function Registrar({ aoRegistrar }: { aoRegistrar: (id: string) => Promise<Rede> }) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    setIndo(true); setErro("");
    const res = await chamar("/api/pdv/terminais", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome }),
    });
    const j = await res?.json().catch(() => null);
    if (!res) setErro("O primeiro acesso precisa de internet. Confira a conexão e tente de novo.");
    else if (res.status === 401) window.location.href = "/login?next=/balcao";
    else if (!res.ok || !j?.data?.id) setErro(j?.error ?? "Não foi possível registrar o aparelho.");
    else if ((await aoRegistrar(j.data.id)) !== "conectado") setErro("O aparelho foi registrado, mas os produtos não vieram. Tente de novo.");
    setIndo(false);
  }
  return (
    <Centro>
      <form onSubmit={registrar} className="w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-6">
        <div>
          <h2 className="text-xl font-bold">Preparar este aparelho</h2>
          <p className="mt-1 text-muted-foreground">Os produtos, preços e clientes ficam salvos aqui para vender sem internet.</p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Nome do aparelho</span>
          <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Balcão da loja" maxLength={60} className={cn(CAMPO, "h-12")} />
        </label>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <button type="submit" disabled={indo || !nome.trim()} className={cn(PRIMARIO, "w-full min-h-12")}>{indo ? "Preparando…" : "Preparar aparelho"}</button>
      </form>
    </Centro>
  );
}

const fatorDe = (l: Linha) => l.produto.unidades[l.unidade]?.fator ?? 1;
const qtdBase = (l: Linha) => Math.round((parseDecimal(l.qtd) || 0) * fatorDe(l) * 1000) / 1000;
const calculo = (l: Linha) => ({ quantidade: qtdBase(l), precoUnitario: l.produto.preco, descontoPct: l.produto.descontoPct });
const cheio = (l: Linha) => calcularLinha(calculo(l)).valorTotal;
/** Desconto do produto em R$, sobre o total da linha. */
function descontoLinha(l: Linha): number {
  const v = Math.max(0, parseDecimal(l.desc ?? "") || 0);
  if (l.descPct) return round2((cheio(l) * v) / 100);
  return l.descPorUn ? round2(v * (parseDecimal(l.qtd) || 0)) : round2(v);
}

const semPontos = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const passaDoEstoque = (l: Linha) => l.produto.estoque != null && qtdBase(l) > l.produto.estoque;

function Estoque({ p, className }: { p: PdvProduto; className?: string }) {
  if (p.estoque == null) return <span aria-label="Sem estoque" className={cn("text-muted-foreground", className)}>–</span>;
  return (
    <span className={cn("tabular-nums", p.estoque <= 0 ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground", className)}>
      {semPontos(p.estoque)} {p.unidades[0].sigla}
    </span>
  );
}

function Venda({ dados, aviso, conectado, aoCriarCliente, wa, largarWa, turnoId, abrirCaixa, aoSalvar }: {
  dados: PdvDados; aviso: string; conectado: boolean; aoCriarCliente: (c: ClienteCriado) => Promise<void>; wa: PedidoWa | null; largarWa: () => void;
  turnoId: string | null; abrirCaixa: () => void; aoSalvar: (p: PdvPedidoLocal) => void;
}) {
  const [busca, setBusca] = useState("");
  const buscaRef = useRef<HTMLInputElement>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [clienteId, setClienteId] = useState(CONSUMIDOR_FINAL_ID);
  const condicoes = condicoesDe(dados);
  const [condicaoIdx, setCondicaoIdx] = useState(0);
  const condicao = condicoes[Math.min(condicaoIdx, condicoes.length - 1)];
  const [forma, setForma] = useState("");
  const [freteTxt, setFreteTxt] = useState("");
  const [cpfTxt, setCpfTxt] = useState("");
  const [nota, setNota] = useState<DocumentoFiscal>(DOCUMENTO_PADRAO);
  const [usaCredito, setUsaCredito] = useState(false);
  const [creditoTxt, setCreditoTxt] = useState(""); // vazio = o máximo possível
  const [descTxt, setDescTxt] = useState("");
  const [descPct, setDescPct] = useState(false); // false = R$, true = %
  const [obs, setObs] = useState("");
  const vendedores = dados.vendedores ?? [];
  const [vendedorId, setVendedorId] = useState(() => (dados.vendedorId && vendedores.some((v) => v.id === dados.vendedorId) ? dados.vendedorId : ""));
  // Tabela de preço do pedido: começa na do balcão; "" = preço do cadastro.
  const tabelas = useMemo(() => dados.tabelas ?? [], [dados.tabelas]);
  const [tabelaId, setTabelaId] = useState(dados.tabelaPrecoId ?? "");
  const produtos = useMemo(() => {
    if (tabelaId === (dados.tabelaPrecoId ?? "")) return dados.produtos;
    const tb = tabelas.find((t) => t.id === tabelaId);
    return dados.produtos.map((p) => ({ ...p, ...(tb?.precos[p.id] ?? { preco: p.precoCadastro ?? p.preco, descontoPct: 0 }) }));
  }, [tabelaId, dados.produtos, dados.tabelaPrecoId, tabelas]);
  function trocarTabela(id: string) {
    setTabelaId(id);
    // Os produtos já lançados passam para o preço da tabela nova.
    const base = id === (dados.tabelaPrecoId ?? "") ? dados.produtos : null;
    const tb = tabelas.find((t) => t.id === id);
    setLinhas((ls) => ls.map((l) => {
      const p = base?.find((x) => x.id === l.produto.id) ?? { ...l.produto, ...(tb?.precos[l.produto.id] ?? { preco: l.produto.precoCadastro ?? l.produto.preco, descontoPct: 0 }) };
      return { ...l, produto: p };
    }));
  }
  const [numeroPrevisto, setNumeroPrevisto] = useState("");
  useEffect(() => { void proximoNumero(dados.terminal.numero).then(setNumeroPrevisto).catch(() => {}); }, [dados.terminal.numero]);
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30_000); return () => clearInterval(t); }, []);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [recebendo, setRecebendo] = useState(false);
  // Contato do WhatsApp já é cliente: entra escolhido (se o aparelho conhece).
  useEffect(() => {
    if (wa?.clienteId && dados.clientes.some((c) => c.id === wa.clienteId)) { setClienteId(wa.clienteId); setUsaCredito(false); setCreditoTxt(""); }
  }, [wa?.clienteId, dados.clientes]);

  const achados = useMemo(() => {
    const q = semAcento(busca.trim());
    return produtos.filter((p) => semAcento(`${p.descricao} ${p.codigo}`).includes(q));
  }, [busca, produtos]);

  const subtotal = totalDasLinhas(linhas.map(calculo));
  const porItem = linhas.map((l) => ({ valorTotal: cheio(l), desconto: descontoLinha(l) }));
  const descItens = round2(porItem.reduce((s, x) => s + x.desconto, 0));
  const descNum = Math.max(0, parseDecimal(descTxt) || 0);
  const desconto = descPct ? round2(((subtotal - descItens) * descNum) / 100) : round2(descNum);
  const descTotal = round2(descItens + desconto);
  const limitePct = dados.descontoMaxPct ?? 0;
  const cobreTudo = porItem.some((x) => x.desconto > 0 && x.desconto >= x.valorTotal) || (descTotal > 0 && descTotal >= subtotal);
  const fora = foraDoLimite(porItem, desconto, limitePct);
  const avisoDesconto =
    cobreTudo ? "O desconto não pode cobrir o valor inteiro." :
    fora === null ? "" :
    `Seu limite de desconto é ${limitePct.toLocaleString("pt-BR")}%: até ${fora === "pedido"
      ? `${formatBRL(descontoMaximo(subtotal, limitePct))} neste pedido, somando todos os descontos`
      : `${formatBRL(descontoMaximo(porItem[fora].valorTotal, limitePct))} em ${linhas[fora].produto.descricao}`}. Para passar disso, peça ao gerente no caixa.`;
  const temEntrega = linhas.some((l) => l.saida === "ENTREGA");
  const temDeposito = linhas.some((l) => l.saida === "DEPOSITO");
  const frete = temEntrega ? round2(Math.max(0, parseDecimal(freteTxt) || 0)) : 0;
  const totalItens = Math.max(0, round2(subtotal - descTotal));
  const total = round2(totalItens + frete);
  const cliente = dados.clientes.find((c) => c.id === clienteId);
  const prazo = condicao?.prazo ?? false;
  const consumidor = clienteId === CONSUMIDOR_FINAL_ID;
  const cpfNota = consumidor ? soDigitos(cpfTxt) : "";
  const tipos = prazo ? TIPOS_PRAZO : TIPOS_VISTA;
  const formasDaCondicao = dados.formasInfo ? dados.formasInfo.filter((f) => tipos.includes(f.tipo)).map((f) => f.nome) : dados.formas;
  // Crédito é uma forma de pagamento: cobre tudo ou parte; o resto vai em outra.
  const saldo = dados.permiteCredito ? cliente?.credito ?? 0 : 0;
  const maximo = Math.min(saldo, total);
  const credito = usaCredito && !prazo ? round2(Math.min(maximo, creditoTxt ? parseDecimal(creditoTxt) || 0 : maximo)) : 0;
  const resto = round2(total - credito);
  const formaResto = resto > 0 ? forma : "";
  const falta =
    !dados.configurado ? "O gerente precisa definir os padrões em PDV, Pedidos do dia, Configurar." :
    linhas.length === 0 ? "" :
    vendedores.length > 0 && !vendedorId ? "Escolha o vendedor do pedido." :
    linhas.some((l) => qtdBase(l) <= 0) ? "Informe a quantidade de todos os produtos." :
    avisoDesconto ? avisoDesconto :
    !prazo && resto > 0 && !forma ? (credito > 0 ? `Faltam ${formatBRL(resto)}. Escolha a outra forma de pagamento.` : "Escolha a forma de pagamento.") :
    prazo && consumidor ? "Para vender a prazo, escolha um cliente cadastrado." :
    temEntrega && consumidor ? "Para entregar, escolha um cliente cadastrado (com endereço)." :
    cpfNota && !documentoValido(cpfNota) ? "CPF ou CNPJ da nota inválido." : "";
  const podeSalvar = linhas.length > 0 && !falta && !salvando;

  const mudar = (id: string, m: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.produto.id === id ? { ...l, ...m } : l)));
  const remover = (id: string) => setLinhas((ls) => ls.filter((x) => x.produto.id !== id));
  /** Linha de inclusão: o mesmo produto na mesma unidade soma a quantidade. */
  function adicionar(p: PdvProduto, extra: Partial<Linha> = {}) {
    const ja = linhas.find((l) => l.produto.id === p.id);
    const nova = { qtd: "1", unidade: 0, saida: "AGORA" as PdvSaida, ...extra };
    if (!ja) { setLinhas((ls) => [...ls, { produto: p, ...nova }]); return; }
    const soma = ja.unidade === nova.unidade ? (parseDecimal(ja.qtd) || 0) + (parseDecimal(nova.qtd) || 0) : parseDecimal(nova.qtd) || 0;
    mudar(p.id, { ...nova, qtd: String(Math.round(soma * 1000) / 1000).replace(".", ",") });
  }
  const vendedorNome = vendedores.find((v) => v.id === vendedorId)?.nome ?? dados.vendedor;

  // Crédito sem internet poderia ser gasto duas vezes (aqui e em outro lugar).
  const caixa = dados.caixa ?? null;
  const naoRecebe = !caixa || prazo ? "" : credito > 0 && !conectado ? "Sem internet, o crédito do cliente só pode ser usado no caixa. Tire o crédito para receber aqui." : "";

  const deposito = new Set(linhas.filter((l) => l.saida === "DEPOSITO").map((l) => l.produto.descricao));
  async function finalizar(recebimento?: PdvRecebimento) {
    if (!podeSalvar) return;
    setSalvando(true); setErro("");
    const agora = new Date();
    const chave = crypto.randomUUID();
    const contatoWa = wa ? `WhatsApp: ${[wa.nome, formatarFone(wa.telefone)].filter(Boolean).join(" · ")}` : "";
    const obsFinal = [obs.trim(), contatoWa].filter(Boolean).join("\n").slice(0, 500) || null;
    try {
      const pedido = await salvarVenda(dados.terminal.numero, (numero) => ({
        chave,
        situacao: "PENDENTE",
        clienteNome: cliente?.nome ?? "Consumidor final",
        total,
        envio: {
          chave, terminalId: dados.terminal.id, numero, vendidoEm: agora.toISOString(),
          clienteId, entrega: temEntrega ? "ENTREGA" : "RETIRADA", frete, cpfNota: cpfNota || null, condicaoId: condicao?.id ?? null,
          desconto, credito, forma: prazo ? forma || null : formaResto || null, prazo, observacoes: obsFinal,
          waConversaId: wa?.conversaId ?? null,
          vendedorId: vendedorId || null, tabelaPrecoId: tabelaId || null,
          itens: linhas.map((l, i) => ({ itemId: l.produto.id, ...calculo(l), desconto: porItem[i].desconto, saida: l.saida })),
          ...(recebimento ? { recebimento: { ...recebimento, documentoFiscal: nota } } : {}),
        },
        print: comprovante(numero),
      }), recebimento?.turnoId && caixa ? {
        turno: recebimento.turnoId, entradas: entradasDaVenda(chave, recebimento.pagamentos, resto, (f) => ehDinheiro(f, caixa)),
      } : undefined);
      setRecebendo(false);
      setLinhas([]); setClienteId(CONSUMIDOR_FINAL_ID); setCondicaoIdx(0); setForma(""); setFreteTxt(""); setCpfTxt(""); setNota(DOCUMENTO_PADRAO); setUsaCredito(false); setCreditoTxt(""); setDescTxt(""); setObs(""); setBusca(""); setTabelaId(dados.tabelaPrecoId ?? "");
      void proximoNumero(dados.terminal.numero).then(setNumeroPrevisto).catch(() => {});
      aoSalvar(pedido);
      await imprimir(pedido.print);
      // Recebido aqui: o vale-retirada sai junto (o cliente apresenta no depósito).
      if (recebimento && temDeposito) void imprimir(vale(pedido.print, pedido.envio.numero, deposito));
    } catch (e) {
      setErro(e instanceof CaixaFechadoError ? "O caixa foi fechado. Volte e abra o caixa para receber." : "O pedido não foi salvo. Confira se há espaço no aparelho e tente de novo.");
    } finally { setSalvando(false); }

    function comprovante(numero: string): PedidoPrintData {
      const p = comprovanteBase(numero);
      return { ...p, observacoes: [p.observacoes, ...linhas.filter((l) => l.saida !== "AGORA").map((l) => `${SAIDAS.find((x) => x.value === l.saida)!.label}: ${l.produto.descricao}`)].filter(Boolean).join("\n") || null };
    }
    function comprovanteBase(numero: string): PedidoPrintData {
      const liquidas = ratearDesconto(linhas.map((l, i) => descontarItem(calcularLinha(calculo(l)), porItem[i].desconto)), desconto);
      return {
        numero, status: "CONFIRMADO", dataEmissao: `${diaSP(agora)}T00:00:00.000Z`,
        condicaoPagamento: prazo ? dados.condicaoPrazo : dados.condicaoVista, formaPagamento: prazo ? null : [
          credito > 0 ? `${FORMA_CREDITO} ${formatBRL(credito)}` : "",
          ...(recebimento ? recebimento.pagamentos.map((x) => (recebimento.pagamentos.length > 1 ? `${x.forma} ${formatBRL(x.valor)}` : x.forma)) : [formaResto]),
        ].filter(Boolean).join(" + "),
        vendedor: vendedorNome,
        observacoes: [obsFinal, recebimento ? `RECEBIDO${trocoDe(recebimento, resto) > 0 ? ` - troco ${formatBRL(trocoDe(recebimento, resto))}` : ""}` : ""].filter(Boolean).join("\n") || null,
        valorProdutos: totalItens, valorDesconto: 0, valorFrete: frete, valorTotal: total,
        cliente: {
          razaoSocial: cliente?.nome ?? "Consumidor final", nomeFantasia: null, cpfCnpj: cpfNota || null,
          logradouro: null, numero: null, bairro: null, cidade: null, estado: null, telefone: null,
        },
        empresa: dados.empresa,
        itens: linhas.map((l, i) => {
          const c = calculo(l);
          return { codigo: l.produto.codigo, descricao: l.produto.descricao, un: l.produto.unidades[0].sigla, quantidade: c.quantidade, precoUnitario: c.precoUnitario, valorDesconto: liquidas[i].valorDesconto, valorTotal: liquidas[i].valorTotal };
        }),
      };
    }
  }

  if (recebendo && caixa && turnoId) return (
    <Receber caixa={caixa} aPagar={resto} credito={credito} formaInicial={formaResto} salvando={salvando} erro={erro}
      voltar={() => setRecebendo(false)} confirmar={(rec) => void finalizar({ ...rec, turnoId })} />
  );

  return (
    <main className="flex flex-1 flex-col gap-5 p-4 sm:p-6 lg:flex-row lg:items-start">
      <section className="min-w-0 flex-1 space-y-4">
        {aviso && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-800 dark:bg-red-500/20 dark:text-red-200">{aviso}</p>}
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
            <div className="flex gap-2"><dt className="text-muted-foreground">Pedido</dt><dd className="font-semibold tabular-nums">{numeroPrevisto || "Novo"}</dd></div>
            <div className="flex gap-2"><dt className="text-muted-foreground">Emissão</dt><dd className="font-semibold tabular-nums">{agora.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
          </dl>
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <EscolherCliente dados={dados} conectado={conectado} aoCriar={aoCriarCliente} valor={clienteId} mudar={(id) => { setClienteId(id); setUsaCredito(false); setCreditoTxt(""); }} />
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">Vendedor</p>
              {vendedores.length > 0 ? (
                <SelectMenu value={vendedorId} placeholder="Escolher…" triggerClassName="h-12 w-full rounded-lg text-base"
                  options={vendedores.map((v) => ({ value: v.id, label: v.nome }))} onChange={setVendedorId} />
              ) : <p className="text-sm text-muted-foreground">Nenhum vendedor cadastrado (Comercial › Vendedores).</p>}
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">Tabela de preço</p>
              <SelectMenu value={tabelaId} triggerClassName="h-12 w-full rounded-lg text-base" onChange={trocarTabela}
                options={[...tabelas.map((t) => ({ value: t.id, label: t.nome })), { value: "", label: "Preço do cadastro" }]} />
            </div>
          </div>
        </div>
        <VendaEmLista
          achados={achados} busca={busca} setBusca={setBusca} buscaRef={buscaRef} linhas={linhas} podeDesconto={limitePct > 0}
          adicionar={adicionar} mudar={mudar} remover={remover}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="flex flex-wrap gap-4">{SAIDAS.map((x) => <span key={x.value} className="flex items-center gap-1.5"><span className={cn("h-2.5 w-2.5 rounded-full", COR_SAIDA[x.value])} />{x.label}</span>)}</span>
          <span>Produtos, preços e estoque salvos neste aparelho em {hora(dados.atualizadoEm)}.</span>
        </div>
      </section>

      <section aria-label="Pedido" className="w-full shrink-0 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-4 lg:w-[420px]">
        {wa && (
          <div className="flex items-start gap-3 rounded-lg bg-green-100 p-3 text-sm text-green-900 dark:bg-green-500/20 dark:text-green-100">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Pedido do WhatsApp</p>
              <p className="truncate">{[wa.nome, formatarFone(wa.telefone)].filter(Boolean).join(" · ")}</p>
              {!wa.clienteId && <p className="mt-1 text-xs">Ainda não é cliente. Escolha o cadastro abaixo ou venda como consumidor final.</p>}
            </div>
            <button type="button" onClick={largarWa} className="shrink-0 rounded px-2 py-1 text-xs font-medium underline">Desvincular</button>
          </div>
        )}
        {linhas.length > 0 && limitePct > 0 && (
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="desconto" className="text-sm font-semibold">Desconto no pedido</label>
            <div className="flex items-center gap-2">
              <TipoDesconto pct={descPct} mudar={(v) => { setDescPct(v); setDescTxt(""); }} />
              <input id="desconto" inputMode="decimal" value={descTxt} placeholder="0" aria-invalid={!!avisoDesconto && desconto > 0}
                onChange={(e) => setDescTxt(e.target.value.replace(/[^0-9.,]/g, ""))}
                className={cn(CAMPO, "h-11 w-28 text-right text-lg font-semibold", avisoDesconto && desconto > 0 && "border-red-600")} />
            </div>
          </div>
        )}
        {consumidor && (
          <label className="block space-y-1.5">
            <span className="text-sm font-semibold">CPF na nota (opcional)</span>
            <input inputMode="numeric" value={cpfTxt} maxLength={18} placeholder="Só se o cliente pedir"
              onChange={(e) => setCpfTxt(e.target.value.replace(/[^0-9./-]/g, ""))} className={cn(CAMPO, "h-11")} />
          </label>
        )}
        {temEntrega && (
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">Frete da entrega (R$)</span>
            <input inputMode="decimal" value={freteTxt} placeholder="0,00"
              onChange={(e) => setFreteTxt(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-11 w-36 text-right text-lg font-semibold")} />
          </label>
        )}
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">Condição de pagamento</p>
              <SelectMenu value={String(Math.min(condicaoIdx, condicoes.length - 1))} triggerClassName="h-12 w-full rounded-lg text-base"
                options={condicoes.map((c, i) => ({ value: String(i), label: c.nome }))}
                onChange={(v) => { setCondicaoIdx(Number(v)); setForma(""); setUsaCredito(false); setCreditoTxt(""); }} />
            </div>
            <div className={cn("space-y-1.5", credito > 0 && resto <= 0 && "invisible")}>
              <p className="text-sm font-semibold">{prazo ? "Forma prevista" : "Forma de pagamento"}</p>
              <SelectMenu value={forma} placeholder="Escolher…" triggerClassName="h-12 w-full rounded-lg text-base"
                options={formasDaCondicao.map((f) => ({ value: f, label: f }))} onChange={setForma} />
            </div>
          </div>
          {saldo > 0 && !prazo && (
            <div className="space-y-2">
              <button type="button" aria-pressed={usaCredito} onClick={() => { setUsaCredito(!usaCredito); setCreditoTxt(""); }} className={cn(opcao(usaCredito), "w-full justify-between px-4")}>
                <span>Usar crédito do cliente</span><span className="tabular-nums">saldo {formatBRL(saldo)}</span>
              </button>
              {usaCredito && (
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>Valor a abater (R$)</span>
                  <input inputMode="decimal" value={creditoTxt} placeholder={maximo.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    onChange={(e) => setCreditoTxt(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-11 w-36 text-right text-lg font-semibold")} />
                </label>
              )}
              {credito > 0 && <p className="text-sm text-muted-foreground">{resto > 0 ? `Faltam ${formatBRL(resto)} na forma escolhida.` : "O crédito cobre todo o pedido."}</p>}
            </div>
          )}
          {caixa && !prazo && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">Documento</p>
              <SelectMenu value={nota} triggerClassName="h-12 w-full rounded-lg text-base" onChange={(v) => setNota(v as DocumentoFiscal)}
                options={opcoesDocumento(consumidor)} />
              <p className="text-sm text-muted-foreground">{avisoDocumento(nota)}</p>
            </div>
          )}
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Observação (opcional)</span>
          <input value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} className={cn(CAMPO, "h-11")} />
        </label>
        {/* Totais aqui, perto do botão: a lista de produtos pode ficar comprida. */}
        <dl className="space-y-1.5 border-t border-border pt-4 text-sm">
          {([["Total produtos", subtotal], ["Desconto", descTotal], ["Despesas adicionais (frete)", frete]] as const).map(([rotulo, v], i) => (
            <div key={rotulo} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{rotulo}</dt>
              <dd className="tabular-nums">{i === 1 && v > 0 ? "− " : ""}{formatBRL(v)}</dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3 pt-1">
            <dt className="text-lg font-semibold">Total do pedido</dt>
            <dd className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(total)}</dd>
          </div>
        </dl>
        {(falta || erro) && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro || falta}</p>}
        {naoRecebe && <p className="text-sm text-muted-foreground">{naoRecebe}</p>}
        {caixa && !prazo && (
          <button type="button" disabled={!podeSalvar || !!naoRecebe} onClick={() => { setErro(""); if (turnoId) setRecebendo(true); else abrirCaixa(); }} className={cn(PRIMARIO, "min-h-14 w-full text-lg")}>{turnoId ? "Receber agora" : "Abrir o caixa para receber"}</button>
        )}
        <button type="button" disabled={!podeSalvar} onClick={() => void finalizar()} className={cn(caixa && !prazo ? SECUNDARIO : PRIMARIO, "w-full", caixa && !prazo ? "min-h-12" : "min-h-14 text-lg")}>
          {salvando ? "Salvando…" : caixa && !prazo ? "Enviar para outro caixa receber" : "Finalizar e imprimir"}
        </button>
      </section>
    </main>
  );
}

type Mudar = (id: string, m: Partial<Linha>) => void;

function AvisoEstoque({ l }: { l: Linha }) {
  return <p className="text-sm text-amber-800 dark:text-amber-200">Passa do estoque: há {semPontos(l.produto.estoque ?? 0)} {l.produto.unidades[0].sigla}.</p>;
}

const num = (v: number, casas = 2) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const limpaNum = (t: string) => t.replace(/[^0-9.,]/g, "");

/**
 * Linha de inclusão (como no pedido de balcão do ERP): busca o produto (clicar
 * abre a lista, digitar filtra, Enter escolhe), confere o unitário, dá desconto
 * por unidade em % ou R$, escolhe unidade, quantidade e saída, e Enter inclui.
 * Dá para lançar tudo sem tirar a mão do teclado.
 */
function VendaEmLista({ achados, busca, setBusca, buscaRef, linhas, podeDesconto, adicionar, mudar, remover }: {
  achados: PdvProduto[]; busca: string; setBusca: (v: string) => void; buscaRef: React.RefObject<HTMLInputElement>;
  linhas: Linha[]; podeDesconto: boolean; adicionar: (p: PdvProduto, extra?: Partial<Linha>) => void; mudar: Mudar; remover: (id: string) => void;
}) {
  const [marcado, setMarcado] = useState(-1);
  const [aberta, setAberta] = useState(false);
  const [sel, setSel] = useState<PdvProduto | null>(null);
  const [qtd, setQtd] = useState("1");
  const [un, setUn] = useState(0);
  const [saida, setSaida] = useState<PdvSaida>("AGORA");
  const [descPct, setDescPct] = useState("");
  const [descRs, setDescRs] = useState("");
  const qtdRef = useRef<HTMLInputElement>(null);
  const listaRef = useRef<HTMLUListElement>(null);
  const sugestoes = aberta ? achados.slice(0, 200) : [];
  // Sem texto, nada vem marcado: um Enter a mais não escolhe o primeiro produto.
  const atual = Math.min(busca.trim() ? Math.max(0, marcado) : marcado, sugestoes.length - 1);
  const marcar = (i: number) => {
    setMarcado(i);
    listaRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  };

  const unitario = sel ? round2(sel.preco * (sel.unidades[un]?.fator ?? 1) * (1 - (sel.descontoPct ?? 0) / 100)) : 0;
  const pctNum = Math.min(100, Math.max(0, parseDecimal(descPct) || 0));
  const rsNum = Math.min(unitario, Math.max(0, parseDecimal(descRs) || 0));
  const unitLiq = round2(unitario - rsNum);
  const qtdNum = parseDecimal(qtd) || 0;
  const podeIncluir = !!sel && sel.preco > 0 && qtdNum > 0;

  function escolher(p: PdvProduto | undefined) {
    if (!p || p.preco <= 0) return;
    setSel(p); setUn(0); setQtd("1"); setDescPct(""); setDescRs("");
    setBusca(`${p.codigo} — ${p.descricao}`); setMarcado(-1); setAberta(false);
    setTimeout(() => { qtdRef.current?.focus(); qtdRef.current?.select(); }, 0);
  }
  function limparEntrada() { setSel(null); setQtd("1"); setUn(0); setSaida("AGORA"); setDescPct(""); setDescRs(""); setBusca(""); }
  function incluir() {
    if (!sel || !podeIncluir) return;
    const desconto: Partial<Linha> = rsNum > 0 ? { desc: String(rsNum).replace(".", ","), descPct: false, descPorUn: true } : { desc: undefined, descPct: undefined, descPorUn: false };
    adicionar(sel, { qtd, unidade: un, saida, ...desconto });
    limparEntrada();
    buscaRef.current?.focus();
  }
  const enterInclui = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); incluir(); } };
  const rotulo = "mb-1 block text-xs font-semibold text-muted-foreground";

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-[minmax(240px,3fr)_repeat(7,minmax(0,1fr))_auto]">
          <div className="relative col-span-2 md:col-span-4 xl:col-span-1">
            <label htmlFor="busca" className={rotulo}>Produto (código ou nome)</label>
            <input
              id="busca" ref={buscaRef} type="search" autoComplete="off" value={busca} placeholder="Clique para ver os produtos"
              role="combobox" aria-expanded={aberta} aria-controls="sugestoes" aria-activedescendant={aberta && atual >= 0 ? `sug-${atual}` : undefined}
              onClick={() => setAberta(true)} onBlur={() => setAberta(false)}
              onChange={(e) => { setBusca(e.target.value); setSel(null); setMarcado(-1); setAberta(true); listaRef.current?.scrollTo({ top: 0 }); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); if (!aberta) setAberta(true); else marcar(Math.min(atual + 1, sugestoes.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); marcar(Math.max(atual - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); if (aberta) escolher(sugestoes[atual]); else if (sel) qtdRef.current?.focus(); }
                else if (e.key === "Escape") { limparEntrada(); setAberta(false); }
              }}
              className={cn(CAMPO, "h-11")}
            />
            {aberta && (
              <ul id="sugestoes" ref={listaRef} role="listbox" aria-label="Produtos" onMouseDown={(e) => e.preventDefault()}
                className="absolute inset-x-0 top-full z-20 mt-1 max-h-[60vh] min-w-[min(640px,90vw)] overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
                <li role="presentation" className="sticky top-0 flex gap-x-4 border-b border-border bg-muted px-3 py-1.5 text-xs font-semibold text-muted-foreground">
                  <span className="w-20 shrink-0">Código</span><span className="flex-1">Descrição</span><span>Estoque</span><span className="w-24 text-right">Preço</span>
                </li>
                {sugestoes.map((p, i) => (
                  <li key={p.id} id={`sug-${i}`} role="option" aria-selected={i === atual} aria-disabled={p.preco <= 0}
                    onMouseEnter={() => setMarcado(i)} onMouseDown={(e) => { e.preventDefault(); escolher(p); }}
                    className={cn("flex min-h-11 cursor-pointer flex-wrap items-center gap-x-4 px-3 py-2", i === atual && "bg-blue-100 dark:bg-blue-500/20", p.preco <= 0 && "cursor-not-allowed opacity-60")}>
                    <span className="w-20 shrink-0 text-sm text-muted-foreground">{p.codigo}</span>
                    <span className="min-w-0 flex-1 font-semibold">{p.descricao}</span>
                    <Estoque p={p} className="text-sm" />
                    <span className="w-24 text-right font-semibold tabular-nums">{p.preco > 0 ? formatBRL(p.preco) : "Sem preço"}</span>
                  </li>
                ))}
                {achados.length > sugestoes.length && <li className="px-3 py-3 text-sm text-muted-foreground">Mostrando {sugestoes.length} de {achados.length}. Digite para achar os outros.</li>}
                {sugestoes.length === 0 && <li className="px-3 py-3 text-muted-foreground">Nenhum produto com esse nome ou código.</li>}
              </ul>
            )}
          </div>
          <div>
            <span className={rotulo}>Unitário</span>
            <p className="flex h-11 items-center justify-end rounded-lg bg-muted px-3 tabular-nums">{num(unitario)}</p>
          </div>
          <label>
            <span className={rotulo}>Desc. unit. (%)</span>
            <input inputMode="decimal" value={descPct} disabled={!sel || !podeDesconto} placeholder="0,00" onKeyDown={enterInclui}
              onChange={(e) => { const t = limpaNum(e.target.value); setDescPct(t); setDescRs(t ? num(round2((unitario * Math.min(100, parseDecimal(t) || 0)) / 100)) : ""); }}
              className={cn(CAMPO, "h-11 text-right")} />
          </label>
          <label>
            <span className={rotulo}>Desc. unit. (R$)</span>
            <input inputMode="decimal" value={descRs} disabled={!sel || !podeDesconto} placeholder="0,00" onKeyDown={enterInclui}
              onChange={(e) => { const t = limpaNum(e.target.value); setDescRs(t); setDescPct(t && unitario > 0 ? num(((parseDecimal(t) || 0) / unitario) * 100) : ""); }}
              className={cn(CAMPO, "h-11 text-right")} />
          </label>
          <div>
            <span className={rotulo}>Unit. c/ desc.</span>
            <p className={cn("flex h-11 items-center justify-end rounded-lg bg-muted px-3 tabular-nums", rsNum > 0 && "font-semibold")}>{num(unitLiq)}</p>
          </div>
          <div>
            <span className={rotulo}>Unidade</span>
            {sel && sel.unidades.length > 1 ? (
              <SelectMenu value={String(un)} title="Unidade" triggerClassName="h-11 w-full rounded-lg"
                options={sel.unidades.map((u, i) => ({ value: String(i), label: u.sigla }))} onChange={(v) => { setUn(Number(v)); setDescPct(""); setDescRs(""); }} />
            ) : <p className="flex h-11 items-center rounded-lg bg-muted px-3 text-muted-foreground">{sel?.unidades[0].sigla ?? "—"}</p>}
          </div>
          <label>
            <span className={rotulo}>Quantidade</span>
            <input ref={qtdRef} inputMode="decimal" value={qtd} disabled={!sel} onFocus={(e) => e.target.select()} onKeyDown={enterInclui}
              onChange={(e) => setQtd(limpaNum(e.target.value))} className={cn(CAMPO, "h-11 text-right font-semibold")} />
          </label>
          <div>
            <span className={rotulo}>Saída</span>
            <SelectMenu value={saida} title="Saída" triggerClassName="h-11 w-full rounded-lg" options={SAIDAS} onChange={(v) => setSaida(v as PdvSaida)} />
          </div>
          <button type="button" disabled={!podeIncluir} onClick={incluir} className={cn(PRIMARIO, "col-span-2 h-11 px-5 md:col-span-1")}>Incluir</button>
        </div>
        {podeDesconto && rsNum > 0 && pctNum > 0 && <p className="mt-2 text-xs text-muted-foreground">Desconto de {num(pctNum)}% por unidade ({formatBRL(rsNum)}); o limite do seu desconto vale para o pedido.</p>}
      </div>

      <div className="relative overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead>
            <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
              <th scope="col" className="w-3 py-2 pl-3" />
              <th scope="col" className="px-2 py-2 font-semibold">Código</th>
              <th scope="col" className="px-2 py-2 font-semibold">Descrição</th>
              <th scope="col" className="px-2 py-2 font-semibold">UN</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Quantidade</th>
              <th scope="col" className="px-2 py-2 font-semibold">Saída</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Valor unitário</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Total produtos</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Total desc.</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Vlr unit. líq.</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Total líquido</th>
              <th scope="col" className="w-12 px-1 py-2"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          {linhas.length === 0 && (
            <tbody><tr><td colSpan={12} className="px-3 py-10 text-center text-muted-foreground">Escolha um produto na linha acima e clique em Incluir (ou Enter).</td></tr></tbody>
          )}
          {linhas.map((l) => {
            const p = l.produto;
            const q = parseDecimal(l.qtd) || 0;
            const total = cheio(l), desc = descontoLinha(l), liq = Math.max(0, round2(total - desc));
            const unit = q > 0 ? total / q : round2(p.preco * fatorDe(l));
            return (
              <tbody key={p.id} className="border-b border-border last:border-0">
                <tr>
                  <td className="py-1.5 pl-3"><span title={SAIDAS.find((x) => x.value === l.saida)?.label} className={cn("block h-2.5 w-2.5 rounded-full", COR_SAIDA[l.saida])} /></td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-muted-foreground">{p.codigo}</td>
                  <th scope="row" className="px-2 py-1.5 font-semibold">{p.descricao}
                    <span className={cn("block text-xs font-normal", passaDoEstoque(l) ? "text-amber-800 dark:text-amber-200" : "text-muted-foreground")}>
                      Estoque {p.estoque == null ? "–" : `${semPontos(p.estoque)} ${p.unidades[0].sigla}`}
                    </span>
                  </th>
                  <td className="px-2 py-1.5">
                    {p.unidades.length > 1 ? (
                      <SelectMenu value={String(l.unidade)} title={`Unidade de ${p.descricao}`} triggerClassName="h-9 rounded-lg"
                        options={p.unidades.map((u, i) => ({ value: String(i), label: u.sigla }))} onChange={(v) => mudar(p.id, { unidade: Number(v) })} />
                    ) : <span className="text-muted-foreground">{p.unidades[0].sigla}</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input data-qtd={p.id} inputMode="decimal" aria-label={`Quantidade de ${p.descricao}`} value={l.qtd}
                      onFocus={(e) => e.target.select()} onChange={(e) => mudar(p.id, { qtd: limpaNum(e.target.value) })}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscaRef.current?.focus(); } }}
                      className={cn(CAMPO, "h-9 w-20 text-right font-semibold")} />
                  </td>
                  <td className="px-2 py-1.5">
                    <SelectMenu value={l.saida} triggerClassName="h-9 w-40 rounded-lg" title={`Saída de ${p.descricao}`}
                      options={SAIDAS} onChange={(v) => mudar(p.id, { saida: v as PdvSaida })} />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{num(unit)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{num(total)}</td>
                  <td className="px-2 py-1.5 text-right">
                    {podeDesconto ? (
                      <input inputMode="decimal" aria-label={`Desconto em R$ de ${p.descricao}`} placeholder="0,00"
                        value={l.descPorUn || l.descPct ? num(desc) : l.desc ?? ""}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => mudar(p.id, { desc: limpaNum(e.target.value) || undefined, descPct: false, descPorUn: false })}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscaRef.current?.focus(); } }}
                        className={cn(CAMPO, "h-9 w-24 text-right tabular-nums")} />
                    ) : <span className="tabular-nums text-muted-foreground">{num(desc)}</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{num(q > 0 ? liq / q : unit)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{num(liq)}</td>
                  <td className="px-1 py-1.5">
                    <div className="flex justify-end">
                      <button type="button" aria-label={`Tirar ${p.descricao} do pedido`} onClick={() => { remover(p.id); buscaRef.current?.focus(); }} className={cn(BOTAO, "w-11 px-0 text-xl text-muted-foreground hover:bg-muted")}>×</button>
                    </div>
                  </td>
                </tr>
                {passaDoEstoque(l) && (
                  <tr><td colSpan={12} className="px-3 pb-3"><AvisoEstoque l={l} /></td></tr>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
    </div>
  );
}

function TipoDesconto({ pct, mudar }: { pct: boolean; mudar: (pct: boolean) => void }) {
  return (
    <div role="group" aria-label="Tipo de desconto" className="flex gap-1">
      <button type="button" aria-pressed={!pct} onClick={() => mudar(false)} className={cn(opcao(!pct), "w-11")}>R$</button>
      <button type="button" aria-pressed={pct} onClick={() => mudar(true)} className={cn(opcao(pct), "w-11")}>%</button>
    </div>
  );
}

function EscolherCliente({ dados, conectado, aoCriar, valor, mudar }: { dados: PdvDados; conectado: boolean; aoCriar: (c: ClienteCriado) => Promise<void>; valor: string; mudar: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState(false);
  const [aviso, setAviso] = useState("");
  const [q, setQ] = useState("");
  const atual = dados.clientes.find((c) => c.id === valor);
  const lista = useMemo(() => {
    const t = semAcento(q.trim());
    const dig = q.replace(/\D/g, "");
    if (!t) return dados.clientes.filter((c) => c.id !== CONSUMIDOR_FINAL_ID).slice(0, 50);
    return dados.clientes.filter((c) => {
      const b = semAcento(c.busca ?? c.nome);
      return b.includes(t) || (dig.length >= 3 && b.includes(dig));
    }).slice(0, 50);
  }, [q, dados.clientes]);
  const escolher = (id: string) => { mudar(id); setAberto(false); setQ(""); setAviso(""); };
  if (novo) return (
    <div className="space-y-3">
      <EscClose onClose={() => setNovo(false)} />
      <p className="font-semibold">Novo cliente</p>
      <NovoCliente nomeInicial={q.trim()} terminalId={dados.terminal.id} cancelar={() => setNovo(false)}
        aoCriar={async (c) => { await aoCriar(c); setNovo(false); escolher(c.id); setAviso(c.aviso ?? ""); }} />
    </div>
  );
  if (!aberto) return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">Cliente</p>
      <button type="button" onClick={() => setAberto(true)} aria-label={`Cliente: ${atual?.nome ?? "Consumidor final"}. Trocar`}
        className="flex h-12 w-full items-center justify-between gap-3 rounded-lg border border-input bg-background px-3 text-left text-base hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate">{atual?.nome ?? "Consumidor final"}</span>
        <span className="shrink-0 text-sm font-semibold text-blue-700 dark:text-blue-300">Trocar</span>
      </button>
      {aviso && <p role="status" className="text-sm text-muted-foreground">{aviso}</p>}
    </div>
  );
  return (
    <div className="space-y-2">
      <EscClose onClose={() => { setAberto(false); setQ(""); }} />
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Cliente</span>
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, fantasia ou CPF/CNPJ" className={cn(CAMPO, "h-12")} />
      </label>
      <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {lista.map((c) => (
          <li key={c.id}><button type="button" onClick={() => escolher(c.id)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted">
            <span>{c.nome}</span>{c.doc && <span className="whitespace-nowrap text-sm text-muted-foreground">final {c.doc}</span>}
          </button></li>
        ))}
        {q.trim() && lista.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Nenhum cliente encontrado.</li>}
        {!q.trim() && dados.clientes.length > 51 && <li className="px-3 py-2 text-xs text-muted-foreground">{dados.clientes.length - 1} clientes. Digite para achar os outros.</li>}
        <li><button type="button" onClick={() => escolher(CONSUMIDOR_FINAL_ID)} className="min-h-11 w-full px-3 py-2 text-left font-semibold hover:bg-muted">Consumidor final</button></li>
      </ul>
      {dados.podeCadastrar && (conectado
        ? <button type="button" className={cn(SECUNDARIO, "w-full")} onClick={() => setNovo(true)}>Cadastrar cliente novo</button>
        : <p className="text-sm text-muted-foreground">Cadastrar cliente novo precisa de internet.</p>)}
    </div>
  );
}

/** Vale-retirada: só os itens do depósito, com o código do pedido. */
function vale(p: PedidoPrintData, codigo: string, descricoes: Set<string>): PedidoPrintData {
  const itens = p.itens.filter((i) => descricoes.has(i.descricao));
  return { ...p, itens, valorProdutos: 0, valorFrete: 0, valorTotal: 0, formaPagamento: "PAGO", observacoes: `VALE-RETIRADA ${codigo} — apresente no depósito` };
}

async function imprimir(p: PedidoPrintData) {
  try { await printEscPosUSB(buildPedidoEscPos(p, 48)); }
  catch { try { printPedidoTermicaDialog(p); } catch { /* "Imprimir de novo" continua na tela */ } }
}

/** 5596991234567 → (96) 99123-4567; outros países ficam com +DDI. */
function formatarFone(t: string) {
  const d = t.replace(/\D/g, "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const n = d.slice(4);
    return `(${d.slice(2, 4)}) ${n.slice(0, n.length - 4)}-${n.slice(-4)}`;
  }
  return `+${d}`;
}

function Salvo({ pedido, nova }: { pedido: PdvPedidoLocal; nova: () => void }) {
  const enviado = pedido.situacao === "ENVIADO";
  const rec = pedido.envio.recebimento;
  const troco = rec ? trocoDe(rec, round2(pedido.total - pedido.envio.credito)) : 0;
  return (
    <Centro>
      <div className="w-full max-w-lg space-y-5 rounded-xl border border-border bg-card p-6 sm:p-8">
        <h2 className="text-2xl font-bold">{rec ? "Venda recebida" : enviado ? "Pedido enviado ao caixa" : "Pedido salvo neste aparelho"}</h2>
        {troco > 0 && <p className="flex items-center justify-between rounded-lg bg-green-100 px-4 py-3 text-lg font-semibold text-green-800 dark:bg-green-500/20 dark:text-green-200"><span>Troco</span><span className="text-3xl tabular-nums">{formatBRL(troco)}</span></p>}
        <dl className="flex flex-wrap justify-between gap-4 border-y border-border py-4">
          <div><dt className="text-sm text-muted-foreground">Pedido</dt><dd className="text-2xl font-bold">{pedido.envio.numero}</dd></div>
          {pedido.numeroErp && <div><dt className="text-sm text-muted-foreground">No ERP</dt><dd className="text-2xl font-bold">{pedido.numeroErp}</dd></div>}
          <div><dt className="text-sm text-muted-foreground">Total</dt><dd className="text-2xl font-bold tabular-nums">{formatBRL(pedido.total)}</dd></div>
        </dl>
        <p aria-live="polite" className="text-muted-foreground">
          {pedido.erro ?? pedido.conferir ?? (rec ? (enviado ? "Estoque e caixa já registrados no ERP." : "Salva neste aparelho. O estoque e o caixa são registrados no ERP quando a internet voltar.") : enviado ? "Já está na fila do caixa para receber o pagamento." : "Vai para o ERP sozinho quando a internet voltar. O comprovante sai com este número.")}
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" autoFocus onClick={nova} className={cn(PRIMARIO, "min-h-12 flex-1")}>Nova venda</button>
          <button type="button" onClick={() => imprimir(pedido.print)} className={cn(SECUNDARIO, "min-h-12")}>Imprimir de novo</button>
          {rec && emiteNoFiscal(rec.documentoFiscal) && enviado && pedido.idErp && pedido.numeroErp && (
            <a href={linkEmitirNota(pedido.idErp, pedido.numeroErp)} target="_blank" rel="noreferrer" className={cn(SECUNDARIO, "min-h-12 inline-flex items-center")}>
              Emitir NF-e no Fiscal
            </a>
          )}
        </div>
      </div>
    </Centro>
  );
}

function Pedidos({ pedidos, tentar, excluir, voltar }: {
  pedidos: PdvPedidoLocal[]; tentar: () => Promise<void>; excluir: (p: PdvPedidoLocal) => Promise<void>; voltar: () => void;
}) {
  const [indo, setIndo] = useState(false);
  const pendentes = pedidos.filter((p) => p.situacao !== "ENVIADO").length;
  const recebidoHoje = resumoDoDia(pedidos, diaSP(new Date()), (iso) => diaSP(new Date(iso)));
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">{pendentes === 0 ? "Tudo enviado" : pendentes === 1 ? "1 pedido para enviar" : `${pendentes} pedidos para enviar`}</h2>
          <p className="text-muted-foreground">{pendentes === 0 ? "Pedidos dos últimos 7 dias neste aparelho." : "Não limpe os dados do navegador antes do envio."}</p>
        </div>
        <div className="flex gap-3">
          <button type="button" className={SECUNDARIO} onClick={voltar}>Voltar à venda</button>
          {pendentes > 0 && <button type="button" disabled={indo} className={PRIMARIO} onClick={async () => { setIndo(true); try { await tentar(); } finally { setIndo(false); } }}>{indo ? "Enviando…" : "Enviar agora"}</button>}
        </div>
      </div>
      {recebidoHoje.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 rounded-xl border border-border bg-card p-4">
          {[...recebidoHoje, { forma: "Recebido hoje neste aparelho", valor: round2(recebidoHoje.reduce((s, x) => s + x.valor, 0)) }].map((x) => (
            <div key={x.forma}><dt className="text-sm text-muted-foreground">{x.forma}</dt><dd className="text-lg font-bold tabular-nums">{formatBRL(x.valor)}</dd></div>
          ))}
        </dl>
      )}
      {pedidos.length === 0 && <p className="text-muted-foreground">Nenhuma venda neste aparelho ainda.</p>}
      <ul className="space-y-3">
        {pedidos.map((p) => (
          <li key={p.chave} className="space-y-2 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-lg font-bold">{p.envio.numero}</span>
              <span className="text-sm text-muted-foreground">{hora(p.envio.vendidoEm)}</span>
              <span className="min-w-0 flex-1 truncate">{p.clienteNome}</span>
              <span className="font-bold tabular-nums">{formatBRL(p.total)}</span>
              <span className={cn("rounded-md px-2.5 py-1 text-sm font-semibold",
                p.conferir ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" :
                p.situacao === "ENVIADO" ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" :
                p.situacao === "ERRO" ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200" :
                "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100")}>
                {p.conferir ? `Conferir no caixa: ${p.numeroErp}` : p.situacao === "ENVIADO" ? `Enviado: ${p.numeroErp}` : p.situacao === "ERRO" ? "Não aceito" : "Para enviar"}
              </span>
            </div>
            {p.envio.recebimento && <p className="text-sm">Recebido: {[...(p.envio.credito > 0 ? [FORMA_CREDITO] : []), ...p.envio.recebimento.pagamentos.map((x) => x.forma)].join(" + ")}</p>}
            {(p.erro || p.conferir || p.aviso) && <p className="text-sm text-muted-foreground">{p.erro ?? p.conferir ?? p.aviso}</p>}
            <div className="flex gap-2">
              <button type="button" className={SECUNDARIO} onClick={() => imprimir(p.print)}>Imprimir</button>
              {/* Venda com dinheiro já recebido não pode ser apagada do aparelho. */}
              {p.situacao === "ERRO" && !p.envio.recebimento && (
                <button type="button" className={cn(SECUNDARIO, "text-danger")}
                  onClick={() => { if (confirm(`Excluir o pedido ${p.envio.numero}? Ele não foi para o ERP e não dá para recuperar.`)) void excluir(p); }}>
                  Excluir
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
