"use client";

// Programa do PDV: o módulo inteiro num app que abre sem internet. Vender e
// receber gravam no aparelho e o envio corre por trás: nunca esperam a rede. As
// outras telas são as mesmas do ERP, lendo do aparelho quando não há conexão.
import EscClose from "@/components/shared/EscClose";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { buildPedidoEscPos, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { printEscPosUSB } from "@/lib/webusb-print";
import { calcularLinha, descontarItem, descontoMaximo, diaSP, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2, totalDasLinhas } from "@/lib/pdv/calculo";
import {
  atualizarPedido, CaixaFechadoError, ehClienteNovo, excluirPedido, gravarDados, gravarHistorico, lerDados, lerHistorico, limparEnviados,
  listarClientesNovos, listarPedidos, listarRecebimentos, listarTurnos, salvarVenda,
} from "@/lib/pdv/banco";
import { chamar, enviarPendentes } from "@/lib/pdv/envio";
import { ligarLeituraLocal } from "@/lib/pdv/leitura";
import { comSaidas, responderLocal } from "@/lib/pdv/local";
import { compartilhar, ligarRede, redeAgora, useRede, type SituacaoRede } from "@/lib/pdv/rede";
import { ehDinheiro, resumoDoDia, trocoDe } from "@/lib/pdv/recebimento";
import { entradasDaVenda } from "@/lib/pdv/turno";
import { vale } from "@/lib/pdv/vale";
import { temChave } from "@/lib/nav-menu";
import { SessionContext, type SessionUser } from "@/lib/session-context";
import type { DocumentoFiscal, PdvClienteNovo, PdvDados, PdvHistorico, PdvPedidoLocal, PdvProduto, PdvRecebimento, PdvRecebimentoLocal, PdvSaida } from "@/lib/pdv/tipos";
import { DOCUMENTO_PADRAO, avisoDocumento, emiteNoFiscal, linkEmitirNota, opcoesDocumento } from "@/lib/pdv/documento";
import SelectMenu from "@/components/shared/SelectMenu";
import { documentoValido, soDigitos } from "@/lib/cpf-cnpj";
import { BOTAO, CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";
import Receber from "./Receber";
import NovoCliente, { type ClienteCriado } from "./NovoCliente";
import CaixaDoTurno, { useTurno } from "./CaixaDoTurno";
import EsteAparelho, { useInstalar } from "./EsteAparelho";
import FilaDoCaixa from "./FilaDoCaixa";
import Clientes from "./telas/Clientes";
import EstoqueTela from "./telas/Estoque";
import PedidosDoDia from "./telas/PedidosDoDia";
import Resumo from "./telas/Resumo";
import { BarChart3, ClipboardList, Download, Monitor, PackageSearch, Receipt, Users, type LucideIcon } from "lucide-react";

type Rede = "verificando" | "conectado" | "offline" | "login";
type Linha = {
  produto: PdvProduto; qtd: string; unidade: number;
  /** Desconto só neste produto. O campo fica escondido até abrir no "⋯". */
  desc?: string; descPct?: boolean; descAberto?: boolean;
  /** Como o item sai: leva na hora, retira no depósito ou entrega. */
  saida: PdvSaida;
};
/** Venda aberta por PDV › WhatsApp › "Fazer pedido no Balcão" (/balcao?wa=<conversa>). */
type PedidoWa = { conversaId: string; nome: string | null; telefone: string; clienteId: string | null };

type Nome = "venda" | "caixa" | "pedidos" | "clientes" | "estoque" | "resumo" | "aparelho";
type Tela = { t: Nome } | { t: "salvo"; pedido: PdvPedidoLocal };
const MENU: { t: Nome; rotulo: string; icone: LucideIcon; tecla?: string; permissoes?: string[] }[] = [
  { t: "venda", rotulo: "Pré-venda", icone: Monitor, tecla: "F2", permissoes: ["pdv.vendas.inserir"] },
  { t: "caixa", rotulo: "Caixa", icone: Receipt, tecla: "F3", permissoes: ["pdv.caixa.inserir"] },
  { t: "pedidos", rotulo: "Pedidos", icone: ClipboardList },
  { t: "clientes", rotulo: "Clientes", icone: Users, permissoes: ["pdv.clientes.ver"] },
  { t: "estoque", rotulo: "Estoque", icone: PackageSearch, permissoes: ["pdv.estoque.ver"] },
  { t: "resumo", rotulo: "Resumo da loja", icone: BarChart3, permissoes: ["pdv.fechamentos.ver"] },
  { t: "aparelho", rotulo: "Este aparelho", icone: Download },
];

const SAIDAS: { value: PdvSaida; label: string }[] = [
  { value: "AGORA", label: "Leva agora" },
  { value: "DEPOSITO", label: "Retira no depósito" },
  { value: "ENTREGA", label: "Entrega" },
];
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
const HISTORICO_A_CADA_MS = 30 * 60_000;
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
  const [tela, setTela] = useState<Tela>(() => {
    const pedida = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tela");
    return { t: MENU.find((m) => m.t === pedida)?.t ?? "venda" };
  });
  const [recebimentos, setRecebimentos] = useState<PdvRecebimentoLocal[]>([]);
  const [clientesNovos, setClientesNovos] = useState<PdvClienteNovo[]>([]);
  const [historico, setHistorico] = useState<PdvHistorico | null>(null);
  const instalacao = useInstalar();
  const redeLoja = useRede();
  const daVenda = useRef(false); // abriu o caixa no meio de uma venda: volta para ela
  const [wa, setWa] = useState<PedidoWa | null>(null);
  const [waId, setWaId] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("wa") ?? ""));

  const cx = dados?.caixa ?? null;
  const { turno, ultimo, recarregar: recarregarTurno } = useTurno(cx?.empresaId);

  const dadosRef = useRef<PdvDados | null>(null);
  dadosRef.current = dados;
  const ultimaCarga = useRef(0);

  const redeRef = useRef(rede);
  redeRef.current = rede;
  const pendentesRef = useRef(0);

  const recarregarPedidos = useCallback(async () => {
    const [p, r, c] = await Promise.all([listarPedidos(), listarRecebimentos(), listarClientesNovos()]);
    setPedidos(p); setRecebimentos(r); setClientesNovos(c);
  }, []);

  // As telas do ERP, aqui dentro, caem no aparelho quando não há internet.
  useEffect(() => {
    ligarLeituraLocal({
      usarRede: () => redeRef.current !== "offline" && redeRef.current !== "login" && dadosRef.current?.empresaAtiva !== false,
      responder: async (url) => {
        const dados = await lerDados();
        if (!dados) return null;
        const [h, p, r, t, c] = await Promise.all([lerHistorico(), listarPedidos(), listarRecebimentos(), listarTurnos(), listarClientesNovos()]);
        return responderLocal(url, { dados, historico: h, pedidos: p, recebimentos: r, turnos: t, clientesNovos: c, rede: redeAgora() });
      },
    });
    return () => ligarLeituraLocal(null);
  }, []);

  // Central da loja: o que mudar aqui aparece nos outros aparelhos, com ou sem internet.
  useEffect(() => { void ligarRede(dados); }, [dados]);
  useEffect(() => { if (dados?.central) void compartilhar(dados, pedidos, recebimentos, clientesNovos); }, [dados, pedidos, recebimentos, clientesNovos]);

  const buscarHistorico = useCallback(async (terminalId: string) => {
    const res = await chamar(`/api/pdv/historico?terminalId=${encodeURIComponent(terminalId)}`);
    const j = await res?.json().catch(() => null);
    if (res?.ok && j?.data?.pedidos) { await gravarHistorico(j.data); setHistorico(j.data); }
  }, []);

  const buscarDados = useCallback(async (terminalId: string): Promise<Rede> => {
    const res = await chamar(`/api/pdv/dados?terminalId=${encodeURIComponent(terminalId)}`);
    if (!res) return "offline";
    if (res.status === 401) return "login";
    const j = await res.json().catch(() => null);
    if (res.ok && j?.data?.terminal) {
      await gravarDados(j.data);
      setDados((await lerDados()) ?? j.data);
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
    // Um cliente novo que chegou ao ERP muda os dados guardados.
    const d = await lerDados();
    if (d && JSON.stringify(d.apelidos) !== JSON.stringify(dadosRef.current?.apelidos)) setDados(d);
    if (envio !== "ok") { setRede(envio); return; }
    if (Date.now() - ultimaCarga.current > DADOS_A_CADA_MS) {
      const r = await buscarDados(terminal);
      setRede(r);
      if (r === "conectado") {
        void chamar("/api/auth/refresh", { method: "POST" });
        const h = await lerHistorico();
        if (!h || Date.now() - Date.parse(h.geradoEm) > HISTORICO_A_CADA_MS) await buscarHistorico(terminal);
      }
      return;
    }
    const ping = await chamar("/api/versao");
    setRede(!ping ? "offline" : ping.status === 401 ? "login" : ping.ok ? "conectado" : "offline");
  }, [buscarDados, buscarHistorico, recarregarPedidos, recarregarTurno]);

  /** "Atualizar agora": envia a fila e baixa tudo de novo. */
  const atualizarTudo = useCallback(async () => {
    const terminal = dadosRef.current?.terminal.id;
    if (!terminal) return;
    ultimaCarga.current = 0;
    await sincronizar(true);
    await buscarHistorico(terminal);
  }, [sincronizar, buscarHistorico]);

  // Abertura: primeiro o que está no aparelho, depois a rede.
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw-balcao.js", { scope: "/balcao" }).catch(() => {});
    void navigator.storage?.persist?.(); // pede ao navegador para não limpar os pedidos
    (async () => {
      try {
        const d = await lerDados();
        dadosRef.current = d;
        setDados(d);
        setHistorico(await lerHistorico());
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
    // Aba escondida e nada para enviar: não gasta rede nem servidor.
    const deTempos = () => { if (document.visibilityState === "visible" || pendentesRef.current > 0) agora(); };
    const voltou = () => { if (document.visibilityState === "visible") agora(); };
    const caiu = () => setRede("offline");
    const t = setInterval(deTempos, 30_000);
    document.addEventListener("visibilitychange", voltou);
    window.addEventListener("online", agora);
    window.addEventListener("offline", caiu);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", voltou); window.removeEventListener("online", agora); window.removeEventListener("offline", caiu); };
  }, [sincronizar]);

  /** O cliente novo entra na lista guardada, sem esperar a próxima atualização. */
  const clienteCriado = useCallback(async (c: ClienteCriado) => {
    if (ehClienteNovo(c.id)) { await recarregarPedidos(); return; }
    const d = dadosRef.current;
    if (!d || d.clientes.some((x) => x.id === c.id)) return;
    const novo = { ...d, clientes: [...d.clientes, { id: c.id, nome: c.nome, doc: c.doc, credito: 0 }] };
    await gravarDados(novo).catch(() => {}); // se falhar, ainda vale nesta tela
    setDados(novo);
  }, [recarregarPedidos]);

  // Cadastro feito na tela Clientes também vale para a venda aberta.
  useEffect(() => {
    const criou = (e: Event) => { void clienteCriado((e as CustomEvent<ClienteCriado>).detail); };
    window.addEventListener("pdv-cliente", criou);
    return () => window.removeEventListener("pdv-cliente", criou);
  }, [clienteCriado]);

  const caixaPendente = turno && turno.rev !== turno.revEnviada ? 1 : 0;
  const pendentes = pedidos.filter((p) => p.situacao !== "ENVIADO").length + recebimentos.filter((r) => r.situacao !== "ENVIADO").length + clientesNovos.length;
  pendentesRef.current = pendentes + caixaPendente;
  // O que a venda enxerga: estoque já sem o que saiu daqui e os clientes novos.
  const dadosTela = useMemo(() => {
    if (!dados) return null;
    const d = comSaidas(dados, pedidos, recebimentos, redeLoja);
    return clientesNovos.length === 0 ? d : { ...d, clientes: [...d.clientes, ...clientesNovos.map((c) => ({ id: c.id, nome: c.dados.nome, doc: c.dados.cpfCnpj.replace(/\D/g, "").slice(-4), credito: 0 }))] };
  }, [dados, pedidos, recebimentos, clientesNovos, redeLoja]);

  const usuario = useMemo<SessionUser | null>(() => (dados?.usuario ? { ...dados.usuario, email: "", activeEmpresaId: dados.empresaId } : null), [dados?.usuario, dados?.empresaId]);
  const sessao = useMemo(() => ({
    user: usuario, loading: false, refresh: () => {},
    canAccess: (m: string) => !!usuario && (usuario.perfil === "ADMIN" || usuario.modulos.some((x) => x === "*" || x === m || x.startsWith(m + "."))),
  }), [usuario]);
  // Aparelho que ainda não atualizou não sabe quem é o usuário: só vende, como antes.
  const menu = useMemo(() => MENU.filter((m) => !m.permissoes || (usuario ? m.permissoes.some((p) => temChave(usuario, p)) : m.t === "venda" || (m.t === "caixa" && !!cx))), [usuario, cx]);
  // Quem não vende começa no caixa; quem perdeu uma permissão sai da tela dela.
  const atual: Tela = tela.t === "salvo" || menu.some((m) => m.t === tela.t) ? tela : { t: menu[0].t };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const item = menu.find((m) => m.tecla === e.key);
      if (item && dadosRef.current) {
        e.preventDefault();
        flushSync(() => setTela({ t: item.t })); // focar já: quem digita rápido não perde tecla
        document.getElementById(item.t === "venda" ? "busca" : "pedido")?.focus();
      } else if (e.key === "F10") {
        e.preventDefault();
        Array.from(document.querySelectorAll<HTMLButtonElement>("[data-f10]")).find((b) => b.offsetParent && !b.disabled)?.click();
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [menu]);

  let corpo: React.ReactNode;
  if (!pronto) corpo = <Centro><p className="text-muted-foreground">Abrindo…</p></Centro>;
  else if (semBanco) corpo = (
    <Centro><p className="max-w-md text-center">Este navegador não deixa guardar pedidos no aparelho. Abra fora da janela anônima, no Chrome ou no Edge.</p></Centro>
  );
  else if (!dados || !dadosTela) corpo = <Registrar aoRegistrar={async (id) => { const r = await buscarDados(id); setRede(r); if (r === "conectado") void buscarHistorico(id); return r; }} />;
  else {
    corpo = (
      <>
        {/* A venda em andamento fica montada ao olhar os pedidos: nada se perde. */}
        <div className={atual.t === "venda" ? "contents" : "hidden"}>
          <Venda
            dados={dadosTela}
            aviso={avisoDados}
            conectado={rede === "conectado"}
            aoCriarCliente={clienteCriado}
            turnoId={turno?.chave ?? null}
            abrirCaixa={() => { daVenda.current = true; setTela({ t: "caixa" }); }}
            wa={wa}
            largarWa={largarWa}
            aoSalvar={(p) => { largarWa(); setTela({ t: "salvo", pedido: p }); void recarregarPedidos(); void recarregarTurno(); void sincronizar(); }}
          />
        </div>
        {atual.t === "caixa" && cx && (
          <div className="grid flex-1 content-start gap-6 p-4 sm:p-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <FilaDoCaixa dados={dados} conectado={rede === "conectado" && dados.empresaAtiva !== false} turnoId={turno?.chave ?? null} pedidos={pedidos} clientesNovos={clientesNovos} recebimentos={recebimentos}
              abrirCaixa={() => document.getElementById("caixa-do-turno")?.querySelector("input")?.focus()}
              aoReceber={() => { void recarregarPedidos(); void recarregarTurno(); void sincronizar(); }} />
            <section id="caixa-do-turno" aria-label="Caixa deste aparelho" className={cn("h-fit rounded-xl border border-border bg-card p-5", !turno && "order-first xl:order-none")}>
              <CaixaDoTurno empresaId={cx.empresaId} aparelho={dados.terminal.nome} operador={cx.operador} contas={cx.contas} turno={turno} ultimo={ultimo}
                aoMudar={async () => { await recarregarTurno(); void sincronizar(); }}
                aoAbrir={() => { if (daVenda.current) setTela({ t: "venda" }); daVenda.current = false; }} />
            </section>
          </div>
        )}
        {atual.t === "pedidos" && (
          <Pedidos
            pedidos={pedidos} recebimentos={recebimentos} clientesNovos={clientesNovos.length}
            tentar={async () => { for (const p of pedidos) if (p.situacao === "ERRO") await atualizarPedido(p.chave, { situacao: "PENDENTE", erro: undefined }); await sincronizar(); }}
            excluir={async (p) => { await excluirPedido(p.chave); await recarregarPedidos(); }}
          />
        )}
        {atual.t === "clientes" && <Clientes />}
        {atual.t === "estoque" && <EstoqueTela />}
        {atual.t === "resumo" && <Resumo />}
        {atual.t === "aparelho" && <EsteAparelho dados={dados} historico={historico} pendentes={pendentes + caixaPendente} conectado={rede === "conectado"} instalacao={instalacao} atualizar={atualizarTudo} />}
        {atual.t === "salvo" && (
          <Salvo naRede={redeLoja.pedidos.some((p) => p.envio.numero === atual.pedido.envio.numero)} pedido={pedidos.find((p) => p.chave === atual.pedido.chave) ?? atual.pedido} nova={() => setTela({ t: "venda" })} />
        )}
      </>
    );
  }

  return (
    <SessionContext.Provider value={sessao}>
      <div data-balcao className="flex min-h-screen flex-col bg-slate-100 text-foreground dark:bg-background">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2.5 sm:px-6">
          <p className="text-lg font-bold">{dados ? dados.terminal.nome : "PDV"}</p>
          <SeloRede rede={rede} loja={redeLoja.situacao} />
          {redeLoja.situacao === "permissao" && <button type="button" className={SECUNDARIO} onClick={() => void ligarRede(dados, true)}>Ligar à rede da loja</button>}
          <div className="flex-1" />
          {dados && pendentes > 0 && <button type="button" className={SECUNDARIO} onClick={() => setTela({ t: "pedidos" })}>{pendentes === 1 ? "1 para enviar" : `${pendentes} para enviar`}</button>}
          {dados && instalacao.pode && <button type="button" className={SECUNDARIO} onClick={() => void instalacao.instalar()}>Baixar neste aparelho</button>}
        </header>
        {dados?.empresaAtiva === false && rede === "conectado" && <OutraEmpresa dados={dados} trocou={atualizarTudo} />}
        {dados && pronto ? (
          <div className="flex flex-1 flex-col lg:flex-row">
            <nav aria-label="PDV" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-card p-2 lg:w-52 lg:flex-col lg:overflow-visible lg:border-b-0 lg:border-r lg:p-3">
              {menu.map((m) => {
                const on = atual.t === m.t || (atual.t === "salvo" && m.t === "venda");
                return (
                  <button key={m.t} type="button" aria-current={on ? "page" : undefined} onClick={() => { daVenda.current = false; setTela({ t: m.t }); }}
                    className={cn("flex min-h-11 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "text-foreground hover:bg-muted")}>
                    <m.icone aria-hidden className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left">{m.rotulo}</span>
                    {m.t === "caixa" && turno && <span className="text-xs font-normal text-muted-foreground">aberto</span>}
                    {m.tecla && <kbd className="hidden text-xs font-normal text-muted-foreground lg:inline">{m.tecla}</kbd>}
                  </button>
                );
              })}
            </nav>
            <main className="flex min-w-0 flex-1 flex-col">{corpo}</main>
          </div>
        ) : <main className="flex flex-1 flex-col">{corpo}</main>}
      </div>
    </SessionContext.Provider>
  );
}

/** O usuário está no ERP em outra empresa: o envio espera ele voltar para esta. */
function OutraEmpresa({ dados, trocou }: { dados: PdvDados; trocou: () => Promise<void> }) {
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const loja = dados.empresa.nomeFantasia || dados.empresa.razaoSocial;
  async function trocar() {
    setIndo(true); setErro("");
    const res = await chamar("/api/auth/switch-empresa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresaId: dados.empresaId }) });
    if (res?.ok) await trocou();
    else setErro((await res?.json().catch(() => null))?.error ?? "Não foi possível trocar. Tente de novo.");
    setIndo(false);
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 bg-amber-100 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200 sm:px-6">
      <p className="min-w-0 flex-1">Você está no ERP em outra empresa. Este aparelho é de {loja}, e os recebimentos só são enviados com ela escolhida. {erro}</p>
      <button type="button" disabled={indo} className={SECUNDARIO} onClick={trocar}>{indo ? "Trocando…" : `Usar ${loja}`}</button>
    </div>
  );
}

function Centro({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 items-center justify-center p-6">{children}</div>;
}

function SeloRede({ rede, loja }: { rede: Rede; loja: SituacaoRede }) {
  if (rede === "login") return (
    <a href="/login?next=/balcao" className="rounded-lg bg-red-100 px-3 py-2 text-sm font-semibold text-red-800 underline dark:bg-red-500/20 dark:text-red-200">
      Entre de novo para enviar os pedidos
    </a>
  );
  const [texto, cor] =
    rede === "conectado" ? ["Conectado", "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200"] :
    rede === "offline" ? [loja === "ligado" ? "Sem internet: ligado à rede da loja" : loja === "sem" ? "Sem internet: trabalhando normal" : "Sem internet: só este aparelho", "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200"] :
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
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [recebendo, setRecebendo] = useState(false);
  // Contato do WhatsApp já é cliente: entra escolhido (se o aparelho conhece).
  useEffect(() => {
    if (wa?.clienteId && dados.clientes.some((c) => c.id === wa.clienteId)) { setClienteId(wa.clienteId); setUsaCredito(false); setCreditoTxt(""); }
  }, [wa?.clienteId, dados.clientes]);

  const achados = useMemo(() => {
    const q = semAcento(busca.trim());
    return dados.produtos.filter((p) => semAcento(`${p.descricao} ${p.codigo}`).includes(q));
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
  const temEntrega = linhas.some((l) => l.saida === "ENTREGA");
  const temDeposito = linhas.some((l) => l.saida === "DEPOSITO");
  const frete = temEntrega ? round2(Math.max(0, parseDecimal(freteTxt) || 0)) : 0;
  const totalItens = Math.max(0, round2(subtotal - descTotal));
  const total = round2(totalItens + frete);
  const cliente = dados.clientes.find((c) => c.id === clienteId);
  // O cliente cadastrado sem internet chegou ao ERP no meio desta venda.
  const apelido = dados.apelidos?.[clienteId];
  useEffect(() => { if (apelido) setClienteId(apelido); }, [apelido]);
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
    linhas.some((l) => qtdBase(l) <= 0) ? "Informe a quantidade de todos os produtos." :
    avisoDesconto ? avisoDesconto :
    !prazo && resto > 0 && !forma ? (credito > 0 ? `Faltam ${formatBRL(resto)}. Escolha a outra forma de pagamento.` : "Escolha a forma de pagamento.") :
    prazo && consumidor ? "Para vender a prazo, escolha um cliente cadastrado." :
    prazo && ehClienteNovo(clienteId) ? "Este cliente ainda não chegou ao ERP. A prazo, só depois que a internet voltar." :
    temEntrega && consumidor ? "Para entregar, escolha um cliente cadastrado (com endereço)." :
    cpfNota && !documentoValido(cpfNota) ? "CPF ou CNPJ da nota inválido." : "";
  const podeSalvar = linhas.length > 0 && !falta && !salvando;

  const mudar = (id: string, m: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.produto.id === id ? { ...l, ...m } : l)));
  const remover = (id: string) => setLinhas((ls) => ls.filter((x) => x.produto.id !== id));
  function adicionar(p: PdvProduto) {
    const ja = linhas.find((l) => l.produto.id === p.id);
    if (ja) mudar(p.id, { qtd: String(Math.round(((parseDecimal(ja.qtd) || 0) + 1) * 1000) / 1000).replace(".", ",") });
    else setLinhas((ls) => [...ls, { produto: p, qtd: "1", unidade: 0, saida: "AGORA" }]);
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
        emitidoPor: dados.usuario && { id: dados.usuario.id, nome: dados.usuario.nome },
        envio: {
          chave, terminalId: dados.terminal.id, numero, vendidoEm: agora.toISOString(),
          clienteId, entrega: temEntrega ? "ENTREGA" : "RETIRADA", frete, cpfNota: cpfNota || null, condicaoId: condicao?.id ?? null,
          desconto, credito, forma: prazo ? forma || null : formaResto || null, prazo, observacoes: obsFinal,
          waConversaId: wa?.conversaId ?? null,
          itens: linhas.map((l, i) => ({ itemId: l.produto.id, ...calculo(l), desconto: porItem[i].desconto, saida: l.saida })),
          ...(recebimento ? { recebimento: { ...recebimento, documentoFiscal: nota } } : {}),
        },
        print: comprovante(numero),
      }), recebimento?.turnoId && caixa ? {
        turno: recebimento.turnoId, entradas: entradasDaVenda(chave, recebimento.pagamentos, resto, (f) => ehDinheiro(f, caixa)),
      } : undefined);
      setRecebendo(false);
      setLinhas([]); setClienteId(CONSUMIDOR_FINAL_ID); setCondicaoIdx(0); setForma(""); setFreteTxt(""); setCpfTxt(""); setNota(DOCUMENTO_PADRAO); setUsaCredito(false); setCreditoTxt(""); setDescTxt(""); setObs(""); setBusca("");
      aoSalvar(pedido);
      await imprimir(pedido.print);
      // Recebido aqui: o vale-retirada sai junto (o cliente apresenta no depósito).
      if (recebimento && temDeposito) void imprimir(vale(pedido.print, pedido.envio.numero, (i) => pedido.envio.itens[i].saida === "DEPOSITO"));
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
        vendedor: dados.vendedor,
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
    <div className="flex-1 p-4 sm:p-6"><Receber caixa={caixa} aPagar={resto} credito={credito} formaInicial={formaResto} salvando={salvando} erro={erro}
      voltar={() => setRecebendo(false)} confirmar={(rec) => void finalizar({ ...rec, turnoId })} /></div>
  );

  return (
    <div className="flex flex-1 flex-col gap-5 p-4 sm:p-6 xl:flex-row xl:items-start">
      <section className="min-w-0 flex-1 space-y-4">
        {aviso && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-800 dark:bg-red-500/20 dark:text-red-200">{aviso}</p>}
        <label htmlFor="busca" className="block text-sm font-semibold">Produto (nome ou código)</label>
        <VendaEmLista
          achados={achados} busca={busca} setBusca={setBusca} buscaRef={buscaRef} linhas={linhas} podeDesconto={limitePct > 0}
          adicionar={adicionar} mudar={mudar} remover={remover}
        />
        <p className="text-sm text-muted-foreground">Produtos, preços e estoque salvos neste aparelho em {hora(dados.atualizadoEm)}.</p>
      </section>

      <section aria-label="Pedido" className="w-full shrink-0 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5 xl:w-[400px]">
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
        <EscolherCliente dados={dados} aoCriar={aoCriarCliente} valor={clienteId} mudar={(id) => { setClienteId(id); setUsaCredito(false); setCreditoTxt(""); }} />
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
        {(descTotal > 0 || frete > 0) && (
          <dl className="space-y-1 text-sm text-muted-foreground">
            <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{formatBRL(subtotal)}</dd></div>
            {descTotal > 0 && <div className="flex justify-between"><dt>Desconto</dt><dd className="tabular-nums">− {formatBRL(descTotal)}</dd></div>}
            {frete > 0 && <div className="flex justify-between"><dt>Frete</dt><dd className="tabular-nums">+ {formatBRL(frete)}</dd></div>}
          </dl>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-lg font-semibold">Total</span>
          <span className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(total)}</span>
        </div>
        {(falta || erro) && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro || falta}</p>}
        {naoRecebe && <p className="text-sm text-muted-foreground">{naoRecebe}</p>}
        {caixa && !prazo && (
          <button type="button" data-f10 disabled={!podeSalvar || !!naoRecebe} onClick={() => { setErro(""); if (turnoId) setRecebendo(true); else abrirCaixa(); }} className={cn(PRIMARIO, "min-h-14 w-full text-lg")}>{turnoId ? "Receber agora" : "Abrir o caixa para receber"}<kbd className="ml-2 hidden text-sm font-normal opacity-80 lg:inline">F10</kbd></button>
        )}
        <button type="button" data-f10={caixa && !prazo ? undefined : true} disabled={!podeSalvar} onClick={() => void finalizar()} className={cn(caixa && !prazo ? SECUNDARIO : PRIMARIO, "w-full", caixa && !prazo ? "min-h-12" : "min-h-14 text-lg")}>
          {salvando ? "Salvando…" : caixa && !prazo ? "Enviar para outro caixa receber" : "Finalizar e imprimir"}
        </button>
      </section>
    </div>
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
 * Clicar no campo abre todos os produtos; digitar filtra. Enter adiciona e vai
 * para a quantidade, Enter volta para a busca (com a lista fechada, para não
 * cobrir o pedido). Dá para lançar tudo sem tirar a mão do teclado.
 */
function VendaEmLista({ achados, busca, setBusca, buscaRef, linhas, podeDesconto, adicionar, mudar, remover }: {
  achados: PdvProduto[]; busca: string; setBusca: (v: string) => void; buscaRef: React.RefObject<HTMLInputElement>;
  linhas: Linha[]; podeDesconto: boolean; adicionar: (p: PdvProduto) => void; mudar: Mudar; remover: (id: string) => void;
}) {
  const [marcado, setMarcado] = useState(-1);
  const [aberta, setAberta] = useState(false);
  const [focar, setFocar] = useState<string | null>(null);
  const tabela = useRef<HTMLTableElement>(null);
  const listaRef = useRef<HTMLUListElement>(null);
  const sugestoes = aberta ? achados.slice(0, 200) : [];
  // Sem texto, nada vem marcado: um Enter a mais não lança o primeiro produto.
  const atual = Math.min(busca.trim() ? Math.max(0, marcado) : marcado, sugestoes.length - 1);
  const marcar = (i: number) => {
    setMarcado(i);
    listaRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  };

  useEffect(() => {
    if (!focar) return;
    tabela.current?.querySelector<HTMLInputElement>(`[data-qtd="${CSS.escape(focar)}"]`)?.focus();
    setFocar(null);
  }, [focar]);

  function escolher(p: PdvProduto | undefined) {
    if (!p || p.preco <= 0) return;
    adicionar(p);
    setBusca(""); setMarcado(-1); setAberta(false); setFocar(p.id);
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <input
          id="busca" ref={buscaRef} type="search" autoComplete="off" value={busca} placeholder="Clique para ver os produtos ou digite para filtrar"
          role="combobox" aria-expanded={aberta} aria-controls="sugestoes" aria-activedescendant={aberta && atual >= 0 ? `sug-${atual}` : undefined}
          onClick={() => setAberta(true)} onBlur={() => setAberta(false)}
          onChange={(e) => { setBusca(e.target.value); setMarcado(-1); setAberta(true); listaRef.current?.scrollTo({ top: 0 }); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); if (!aberta) setAberta(true); else marcar(Math.min(atual + 1, sugestoes.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); marcar(Math.max(atual - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); escolher(sugestoes[atual]); }
            else if (e.key === "Escape") { setBusca(""); setAberta(false); }
          }}
          className={cn(CAMPO, "h-14 text-lg")}
        />
        {aberta && (
          <ul id="sugestoes" ref={listaRef} role="listbox" aria-label="Produtos" onMouseDown={(e) => e.preventDefault()}
            className="absolute inset-x-0 top-full z-10 mt-1 max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
            {sugestoes.map((p, i) => (
              <li key={p.id} id={`sug-${i}`} role="option" aria-selected={i === atual} aria-disabled={p.preco <= 0}
                onMouseEnter={() => setMarcado(i)} onMouseDown={(e) => { e.preventDefault(); escolher(p); }}
                className={cn("flex min-h-12 cursor-pointer flex-wrap items-center gap-x-4 px-3 py-2", i === atual && "bg-blue-100 dark:bg-blue-500/20", p.preco <= 0 && "cursor-not-allowed opacity-60")}>
                <span className="min-w-0 flex-1"><span className="font-semibold">{p.descricao}</span> <span className="text-sm text-muted-foreground">{p.codigo}</span></span>
                <Estoque p={p} className="text-sm" />
                <span className="w-24 text-right font-semibold tabular-nums">{p.preco > 0 ? formatBRL(p.preco) : "Sem preço"}</span>
              </li>
            ))}
            {achados.length > sugestoes.length && <li className="px-3 py-3 text-sm text-muted-foreground">Mostrando {sugestoes.length} de {achados.length}. Digite para achar os outros.</li>}
            {sugestoes.length === 0 && <li className="px-3 py-3 text-muted-foreground">Nenhum produto com esse nome.</li>}
          </ul>
        )}
      </div>

      <div className="relative overflow-x-auto rounded-xl border border-border bg-card">
        <table ref={tabela} className="w-full min-w-[860px] text-left">
          <thead>
            <tr className="border-b border-border bg-muted text-sm text-muted-foreground">
              <th scope="col" className="px-3 py-2.5 font-semibold">Produto</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Estoque</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Quantidade</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Saída</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Preço</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">Total</th>
              <th scope="col" className="w-24 px-1 py-2.5"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          {linhas.length === 0 && (
            <tbody><tr><td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">Busque um produto acima para começar o pedido.</td></tr></tbody>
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
                        <SelectMenu value={String(l.unidade)} title={`Unidade de ${p.descricao}`} triggerClassName="h-11 rounded-lg"
                          options={p.unidades.map((u, i) => ({ value: String(i), label: u.sigla }))} onChange={(v) => mudar(p.id, { unidade: Number(v) })} />
                      ) : <span className="text-sm text-muted-foreground">{p.unidades[0].sigla}</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <SelectMenu value={l.saida} triggerClassName="h-11 w-44 rounded-lg" title={`Saída de ${p.descricao}`}
                      options={SAIDAS} onChange={(v) => mudar(p.id, { saida: v as PdvSaida })} />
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
                  <tr><td colSpan={7} className="space-y-2 px-3 pb-3">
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

function EscolherCliente({ dados, aoCriar, valor, mudar }: { dados: PdvDados; aoCriar: (c: ClienteCriado) => Promise<void>; valor: string; mudar: (id: string) => void }) {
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
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold">Cliente</p>
        <p className="truncate text-lg">{atual?.nome ?? "Consumidor final"}</p>
        {aviso && <p role="status" className="text-sm text-muted-foreground">{aviso}</p>}
      </div>
      <button type="button" className={SECUNDARIO} onClick={() => setAberto(true)}>Trocar</button>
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
      {dados.podeCadastrar && <button type="button" className={cn(SECUNDARIO, "w-full")} onClick={() => setNovo(true)}>Cadastrar cliente novo</button>}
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

function Salvo({ pedido, naRede, nova }: { pedido: PdvPedidoLocal; /** os outros aparelhos da loja já veem */ naRede: boolean; nova: () => void }) {
  const enviado = pedido.situacao === "ENVIADO";
  const rec = pedido.envio.recebimento;
  const troco = rec ? trocoDe(rec, round2(pedido.total - pedido.envio.credito)) : 0;
  return (
    <Centro>
      <div className="w-full max-w-lg space-y-5 rounded-xl border border-border bg-card p-6 sm:p-8">
        <h2 className="text-2xl font-bold">{rec ? "Venda recebida" : enviado || naRede ? "Pedido enviado ao caixa" : "Pedido salvo neste aparelho"}</h2>
        {troco > 0 && <p className="flex items-center justify-between rounded-lg bg-green-100 px-4 py-3 text-lg font-semibold text-green-800 dark:bg-green-500/20 dark:text-green-200"><span>Troco</span><span className="text-3xl tabular-nums">{formatBRL(troco)}</span></p>}
        <dl className="flex flex-wrap justify-between gap-4 border-y border-border py-4">
          <div><dt className="text-sm text-muted-foreground">Pedido</dt><dd className="text-2xl font-bold">{pedido.envio.numero}</dd></div>
          {pedido.numeroErp && <div><dt className="text-sm text-muted-foreground">No ERP</dt><dd className="text-2xl font-bold">{pedido.numeroErp}</dd></div>}
          <div><dt className="text-sm text-muted-foreground">Total</dt><dd className="text-2xl font-bold tabular-nums">{formatBRL(pedido.total)}</dd></div>
        </dl>
        <p aria-live="polite" className="text-muted-foreground">
          {pedido.erro ?? pedido.conferir ?? (rec ? (enviado ? "Estoque e caixa já registrados no ERP." : "Salva neste aparelho. O estoque e o caixa são registrados no ERP quando a internet voltar.") : enviado ? "Já está na fila do caixa para receber o pagamento." : naRede ? "Já aparece nos caixas pela rede da loja. Vai para o ERP sozinho quando a internet voltar." : "Vai para o ERP sozinho quando a internet voltar. O comprovante sai com este número.")}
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

function Pedidos(p: { pedidos: PdvPedidoLocal[]; recebimentos: PdvRecebimentoLocal[]; clientesNovos: number; tentar: () => Promise<void>; excluir: (p: PdvPedidoLocal) => Promise<void> }) {
  const [daLoja, setDaLoja] = useState(false);
  return (
    <div className="flex-1">
      <div role="group" aria-label="Quais pedidos" className="flex flex-wrap gap-2 px-4 pt-4 sm:px-6 sm:pt-6">
        <button type="button" aria-pressed={!daLoja} onClick={() => setDaLoja(false)} className={cn(opcao(!daLoja), "px-4")}>Deste aparelho</button>
        <button type="button" aria-pressed={daLoja} onClick={() => setDaLoja(true)} className={cn(opcao(daLoja), "px-4")}>Da loja no dia</button>
      </div>
      {daLoja ? <PedidosDoDia noPrograma /> : <PedidosDoAparelho {...p} />}
    </div>
  );
}

function PedidosDoAparelho({ pedidos, recebimentos, clientesNovos, tentar, excluir }: {
  pedidos: PdvPedidoLocal[]; recebimentos: PdvRecebimentoLocal[]; clientesNovos: number; tentar: () => Promise<void>; excluir: (p: PdvPedidoLocal) => Promise<void>;
}) {
  const [indo, setIndo] = useState(false);
  const faltam = recebimentos.filter((r) => r.situacao !== "ENVIADO").length;
  const pendentes = pedidos.filter((p) => p.situacao !== "ENVIADO").length + faltam + clientesNovos;
  const recebidoHoje = resumoDoDia(pedidos, diaSP(new Date()), (iso) => diaSP(new Date(iso)), recebimentos);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">{pendentes === 0 ? "Tudo enviado" : pendentes === 1 ? "1 para enviar" : `${pendentes} para enviar`}</h2>
          <p className="text-muted-foreground">{pendentes === 0 ? "Pedidos dos últimos 7 dias neste aparelho." : `${clientesNovos > 0 ? `${clientesNovos === 1 ? "Inclui 1 cliente novo" : `Inclui ${clientesNovos} clientes novos`}. ` : ""}Não limpe os dados do navegador antes do envio.`}</p>
        </div>
        <div className="flex gap-3">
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
      {recebimentos.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-semibold">Pagamentos de pedidos da fila</h3>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {recebimentos.map((r) => (
              <li key={r.pedidoId} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4">
                <span className="font-bold">{r.pedido.numero}</span><span className="text-sm text-muted-foreground">{hora(r.recebimento.recebidoEm)}</span>
                <span className="min-w-0 flex-1 truncate">{r.pedido.clienteNome}</span><span className="font-bold tabular-nums">{formatBRL(r.pedido.total)}</span>
                <span className={cn("rounded-md px-2.5 py-1 text-sm font-semibold", r.conferir ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : r.situacao === "ENVIADO" ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" : "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100")}>{r.conferir ? "Conferir" : r.situacao === "ENVIADO" ? "Enviado" : "Para enviar"}</span>
                <button type="button" className={SECUNDARIO} onClick={() => imprimir(r.print)}>Imprimir</button>
                {(r.conferir || r.erro) && <p className="w-full text-sm text-muted-foreground">{r.conferir ?? r.erro}</p>}
              </li>
            ))}
          </ul>
        </section>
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
    </div>
  );
}
