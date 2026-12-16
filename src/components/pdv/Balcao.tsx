"use client";

// Balcão: monta o pedido, salva no aparelho e envia ao ERP quando há internet.
// A venda NUNCA espera a rede: salvar é local; o envio corre por trás.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { calcularLinha, descontarItem, descontoMaximo, diaSP, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2, totalDasLinhas } from "@/lib/pdv/calculo";
import { gravarDados, lerDados, limparEnviados, listarPedidos, salvarVenda, atualizarPedido, excluirPedido } from "@/lib/pdv/banco";
import { chamar, enviarPendentes } from "@/lib/pdv/envio";
import { resumoDoDia, saidasNaoRefletidas, trocoDe } from "@/lib/pdv/recebimento";
import type { PdvDados, PdvPedidoLocal, PdvProduto, PdvRecebimento } from "@/lib/pdv/tipos";
import { BOTAO, CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";
import Receber from "./Receber";

type Rede = "verificando" | "conectado" | "offline" | "login";
type Linha = {
  produto: PdvProduto; qtd: string; unidade: number;
  /** Desconto só neste produto. O campo fica escondido até abrir no "⋯". */
  desc?: string; descPct?: boolean; descAberto?: boolean;
};
type Exibicao = "cartoes" | "lista";
/** Venda aberta por PDV › WhatsApp › "Fazer pedido no Balcão" (/balcao?wa=<conversa>). */
type PedidoWa = { conversaId: string; nome: string | null; telefone: string; clienteId: string | null };

type Tela = { t: "venda" } | { t: "pedidos" } | { t: "salvo"; pedido: PdvPedidoLocal };

const A_PRAZO = "A prazo";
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
    await recarregarPedidos();
    if (envio !== "ok") { setRede(envio); return; }
    if (Date.now() - ultimaCarga.current > DADOS_A_CADA_MS) {
      const r = await buscarDados(terminal);
      setRede(r);
      if (r === "conectado") void chamar("/api/auth/refresh", { method: "POST" });
      return;
    }
    const ping = await chamar("/api/versao");
    setRede(!ping ? "offline" : ping.status === 401 ? "login" : ping.ok ? "conectado" : "offline");
  }, [buscarDados, recarregarPedidos]);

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
            wa={wa}
            largarWa={largarWa}
            aoSalvar={(p) => { largarWa(); setTela({ t: "salvo", pedido: p }); void recarregarPedidos(); void sincronizar(); }}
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
        {tela.t === "salvo" && (
          <Salvo pedido={pedidos.find((p) => p.chave === tela.pedido.chave) ?? tela.pedido} nova={() => setTela({ t: "venda" })} />
        )}
      </>
    );
  }

  return (
    <div data-balcao className="flex min-h-screen flex-col bg-slate-100 text-foreground dark:bg-background">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2.5 sm:px-6">
        <h1 className="text-lg font-bold">{dados ? dados.terminal.nome : "Balcão"}</h1>
        <SeloRede rede={rede} />
        <div className="flex-1" />
        {dados && <BotaoInstalar />}
        {dados && (
          <button type="button" className={SECUNDARIO} onClick={() => setTela(tela.t === "pedidos" ? { t: "venda" } : { t: "pedidos" })}>
            {tela.t === "pedidos" ? "Voltar à venda" : pendentes === 0 ? "Pedidos" : pendentes === 1 ? "1 pedido para enviar" : `${pendentes} pedidos para enviar`}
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
  return l.descPct ? round2((cheio(l) * v) / 100) : round2(v);
}

const semPontos = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const passaDoEstoque = (l: Linha) => l.produto.estoque != null && qtdBase(l) > l.produto.estoque;

function Estoque({ p, className }: { p: PdvProduto; className?: string }) {
  if (p.estoque == null) return <span className={cn("text-muted-foreground", className)}>Sem estoque lançado</span>;
  return (
    <span className={cn("tabular-nums", p.estoque <= 0 ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground", className)}>
      Estoque: {semPontos(p.estoque)} {p.unidades[0].sigla}
    </span>
  );
}

// A escolha é do aparelho: o computador pode usar lista e o celular, cartões.
const CHAVE_EXIBICAO = "balcao:exibicao";
function lerExibicao(): Exibicao {
  try { return localStorage.getItem(CHAVE_EXIBICAO) === "lista" ? "lista" : "cartoes"; } catch { return "cartoes"; }
}

function Venda({ dados, aviso, conectado, wa, largarWa, aoSalvar }: {
  dados: PdvDados; aviso: string; conectado: boolean; wa: PedidoWa | null; largarWa: () => void; aoSalvar: (p: PdvPedidoLocal) => void;
}) {
  const [busca, setBusca] = useState("");
  const [exibicao, setExibicao] = useState<Exibicao>(lerExibicao);
  const buscaRef = useRef<HTMLInputElement>(null);
  function trocarExibicao(e: Exibicao) {
    setExibicao(e);
    try { localStorage.setItem(CHAVE_EXIBICAO, e); } catch { /* vale só até fechar */ }
  }
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [clienteId, setClienteId] = useState(CONSUMIDOR_FINAL_ID);
  const [entrega, setEntrega] = useState<"RETIRADA" | "ENTREGA">("RETIRADA");
  const [forma, setForma] = useState("");
  const [usaCredito, setUsaCredito] = useState(false);
  const [creditoTxt, setCreditoTxt] = useState(""); // vazio = o máximo possível
  const [descTxt, setDescTxt] = useState("");
  const [descPct, setDescPct] = useState(false); // false = R$, true = %
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [recebendo, setRecebendo] = useState(false);
  // Contato do WhatsApp já é cliente: entra escolhido (se o aparelho conhece).
  useEffect(() => {
    if (wa?.clienteId && dados.clientes.some((c) => c.id === wa.clienteId)) { setClienteId(wa.clienteId); setUsaCredito(false); setCreditoTxt(""); }
  }, [wa?.clienteId, dados.clientes]);

  const achados = useMemo(() => {
    const q = semAcento(busca.trim());
    return dados.produtos.filter((p) => semAcento(`${p.descricao} ${p.codigo}`).includes(q)).slice(0, 60);
  }, [busca, dados.produtos]);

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
  const total = Math.max(0, round2(subtotal - descTotal));
  const cliente = dados.clientes.find((c) => c.id === clienteId);
  const prazo = forma === A_PRAZO;
  // Crédito é uma forma de pagamento: cobre tudo ou parte; o resto vai em outra.
  const saldo = dados.permiteCredito ? cliente?.credito ?? 0 : 0;
  const maximo = Math.min(saldo, total);
  const credito = usaCredito && !prazo ? round2(Math.min(maximo, creditoTxt ? parseDecimal(creditoTxt) || 0 : maximo)) : 0;
  const resto = round2(total - credito);
  const formaResto = resto > 0 ? forma : "";
  const falta =
    !dados.configurado ? "O gerente precisa definir os padrões em PDV, Balcão." :
    linhas.length === 0 ? "" :
    linhas.some((l) => qtdBase(l) <= 0) ? "Informe a quantidade de todos os produtos." :
    avisoDesconto ? avisoDesconto :
    resto > 0 && !forma ? (credito > 0 ? `Faltam ${formatBRL(resto)}. Escolha a outra forma de pagamento.` : "Escolha como o cliente vai pagar.") :
    prazo && clienteId === CONSUMIDOR_FINAL_ID ? "Para vender a prazo, escolha um cliente cadastrado." : "";
  const podeSalvar = linhas.length > 0 && !falta && !salvando;

  const mudar = (id: string, m: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.produto.id === id ? { ...l, ...m } : l)));
  const somar = (l: Linha, d: number) => {
    const q = (parseDecimal(l.qtd) || 0) + d;
    if (q <= 0) setLinhas((ls) => ls.filter((x) => x.produto.id !== l.produto.id));
    else mudar(l.produto.id, { qtd: String(Math.round(q * 1000) / 1000).replace(".", ",") });
  };
  const remover = (id: string) => setLinhas((ls) => ls.filter((x) => x.produto.id !== id));
  function adicionar(p: PdvProduto) {
    const ja = linhas.find((l) => l.produto.id === p.id);
    if (ja) somar(ja, 1);
    else setLinhas((ls) => [...ls, { produto: p, qtd: "1", unidade: 0 }]);
  }

  // Crédito sem internet poderia ser gasto duas vezes (aqui e em outro lugar).
  const caixa = dados.caixa ?? null;
  const naoRecebe = !caixa || prazo ? "" : credito > 0 && !conectado ? "Sem internet, o crédito do cliente só pode ser usado no caixa. Tire o crédito para receber aqui." : "";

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
          clienteId, entrega, desconto, credito, forma: prazo ? null : formaResto || null, prazo, observacoes: obsFinal,
          waConversaId: wa?.conversaId ?? null,
          itens: linhas.map((l, i) => ({ itemId: l.produto.id, ...calculo(l), desconto: porItem[i].desconto })),
          ...(recebimento ? { recebimento } : {}),
        },
        print: comprovante(numero),
      }));
      setRecebendo(false);
      setLinhas([]); setClienteId(CONSUMIDOR_FINAL_ID); setEntrega("RETIRADA"); setForma(""); setUsaCredito(false); setCreditoTxt(""); setDescTxt(""); setObs(""); setBusca("");
      aoSalvar(pedido);
      void imprimir(pedido.print);
    } catch {
      setErro("O pedido não foi salvo. Confira se há espaço no aparelho e tente de novo.");
    } finally { setSalvando(false); }

    function comprovante(numero: string): PedidoPrintData {
      const liquidas = ratearDesconto(linhas.map((l, i) => descontarItem(calcularLinha(calculo(l)), porItem[i].desconto)), desconto);
      return {
        numero, status: "CONFIRMADO", dataEmissao: `${diaSP(agora)}T00:00:00.000Z`,
        condicaoPagamento: prazo ? dados.condicaoPrazo : dados.condicaoVista, formaPagamento: prazo ? null : [
          credito > 0 ? `${FORMA_CREDITO} ${formatBRL(credito)}` : "",
          ...(recebimento ? recebimento.pagamentos.map((x) => (recebimento.pagamentos.length > 1 ? `${x.forma} ${formatBRL(x.valor)}` : x.forma)) : [formaResto]),
        ].filter(Boolean).join(" + "),
        vendedor: dados.vendedor,
        observacoes: [obsFinal, recebimento ? `RECEBIDO${trocoDe(recebimento, resto) > 0 ? ` - troco ${formatBRL(trocoDe(recebimento, resto))}` : ""}` : ""].filter(Boolean).join("\n") || null,
        valorProdutos: total, valorDesconto: 0, valorFrete: 0, valorTotal: total,
        cliente: {
          razaoSocial: cliente?.nome ?? "Consumidor final", nomeFantasia: null, cpfCnpj: null,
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

  if (recebendo && caixa) return (
    <Receber caixa={caixa} aPagar={resto} credito={credito} formaInicial={formaResto} salvando={salvando} erro={erro}
      voltar={() => setRecebendo(false)} confirmar={(rec) => void finalizar(rec)} />
  );

  return (
    <main className="flex flex-1 flex-col gap-5 p-4 sm:p-6 lg:flex-row lg:items-start">
      <section className="min-w-0 flex-1 space-y-4">
        {aviso && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-800 dark:bg-red-500/20 dark:text-red-200">{aviso}</p>}
        <div className="flex items-end justify-between gap-3">
          <label htmlFor="busca" className="text-sm font-semibold">Produto (nome ou código)</label>
          <div role="group" aria-label="Formato da tela" className="flex gap-1">
            <button type="button" aria-pressed={exibicao === "cartoes"} onClick={() => trocarExibicao("cartoes")} className={cn(opcao(exibicao === "cartoes"), "px-4")}>Cartões</button>
            <button type="button" aria-pressed={exibicao === "lista"} onClick={() => trocarExibicao("lista")} className={cn(opcao(exibicao === "lista"), "px-4")}>Lista</button>
          </div>
        </div>
        {exibicao === "lista" ? (
          <VendaEmLista
            achados={achados} busca={busca} setBusca={setBusca} buscaRef={buscaRef} linhas={linhas} podeDesconto={limitePct > 0}
            adicionar={adicionar} mudar={mudar} remover={remover}
          />
        ) : (
          <>
            <input
              id="busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => { const p = achados.find((x) => x.preco > 0); if (e.key === "Enter" && busca.trim() && p) { adicionar(p); setBusca(""); } }}
              placeholder="Digite e aperte Enter" className={cn(CAMPO, "h-14 text-lg")}
            />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {achados.map((p) => (
                <button key={p.id} type="button" disabled={p.preco <= 0} onClick={() => adicionar(p)}
                  className="flex min-h-32 flex-col gap-1 rounded-xl border border-border bg-card p-3 text-left hover:border-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                  <span className="text-xs text-muted-foreground">{p.codigo}</span>
                  <span className="line-clamp-2 font-semibold leading-snug">{p.descricao}</span>
                  <span className="mt-auto text-base font-bold tabular-nums">
                    {p.preco > 0 ? <>{formatBRL(p.preco)} <span className="text-xs font-normal text-muted-foreground">/ {p.unidades[0].sigla}</span></> : "Sem preço"}
                  </span>
                  <Estoque p={p} className="text-sm" />
                </button>
              ))}
            </div>
            {achados.length === 0 && <p className="text-muted-foreground">Nenhum produto com esse nome.</p>}
          </>
        )}
        <p className="text-sm text-muted-foreground">Produtos, preços e estoque salvos neste aparelho em {hora(dados.atualizadoEm)}.</p>
      </section>

      <section aria-label="Pedido" className="w-full shrink-0 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5 lg:w-[420px]">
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
        <EscolherCliente dados={dados} valor={clienteId} mudar={(id) => { setClienteId(id); setUsaCredito(false); setCreditoTxt(""); }} />
        {exibicao === "lista" ? null : linhas.length === 0 ? (
          <p className="py-4 text-muted-foreground">Toque em um produto para começar.</p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {linhas.map((l) => (
              <li key={l.produto.id} className="space-y-2 py-3">
                <div className="flex justify-between gap-3 font-semibold">
                  <span className="min-w-0 flex-1">{l.produto.descricao}</span>
                  <ValorLinha l={l} />
                  {limitePct > 0 && <BotaoDesconto l={l} mudar={mudar} className="-my-2.5 -mr-3" />}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" aria-label={`Diminuir ${l.produto.descricao}`} onClick={() => somar(l, -1)} className={cn(SECUNDARIO, "w-11 px-0 text-xl")}>−</button>
                  <input aria-label={`Quantidade de ${l.produto.descricao}`} inputMode="decimal" value={l.qtd}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => mudar(l.produto.id, { qtd: e.target.value.replace(/[^0-9.,]/g, "") })}
                    className={cn(CAMPO, "h-11 w-20 text-center text-lg font-semibold")} />
                  <button type="button" aria-label={`Aumentar ${l.produto.descricao}`} onClick={() => somar(l, 1)} className={cn(SECUNDARIO, "w-11 px-0 text-xl")}>+</button>
                  {l.produto.unidades.length > 1 ? (
                    <select aria-label={`Unidade de ${l.produto.descricao}`} value={l.unidade} onChange={(e) => mudar(l.produto.id, { unidade: Number(e.target.value) })} className={cn(CAMPO, "h-11 w-auto")}>
                      {l.produto.unidades.map((u, i) => <option key={i} value={i}>{u.sigla}</option>)}
                    </select>
                  ) : <span className="text-sm text-muted-foreground">{l.produto.unidades[0].sigla}</span>}
                  {fatorDe(l) !== 1 && <span className="text-sm text-muted-foreground">{qtdBase(l).toLocaleString("pt-BR")} {l.produto.unidades[0].sigla}</span>}
                </div>
                {passaDoEstoque(l) && <AvisoEstoque l={l} />}
                {l.descAberto && <CampoDesconto l={l} mudar={mudar} />}
              </li>
            ))}
          </ul>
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
        <div role="group" aria-label="Entrega" className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={entrega === "RETIRADA"} onClick={() => setEntrega("RETIRADA")} className={opcao(entrega === "RETIRADA")}>Retira agora</button>
          <button type="button" aria-pressed={entrega === "ENTREGA"} onClick={() => setEntrega("ENTREGA")} className={opcao(entrega === "ENTREGA")}>Entregar depois</button>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Como vai pagar</p>
          {saldo > 0 && (
            <div className="space-y-2">
              <button type="button" aria-pressed={usaCredito} disabled={prazo} onClick={() => { setUsaCredito(!usaCredito); setCreditoTxt(""); }} className={cn(opcao(usaCredito), "w-full justify-between px-4")}>
                <span>Crédito do cliente</span><span className="tabular-nums">saldo {formatBRL(saldo)}</span>
              </button>
              {usaCredito && !prazo && (
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>Valor a abater (R$)</span>
                  <input inputMode="decimal" value={creditoTxt} placeholder={maximo.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    onChange={(e) => setCreditoTxt(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-11 w-36 text-right text-lg font-semibold")} />
                </label>
              )}
              {credito > 0 && <p className="text-sm text-muted-foreground">{resto > 0 ? `Faltam ${formatBRL(resto)} em outra forma:` : "O crédito cobre todo o pedido."}</p>}
            </div>
          )}
          <div role="group" aria-label="Como vai pagar" className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3", credito > 0 && resto <= 0 && "hidden")}>
            {[...dados.formas, ...(dados.permitePrazo ? [A_PRAZO] : [])].map((f) => (
              <button key={f} type="button" aria-pressed={forma === f} onClick={() => setForma(f)} className={opcao(forma === f)}>{f}</button>
            ))}
          </div>
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Observação (opcional)</span>
          <input value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} className={cn(CAMPO, "h-11")} />
        </label>
        {descTotal > 0 && (
          <dl className="space-y-1 text-sm text-muted-foreground">
            <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{formatBRL(subtotal)}</dd></div>
            <div className="flex justify-between"><dt>Desconto</dt><dd className="tabular-nums">− {formatBRL(descTotal)}</dd></div>
          </dl>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-lg font-semibold">Total</span>
          <span className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(total)}</span>
        </div>
        {(falta || erro) && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro || falta}</p>}
        {naoRecebe && <p className="text-sm text-muted-foreground">{naoRecebe}</p>}
        {caixa && !prazo && (
          <button type="button" disabled={!podeSalvar || !!naoRecebe} onClick={() => { setErro(""); setRecebendo(true); }} className={cn(PRIMARIO, "min-h-14 w-full text-lg")}>Receber agora</button>
        )}
        <button type="button" disabled={!podeSalvar} onClick={() => void finalizar()} className={cn(caixa && !prazo ? SECUNDARIO : PRIMARIO, "w-full", caixa && !prazo ? "min-h-12" : "min-h-14 text-lg")}>
          {salvando ? "Salvando…" : caixa && !prazo ? "Enviar para outro caixa receber" : "Finalizar e imprimir"}
        </button>
      </section>
    </main>
  );
}

type Mudar = (id: string, m: Partial<Linha>) => void;

function ValorLinha({ l, empilhar }: { l: Linha; empilhar?: boolean }) {
  const d = descontoLinha(l);
  return (
    <span className="whitespace-nowrap text-right font-semibold tabular-nums">
      {d > 0 && <s className={cn("font-normal text-muted-foreground", empilhar ? "block text-sm" : "mr-2")}>{formatBRL(cheio(l))}</s>}
      {formatBRL(Math.max(0, round2(cheio(l) - d)))}
    </span>
  );
}

function AvisoEstoque({ l }: { l: Linha }) {
  return <p className="text-sm text-amber-800 dark:text-amber-200">Passa do estoque: há {semPontos(l.produto.estoque ?? 0)} {l.produto.unidades[0].sigla}.</p>;
}

/** Desconto do produto fica atrás do "⋯", para não ocupar a tela. */
function BotaoDesconto({ l, mudar, className }: { l: Linha; mudar: Mudar; className?: string }) {
  return (
    <button type="button" title="Desconto neste produto" aria-label={`Desconto em ${l.produto.descricao}`} aria-expanded={!!l.descAberto}
      onClick={() => mudar(l.produto.id, { descAberto: !l.descAberto, descPct: l.descPct ?? true })}
      className={cn(BOTAO, "w-11 shrink-0 px-0 text-xl text-muted-foreground hover:bg-muted", className)}>⋯</button>
  );
}

function CampoDesconto({ l, mudar }: { l: Linha; mudar: Mudar }) {
  const fechar = () => mudar(l.produto.id, { descAberto: false });
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="mr-auto text-sm">Desconto</span>
      <TipoDesconto pct={!!l.descPct} mudar={(descPct) => mudar(l.produto.id, { descPct, desc: "" })} />
      <input autoFocus inputMode="decimal" aria-label={`Valor do desconto em ${l.produto.descricao}`} value={l.desc ?? ""} placeholder="0"
        onChange={(e) => mudar(l.produto.id, { desc: e.target.value.replace(/[^0-9.,]/g, "") })}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") fechar(); }}
        className={cn(CAMPO, "h-11 w-24 text-right text-lg font-semibold")} />
      <button type="button" aria-label={`Tirar desconto de ${l.produto.descricao}`} onClick={() => mudar(l.produto.id, { desc: undefined, descAberto: false })} className={cn(SECUNDARIO, "w-11 px-0 text-xl")}>×</button>
    </div>
  );
}

/**
 * Formato de lista: busca, Enter adiciona e vai para a quantidade, Enter volta
 * para a busca. Dá para lançar o pedido inteiro sem tirar a mão do teclado.
 */
function VendaEmLista({ achados, busca, setBusca, buscaRef, linhas, podeDesconto, adicionar, mudar, remover }: {
  achados: PdvProduto[]; busca: string; setBusca: (v: string) => void; buscaRef: React.RefObject<HTMLInputElement>;
  linhas: Linha[]; podeDesconto: boolean; adicionar: (p: PdvProduto) => void; mudar: Mudar; remover: (id: string) => void;
}) {
  const [marcado, setMarcado] = useState(0);
  const [focar, setFocar] = useState<string | null>(null);
  const tabela = useRef<HTMLTableElement>(null);
  const sugestoes = busca.trim() ? achados.slice(0, 8) : [];
  const atual = Math.min(marcado, Math.max(0, sugestoes.length - 1));

  useEffect(() => {
    if (!focar) return;
    tabela.current?.querySelector<HTMLInputElement>(`[data-qtd="${CSS.escape(focar)}"]`)?.focus();
    setFocar(null);
  }, [focar]);

  function escolher(p: PdvProduto | undefined) {
    if (!p || p.preco <= 0) return;
    adicionar(p);
    setBusca(""); setMarcado(0); setFocar(p.id);
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <input
          id="busca" ref={buscaRef} type="search" autoComplete="off" value={busca} placeholder="Digite e aperte Enter"
          role="combobox" aria-expanded={sugestoes.length > 0} aria-controls="sugestoes" aria-activedescendant={sugestoes.length ? `sug-${atual}` : undefined}
          onChange={(e) => { setBusca(e.target.value); setMarcado(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setMarcado(Math.min(atual + 1, sugestoes.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setMarcado(Math.max(atual - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); escolher(sugestoes[atual]); }
            else if (e.key === "Escape") setBusca("");
          }}
          className={cn(CAMPO, "h-14 text-lg")}
        />
        {busca.trim() && (
          <ul id="sugestoes" role="listbox" aria-label="Produtos encontrados" className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            {sugestoes.map((p, i) => (
              <li key={p.id} id={`sug-${i}`} role="option" aria-selected={i === atual} aria-disabled={p.preco <= 0}
                onMouseEnter={() => setMarcado(i)} onMouseDown={(e) => { e.preventDefault(); escolher(p); }}
                className={cn("flex min-h-12 cursor-pointer flex-wrap items-center gap-x-4 px-3 py-2", i === atual && "bg-blue-100 dark:bg-blue-500/20", p.preco <= 0 && "cursor-not-allowed opacity-60")}>
                <span className="min-w-0 flex-1"><span className="font-semibold">{p.descricao}</span> <span className="text-sm text-muted-foreground">{p.codigo}</span></span>
                <Estoque p={p} className="text-sm" />
                <span className="w-24 text-right font-semibold tabular-nums">{p.preco > 0 ? formatBRL(p.preco) : "Sem preço"}</span>
              </li>
            ))}
            {sugestoes.length === 0 && <li className="px-3 py-3 text-muted-foreground">Nenhum produto com esse nome.</li>}
          </ul>
        )}
      </div>

      <div className="relative overflow-x-auto rounded-xl border border-border bg-card">
        <table ref={tabela} className="w-full min-w-[680px] text-left">
          <thead>
            <tr className="border-b border-border bg-muted text-sm text-muted-foreground">
              <th scope="col" className="px-3 py-2.5 font-semibold">Produto</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Estoque</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Quantidade</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Preço</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Total</th>
              <th scope="col" className="w-24 px-1 py-2.5"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          {linhas.length === 0 && (
            <tbody><tr><td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">Busque um produto acima para começar o pedido.</td></tr></tbody>
          )}
          {linhas.map((l) => {
            const p = l.produto;
            return (
              <tbody key={p.id} className="border-b border-border last:border-0">
                <tr>
                  <th scope="row" className="px-3 py-2 font-semibold">{p.descricao}<span className="block text-xs font-normal text-muted-foreground">{p.codigo}</span></th>
                  <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", passaDoEstoque(l) ? "font-semibold text-amber-800 dark:text-amber-200" : "text-muted-foreground")}>
                    {p.estoque == null ? "—" : semPontos(p.estoque)}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <input data-qtd={p.id} inputMode="decimal" aria-label={`Quantidade de ${p.descricao}`} value={l.qtd}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => mudar(p.id, { qtd: e.target.value.replace(/[^0-9.,]/g, "") })}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscaRef.current?.focus(); } }}
                        className={cn(CAMPO, "h-11 w-20 text-center text-lg font-semibold")} />
                      {p.unidades.length > 1 ? (
                        <select aria-label={`Unidade de ${p.descricao}`} value={l.unidade} onChange={(e) => mudar(p.id, { unidade: Number(e.target.value) })} className={cn(CAMPO, "h-11 w-auto")}>
                          {p.unidades.map((u, i) => <option key={i} value={i}>{u.sigla}</option>)}
                        </select>
                      ) : <span className="text-sm text-muted-foreground">{p.unidades[0].sigla}</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatBRL(round2(p.preco * fatorDe(l)))}</td>
                  <td className="px-3 py-2 text-right"><ValorLinha l={l} empilhar /></td>
                  <td className="px-1 py-2">
                    <div className="flex justify-end">
                      {podeDesconto && <BotaoDesconto l={l} mudar={mudar} />}
                      <button type="button" aria-label={`Tirar ${p.descricao} do pedido`} onClick={() => { remover(p.id); buscaRef.current?.focus(); }} className={cn(BOTAO, "w-11 px-0 text-xl text-muted-foreground hover:bg-muted")}>×</button>
                    </div>
                  </td>
                </tr>
                {(l.descAberto || passaDoEstoque(l)) && (
                  <tr><td colSpan={6} className="space-y-2 px-3 pb-3">
                    {passaDoEstoque(l) && <AvisoEstoque l={l} />}
                    {l.descAberto && <CampoDesconto l={l} mudar={mudar} />}
                  </td></tr>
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

function EscolherCliente({ dados, valor, mudar }: { dados: PdvDados; valor: string; mudar: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [q, setQ] = useState("");
  const atual = dados.clientes.find((c) => c.id === valor);
  const lista = useMemo(() => {
    const t = semAcento(q.trim());
    return t ? dados.clientes.filter((c) => semAcento(c.nome).includes(t)).slice(0, 20) : [];
  }, [q, dados.clientes]);
  const escolher = (id: string) => { mudar(id); setAberto(false); setQ(""); };
  if (!aberto) return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold">Cliente</p>
        <p className="truncate text-lg">{atual?.nome ?? "Consumidor final"}</p>
      </div>
      <button type="button" className={SECUNDARIO} onClick={() => setAberto(true)}>Trocar</button>
    </div>
  );
  return (
    <div className="space-y-2">
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Cliente</span>
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome do cliente" className={cn(CAMPO, "h-12")} />
      </label>
      <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {lista.map((c) => (
          <li key={c.id}><button type="button" onClick={() => escolher(c.id)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted">
            <span>{c.nome}</span>{c.doc && <span className="whitespace-nowrap text-sm text-muted-foreground">final {c.doc}</span>}
          </button></li>
        ))}
        {q.trim() && lista.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Nenhum cliente com esse nome.</li>}
        <li><button type="button" onClick={() => escolher(CONSUMIDOR_FINAL_ID)} className="min-h-11 w-full px-3 py-2 text-left font-semibold hover:bg-muted">Consumidor final</button></li>
      </ul>
    </div>
  );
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
