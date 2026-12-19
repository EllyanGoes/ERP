"use client";

// Programa do PDV: o módulo inteiro num app que abre sem internet. Vender e
// receber gravam no aparelho e o envio corre por trás: nunca esperam a rede. As
// outras telas são as mesmas do ERP, lendo do aparelho quando não há conexão.
import EscClose from "@/components/shared/EscClose";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import { CONSUMIDOR_FINAL_ID } from "@/lib/consumidor-final";
import { buildPedidoEscPos, enviarPedidoWhatsApp, printPedidoA4, printPedidoTermicaDialog, type PedidoPrintData } from "@/lib/print-pedido";
import { enviarPedidoWhatsAppPDF, pdfParaExtensao } from "@/lib/pdf-pedido";
import WhatsAppIcone, { BOTAO_WHATSAPP } from "@/components/shared/WhatsAppIcone";
import { printEscPosUSB } from "@/lib/webusb-print";
import { calcularLinha, descontarItem, descontoMaximo, diaSP, foraDoLimite, FORMA_CREDITO, ratearDesconto, round2, totalDasLinhas } from "@/lib/pdv/calculo";
import {
  atualizarPedido, CaixaFechadoError, ehClienteNovo, excluirPedido, gravarDados, gravarHistorico, lerDados, lerHistorico, limparEnviados,
  listarClientesNovos, listarPedidos, listarRecebimentos, listarTurnos, proximoNumero, salvarVenda,
  listarOrcamentos, salvarOrcamento as salvarOrcamentoLocal, mudarOrcamento, excluirOrcamento,
} from "@/lib/pdv/banco";
import { chamar, enviarPendentes } from "@/lib/pdv/envio";
import { sincronizarOrcamentos } from "@/lib/pdv/orcamentos";
import { ligarLeituraLocal } from "@/lib/pdv/leitura";
import { comSaidas, responderLocal } from "@/lib/pdv/local";
import { compartilhar, ligarRede, redeAgora, useRede, type SituacaoRede } from "@/lib/pdv/rede";
import { ehDinheiro, resumoDoDia, trocoDe } from "@/lib/pdv/recebimento";
import { entradasDaVenda } from "@/lib/pdv/turno";
import { vale } from "@/lib/pdv/vale";
import { temChave } from "@/lib/nav-menu";
import { SessionContext, type SessionUser } from "@/lib/session-context";
import type { DocumentoFiscal, PdvClienteNovo, PdvDados, PdvEndereco, PdvHistorico, PdvOrcamentoLocal, PdvPedidoErp, PdvPedidoLocal, PdvTipoFrete, PdvProduto, PdvRecebimento, PdvRecebimentoLocal, PdvSaida } from "@/lib/pdv/tipos";
import { DOCUMENTO_PADRAO, avisoDocumento, emiteNoFiscal, linkEmitirNota, opcoesDocumento } from "@/lib/pdv/documento";
import SelectMenu from "@/components/shared/SelectMenu";
import { documentoValido, soDigitos } from "@/lib/cpf-cnpj";
import { aplicarCep, useCepAuto } from "@/lib/cep";
import { BOTAO, CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";
import { usePersistedState } from "@/lib/use-persisted-state";
import Receber from "./Receber";
import NovoCliente, { type ClienteCriado } from "./NovoCliente";
import Popup from "./Popup";
import { motivoTabela, tabelaAutomatica } from "@/lib/pdv/tabela-auto";
import DetalhePedidoErp, { alterarPedidoErp, Bolinha, EVENTO_ALTERAR, EVENTO_MUDOU, LegendaStatus } from "./DetalhePedidoErp";
import { SO_EM_ABERTO, type StatusPdv } from "@/lib/pdv/status";
import { ConsultaProduto, DevolucaoDoCliente, ResumoCliente } from "./Consultas";
import Atalhos from "./Atalhos";
import ColumnResizer from "@/components/shared/ColumnResizer";
import { useTurno } from "./CaixaDoTurno";
import { abrirTurno } from "@/lib/pdv/banco";
import EsteAparelho, { useInstalar } from "./EsteAparelho";
import FilaDoCaixa from "./FilaDoCaixa";
import PedidosDoDia from "./telas/PedidosDoDia";
import Expedicao from "./telas/Expedicao";
import Clientes from "./telas/Clientes";
import EstoqueTela from "./telas/Estoque";
import Fiscal from "./telas/Fiscal";
import TabelaPrecos from "./telas/TabelaPrecos";
import { FileText, MessageCircle, Monitor, MoreHorizontal, PackageSearch, Pencil, Plus, Receipt, Search, Settings, Tag, Trash2, Truck, Users, X, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type Rede = "verificando" | "conectado" | "offline" | "login";
type Linha = {
  /** Identifica a linha: o mesmo produto pode estar em duas (ex.: leva agora + entrega). */
  k: string;
  produto: PdvProduto; qtd: string; unidade: number;
  /** Desconto só neste produto. O campo fica escondido até abrir no "⋯". */
  desc?: string; descPct?: boolean;
  /** Desconto em R$ POR UNIDADE (linha de inclusão): vale qtd × valor. */
  descPorUn?: boolean;
  /** Preço digitado ACIMA da tabela, por unidade base. Abaixo da tabela é desconto. */
  preco?: number;
  /** Como o item sai: leva na hora, retira no depósito ou entrega. */
  saida: PdvSaida;
  /** Observação só deste item (sai na impressão e no pedido do ERP). */
  obs?: string;
};
/**
 * Venda aberta por PDV › WhatsApp › "Fazer pedido no Balcão" (/balcao?wa=<conversa>)
 * ou pela extensão do WhatsApp Web (conversaId vazio: só nome e telefone).
 */
type PedidoWa = { conversaId: string; nome: string | null; telefone: string; clienteId: string | null };

// "venda" é a lista de pedidos; "novo" é a inclusão (a tela do pedido).
type Nome = "whatsapp" | "venda" | "novo" | "expedicao" | "caixa" | "fiscal" | "estoque" | "precos" | "clientes" | "aparelho";
type Tela = { t: Nome } | { t: "salvo"; pedido: PdvPedidoLocal };
const MENU: { t: Nome; rotulo: string; icone: LucideIcon; tecla?: string; permissoes?: string[] }[] = [
  { t: "whatsapp", rotulo: "WhatsApp", icone: MessageCircle, permissoes: ["pdv.whatsapp.ver"] },
  { t: "venda", rotulo: "Pedido de venda", icone: Monitor, tecla: "F2", permissoes: ["pdv.vendas.inserir"] },
  { t: "expedicao", rotulo: "Expedição", icone: Truck, permissoes: ["pdv.expedicao.ver"] },
  { t: "caixa", rotulo: "Caixa", icone: Receipt, tecla: "F3", permissoes: ["pdv.caixa.inserir"] },
  { t: "fiscal", rotulo: "Fiscal", icone: FileText, permissoes: ["fiscal"] },
  { t: "estoque", rotulo: "Estoque", icone: PackageSearch, permissoes: ["pdv.estoque.ver"] },
  { t: "precos", rotulo: "Tabela de preços", icone: Tag, permissoes: ["pdv.vendas.inserir", "comercial"] },
  { t: "clientes", rotulo: "Clientes", icone: Users, permissoes: ["pdv.clientes.ver"] },
];

const SAIDAS: { value: PdvSaida; label: string }[] = [
  { value: "AGORA", label: "Leva agora" },
  { value: "DEPOSITO", label: "Retira no depósito" },
  { value: "ENTREGA", label: "Entrega" },
];
/** Operação do pedido: Venda balcão retira no depósito (padrão); Venda a entregar manda tudo para entrega. */
type Operacao = "BALCAO" | "ENTREGA" | "DEVOLUCAO";
const OPERACOES: { value: Operacao; label: string }[] = [
  { value: "BALCAO", label: "Venda balcão" }, { value: "ENTREGA", label: "Venda a entregar" }, { value: "DEVOLUCAO", label: "Devolução de cliente" },
];
const TIPOS_FRETE: { value: PdvTipoFrete; label: string; dica: string }[] = [
  { value: "SEM", label: "Sem frete", dica: "Sem frete." },
  { value: "CIF", label: "CIF · entrega", dica: "Nós entregamos: os itens vão para Entrega, endereço obrigatório e frete cobrado no pedido." },
  { value: "FOB", label: "FOB · retirada", dica: "O cliente retira: os itens vão para Retira no depósito (Leva agora continua), sem endereço nem frete." },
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
    const wa = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("wa");
    return { t: wa ? "novo" : pedida === "aparelho" ? "aparelho" : MENU.find((m) => m.t === pedida)?.t ?? "venda" };
  });
  const [recebimentos, setRecebimentos] = useState<PdvRecebimentoLocal[]>([]);
  const [clientesNovos, setClientesNovos] = useState<PdvClienteNovo[]>([]);
  const [historico, setHistorico] = useState<PdvHistorico | null>(null);
  const instalacao = useInstalar();
  const redeLoja = useRede();
  const [wa, setWa] = useState<PedidoWa | null>(null);
  const [waId, setWaId] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("wa") ?? ""));

  const cx = dados?.caixa ?? null;
  const { turno, pronto: turnoPronto, recarregar: recarregarTurno } = useTurno(cx?.empresaId);
  // Início simples: sem abrir caixa, sangria ou fechamento na tela. O turno abre
  // sozinho (troco 0, na conta Caixa da empresa) só para registrar os recebimentos.
  const abrindoTurno = useRef(false);
  const gaveta = cx?.contas.find((c) => c.tipo === "CAIXA") ?? null;
  useEffect(() => {
    if (!cx || !dados || !turnoPronto || turno || !gaveta || abrindoTurno.current) return;
    abrindoTurno.current = true;
    void abrirTurno({
      chave: crypto.randomUUID(), empresaId: cx.empresaId, aparelho: dados.terminal.nome.slice(0, 60), contaId: gaveta.id, operador: cx.operador,
      abertoEm: new Date().toISOString(), inicial: 0, entradas: [], movimentos: [], fechamento: null, rev: 1, revEnviada: 0,
    }).then(recarregarTurno).catch(() => {}).finally(() => { abrindoTurno.current = false; });
  }, [cx, dados, turnoPronto, turno, gaveta, recarregarTurno]);

  const dadosRef = useRef<PdvDados | null>(null);
  dadosRef.current = dados;
  const ultimaCarga = useRef(0);

  const redeRef = useRef(rede);
  redeRef.current = rede;
  const pendentesRef = useRef(0);

  const [orcamentos, setOrcamentos] = useState<PdvOrcamentoLocal[]>([]);
  const [orcAberto, setOrcAberto] = useState<PdvOrcamentoLocal | null>(null);
  /** Orçamento acabou de ser salvo: pergunta se imprime ou manda pelo WhatsApp (não imprime sozinho). */
  const [orcSalvo, setOrcSalvo] = useState<PdvOrcamentoLocal | null>(null);
  // Pedido do ERP em aberto, reaberto para alterar; e o que abrir no detalhe depois de salvar.
  const [alterando, setAlterando] = useState<PdvPedidoErp | null>(null);
  const [verErp, setVerErp] = useState<string | null>(null);
  useEffect(() => {
    const abrir = (e: Event) => {
      const p = (e as CustomEvent<PdvPedidoErp>).detail;
      if (!p) return;
      setOrcAberto(null); setAlterando(p); setTela({ t: "novo" });
    };
    window.addEventListener(EVENTO_ALTERAR, abrir);
    return () => window.removeEventListener(EVENTO_ALTERAR, abrir);
  }, []);
  const recarregarPedidos = useCallback(async () => {
    const [p, r, c, o] = await Promise.all([listarPedidos(), listarRecebimentos(), listarClientesNovos(), listarOrcamentos().catch(() => [])]);
    setPedidos(p); setRecebimentos(r); setClientesNovos(c); setOrcamentos(o);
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
    // Orçamentos da loja: os daqui vão ao ERP e os dos outros aparelhos chegam.
    if (envio === "ok") await sincronizarOrcamentos(terminal).catch(() => false);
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

  // Versão nova do programa: o service worker avisa quando terminou de baixar.
  // A tela não recarrega sozinha (perderia um pedido em digitação): oferece o botão.
  const [versaoNova, setVersaoNova] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const aviso = (e: MessageEvent) => { if (e.data?.tipo === "pdv-nova-versao") setVersaoNova(true); };
    const conferir = () => { if (document.visibilityState === "visible" && navigator.onLine) navigator.serviceWorker.controller?.postMessage({ tipo: "verificar" }); };
    navigator.serviceWorker.addEventListener("message", aviso);
    document.addEventListener("visibilitychange", conferir);
    const t = setInterval(conferir, 5 * 60_000);
    return () => { navigator.serviceWorker.removeEventListener("message", aviso); document.removeEventListener("visibilitychange", conferir); clearInterval(t); };
  }, []);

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
  // "Fazer pedido" na aba WhatsApp (tela do ERP aqui dentro): abre o pedido já com a conversa.
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.tipo !== "pdv-wa-pedido" || typeof e.data.conversaId !== "string") return;
      setWaId(e.data.conversaId); setTela({ t: "novo" });
    };
    // Extensão do Chrome no WhatsApp Web (extensao-whatsapp/ponte.js repassa aqui).
    // O cliente só vale se estiver na lista do aparelho (conferido na Venda).
    const daExtensao = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || e.origin !== window.location.origin || d?.tipo !== "pdv-ext-pedido") return;
      const telefone = String(d.telefone ?? "").replace(/\D/g, "").slice(0, 20);
      const nome = typeof d.nome === "string" ? d.nome.trim().slice(0, 80) || null : null;
      const clienteId = typeof d.clienteId === "string" && d.clienteId.length <= 64 ? d.clienteId : null;
      if (!telefone && !nome && !clienteId) return;
      setWaId(""); setWa({ conversaId: "", nome, telefone, clienteId }); setTela({ t: "novo" });
      window.postMessage({ tipo: "pdv-ext-ok" }, window.location.origin);
    };
    // Painel da extensão pede o PDF de um pedido (para anexar na conversa aberta).
    const pdfDaExtensao = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || e.origin !== window.location.origin || d?.tipo !== "pdv-ext-gerar-pdf" || typeof d.pedidoId !== "string") return;
      const pedido = String(d.pedidoId).slice(0, 64), pedidoChave = String(d.chave ?? "");
      void pdfParaExtensao(pedido).then(
        (r) => window.postMessage({ tipo: "pdv-ext-pdf-gerado", chave: pedidoChave, ok: true, ...r }, window.location.origin),
        (err) => window.postMessage({ tipo: "pdv-ext-pdf-gerado", chave: pedidoChave, ok: false, erro: err instanceof Error ? err.message : "erro" }, window.location.origin),
      );
    };
    window.addEventListener("message", daExtensao);
    window.addEventListener("message", pdfDaExtensao);
    window.addEventListener("message", ouvir);
    return () => { window.removeEventListener("message", ouvir); window.removeEventListener("message", daExtensao); window.removeEventListener("message", pdfDaExtensao); };
  }, []);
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
    const novo = { ...d, clientes: [...d.clientes, { id: c.id, nome: c.nome, doc: c.doc, credito: 0, tipo: c.tipo ?? null }] };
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
    return clientesNovos.length === 0 ? d : { ...d, clientes: [...d.clientes, ...clientesNovos.map((c) => ({ id: c.id, tipo: c.dados.tipoCliente === "REVENDEDOR" ? "REVENDEDOR" as const : null, nome: c.dados.nome, doc: c.dados.cpfCnpj.replace(/\D/g, "").slice(-4), credito: 0 }))] };
  }, [dados, pedidos, recebimentos, clientesNovos, redeLoja]);

  const usuario = useMemo<SessionUser | null>(() => (dados?.usuario ? { ...dados.usuario, email: "", activeEmpresaId: dados.empresaId } : null), [dados?.usuario, dados?.empresaId]);
  const sessao = useMemo(() => ({
    user: usuario, loading: false, refresh: () => {},
    canAccess: (m: string) => !!usuario && (usuario.perfil === "ADMIN" || usuario.modulos.some((x) => x === "*" || x === m || x.startsWith(m + "."))),
  }), [usuario]);
  // Aparelho que ainda não atualizou não sabe quem é o usuário: só vende, como antes.
  const menu = useMemo(() => MENU.filter((m) => !m.permissoes || (usuario ? m.permissoes.some((p) => temChave(usuario, p)) : m.t === "venda" || (m.t === "caixa" && !!cx))), [usuario, cx]);
  // Quem não vende começa no caixa; quem perdeu uma permissão sai da tela dela.
  const vende = menu.some((m) => m.t === "venda");
  const atual: Tela = tela.t === "salvo" || tela.t === "aparelho" || (tela.t === "novo" && vende) || menu.some((m) => m.t === tela.t) ? tela : { t: (menu.find((m) => m.t !== "whatsapp") ?? menu[0]).t };
  // Fechou a tela do pedido com um orçamento aberto: ele continua salvo na aba
  // Orçamentos, e "Incluir pedido" volta a abrir um pedido em branco.
  useEffect(() => { if (atual.t !== "novo") setOrcAberto(null); }, [atual.t]);
  // Abriu a tela do pedido por qualquer caminho (botão, "Novo pedido", orçamento):
  // o cursor vai para a busca de produto, para digitar direto.
  useEffect(() => { if (atual.t === "novo") document.getElementById("busca")?.focus(); }, [atual.t]);
  const [abertas, setAbertas] = useState<Set<string>>(() => new Set());
  useEffect(() => { setAbertas((x) => (x.has(atual.t) ? x : new Set(x).add(atual.t))); }, [atual.t]);
  // Pouco depois de abrir, já carrega as outras telas do menu por trás (prontas no 1º clique).
  const conectadoAgora = rede === "conectado";
  useEffect(() => {
    if (!pronto || !conectadoAgora) return;
    const t = setTimeout(() => setAbertas((x) => new Set([...Array.from(x), ...menu.map((m) => m.t).filter((t) => t !== "venda" && t !== "caixa")])), 2000);
    return () => clearTimeout(t);
  }, [pronto, conectadoAgora, menu]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const item = menu.find((m) => m.tecla === e.key);
      if (item && dadosRef.current) {
        e.preventDefault();
        flushSync(() => setTela({ t: item.t === "venda" ? "novo" : item.t })); // F2 já inclui; focar já: quem digita rápido não perde tecla
        document.getElementById(item.t === "venda" ? "busca" : "pedido")?.focus();
      } else if (e.key === "F7" && dadosRef.current && !document.querySelector("[data-popup]")) {
        // Buscar pedido (como o F7 do Horus): vai à lista deste aparelho com a busca em foco.
        e.preventDefault();
        flushSync(() => setTela({ t: "venda" }));
        window.dispatchEvent(new Event("pdv-buscar-pedido"));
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
  // Sessão encerrada (saiu do ERP ou venceu): a tela trava até entrar de novo.
  // O que já foi vendido continua guardado e é enviado depois do login.
  else if (rede === "login" && dados) corpo = (
    <Centro>
      <div className="max-w-md space-y-4 text-center">
        <p className="text-lg font-semibold">Sua sessão terminou</p>
        <p className="text-muted-foreground">Entre de novo para continuar vendendo. {pendentes > 0 ? "Os pedidos que faltam enviar estão guardados neste aparelho." : "Nada se perdeu."}</p>
        <a href="/login?next=/balcao" className={cn(PRIMARIO, "inline-flex min-h-12 px-6")}>Entrar de novo</a>
      </div>
    </Centro>
  );
  else if (!dados || !dadosTela) corpo = <Registrar aoRegistrar={async (id) => { const r = await buscarDados(id); setRede(r); if (r === "conectado") void buscarHistorico(id); return r; }} />;
  else {
    corpo = (
      <>
        {/* A venda em andamento fica montada ao olhar os pedidos: nada se perde. */}
        {(atual.t === "venda" || atual.t === "novo" || atual.t === "salvo") && (
          <ListaDePedidos incluir={() => setTela({ t: "novo" })}
            pedidos={pedidos} recebimentos={recebimentos} clientesNovos={clientesNovos.length}
            tentar={async () => { for (const p of pedidos) if (p.situacao === "ERRO") await atualizarPedido(p.chave, { situacao: "PENDENTE", erro: undefined }); await sincronizar(); }}
            excluir={async (p) => { await excluirPedido(p.chave); await recarregarPedidos(); }}
            orcamentos={orcamentos}
            abrirOrcamento={(o) => { setAlterando(null); setOrcAberto(o); setTela({ t: "novo" }); }}
            statusErp={Object.fromEntries((historico?.pedidos ?? []).flatMap((h) => {
              // Histórico guardado antes do status existir: deduz pela situação.
              const st = h.status ?? (h.situacao === "CANCELADO" ? "CANCELADO" : h.situacao === "RECEBIDO" || h.situacao === "CONFERIR" ? "FATURADO" : null);
              return st ? [[h.id, st]] : [];
            }))}
            excluirOrcamento={async (o) => { await excluirOrcamento(o.chave); await recarregarPedidos(); void sincronizar(); }}
          />
        )}
        {/* Inclusão em popup sobre a lista. Fica montada ao fechar: o que foi lançado não se perde. */}
        <div role="dialog" aria-modal="true" aria-label="Novo pedido de venda" className={atual.t === "novo" ? "fixed inset-0 z-40 flex bg-black/40 p-2 sm:p-4" : "hidden"}>
          {atual.t === "novo" && <EscClose onClose={() => { setAlterando(null); setTela({ t: "venda" }); }} />}
          <div className="mx-auto flex w-full max-w-[1500px] flex-col overflow-hidden rounded-xl bg-slate-100 shadow-2xl dark:bg-background">
            <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-2.5 sm:px-6">
              <h2 className="text-lg font-bold">{alterando ? `Alterar pedido ${alterando.numero}` : "Novo pedido de venda"}</h2>
              <span className="hidden text-sm text-muted-foreground sm:inline">{alterando ? "Fechar sem salvar não muda o pedido." : orcAberto ? "Orçamento aberto: fechar não muda o que está salvo." : "Fechar guarda o que já foi lançado."}</span>
              <div className="flex-1" />
              <button type="button" aria-label="Fechar" className={cn(SECUNDARIO, "min-h-9 px-3")} onClick={() => { setAlterando(null); setTela({ t: "venda" }); }}><X aria-hidden className="h-4 w-4" /></button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]">
          <Venda
            dados={dadosTela}
            historico={historico}
            aviso={avisoDados}
            conectado={rede === "conectado"}
            aoCriarCliente={clienteCriado}
            turnoId={turno?.chave ?? null}
            wa={wa}
            largarWa={largarWa}
            aoSalvar={(p) => { largarWa(); setOrcAberto(null); setTela({ t: "salvo", pedido: p }); void recarregarPedidos(); void recarregarTurno(); void sincronizar(); }}
            orcamento={orcAberto}
            aoSalvarOrcamento={(o) => { setOrcAberto(null); setOrcSalvo(o); setTela({ t: "venda" }); void recarregarPedidos(); void sincronizar(); }}
            alterando={alterando}
            aoAlterar={async (r) => {
              setAlterando(null); setTela({ t: "venda" });
              // O pedido deste aparelho passa a imprimir como ficou.
              const local = pedidos.find((x) => x.idErp === r.id);
              if (local && r.print) await atualizarPedido(local.chave, { print: { ...r.print, numero: local.envio.numero }, total: r.print.valorTotal, aviso: r.aviso ?? undefined });
              void recarregarPedidos();
              if (dados) void buscarHistorico(dados.terminal.id);
              window.dispatchEvent(new Event(EVENTO_MUDOU));
              setVerErp(r.id);
            }}
          />
            </div>
          </div>
        </div>
        {atual.t === "caixa" && cx && (
          <div className="flex-1 p-4 sm:p-6">
            {!gaveta && <p role="alert" className="mb-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">Esta empresa não tem conta do tipo Caixa. O gerente cadastra em Financeiro, Contas.</p>}
            <FilaDoCaixa dados={dados} conectado={rede === "conectado" && dados.empresaAtiva !== false} turnoId={turno?.chave ?? null} pedidos={pedidos} clientesNovos={clientesNovos} recebimentos={recebimentos}
              aoReceber={() => { void recarregarPedidos(); void recarregarTurno(); void sincronizar(); }} />
          </div>
        )}
        {/* Telas já abertas ficam montadas (só escondidas): voltar a elas não recarrega. */}
        {abertas.has("whatsapp") && (
          <div className={atual.t === "whatsapp" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            {rede === "conectado"
              ? <iframe title="WhatsApp" src="/pdv/whatsapp?popup=1" className="min-h-[70vh] w-full flex-1 border-0 bg-background" />
              : <p className="p-6 text-muted-foreground">O WhatsApp precisa de internet. Os pedidos continuam funcionando sem ela.</p>}
          </div>
        )}
        {abertas.has("expedicao") && <div className={atual.t === "expedicao" ? "contents" : "hidden"}><Expedicao noPrograma /></div>}
        {abertas.has("clientes") && <div className={atual.t === "clientes" ? "contents" : "hidden"}><Clientes /></div>}
        {abertas.has("estoque") && <div className={atual.t === "estoque" ? "contents" : "hidden"}><EstoqueTela /></div>}
        {abertas.has("fiscal") && <div className={atual.t === "fiscal" ? "contents" : "hidden"}><Fiscal admin={usuario?.perfil === "ADMIN"} /></div>}
        {abertas.has("precos") && <div className={atual.t === "precos" ? "contents" : "hidden"}><TabelaPrecos dados={dados} /></div>}
        {verErp && <DetalhePedidoErp id={verErp} fechar={() => setVerErp(null)} />}
        {atual.t === "aparelho" && <EsteAparelho dados={dados} historico={historico} pendentes={pendentes + caixaPendente} conectado={rede === "conectado"} instalacao={instalacao} atualizar={atualizarTudo} />}
        {atual.t === "salvo" && (
          <div role="dialog" aria-modal="true" aria-label="Pedido salvo" className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
            <EscClose onClose={() => setTela({ t: "venda" })} />
            <Salvo naRede={redeLoja.pedidos.some((p) => p.envio.numero === atual.pedido.envio.numero)} pedido={pedidos.find((p) => p.chave === atual.pedido.chave) ?? atual.pedido} nova={() => setTela({ t: "novo" })} />
          </div>
        )}
      </>
    );
  }

  return (
    <SessionContext.Provider value={sessao}>
      <div id="pdv-main" data-balcao className="flex min-h-screen flex-col bg-slate-100 text-foreground dark:bg-background">
        <ColumnResizer raiz="pdv-main" />
        {orcSalvo && <OrcamentoSalvo orc={orcSalvo} fechar={() => setOrcSalvo(null)} />}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-1.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <p className="text-lg font-bold">{dados ? dados.terminal.nome : "PDV"}</p>
            <SeloRede rede={rede} loja={redeLoja.situacao} />
          </div>
          {/* Barra de ícones (como nos ERPs de balcão): um botão por processo. */}
          {dados && pronto && (
            <nav aria-label="PDV" className="flex gap-1 overflow-x-auto border-l border-border pl-3">
              {menu.map((m) => {
                const on = atual.t === m.t || ((atual.t === "salvo" || atual.t === "novo") && m.t === "venda");
                return (
                  <button key={m.t} type="button" aria-current={on ? "page" : undefined} title={m.tecla ? `${m.rotulo} (${m.tecla})` : m.rotulo}
                    onClick={() => setTela({ t: m.t })}
                    className={cn("flex w-24 shrink-0 flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "text-foreground hover:bg-muted")}>
                    <m.icone aria-hidden className="h-6 w-6" />
                    <span className="whitespace-nowrap">{m.rotulo}</span>
                    <span className="h-3 text-[10px] font-normal leading-3 text-muted-foreground">{m.tecla ?? ""}</span>
                  </button>
                );
              })}
            </nav>
          )}
          {redeLoja.situacao === "permissao" && <button type="button" className={SECUNDARIO} onClick={() => void ligarRede(dados, true)}>Ligar à rede da loja</button>}
          <div className="flex-1" />
          {versaoNova && (
            <button type="button" className={cn(PRIMARIO, "min-h-10 px-4 text-sm")} onClick={() => location.reload()}>
              Versão nova do PDV: atualizar
            </button>
          )}
          {dados && pendentes > 0 && <button type="button" className={SECUNDARIO} onClick={() => setTela({ t: "venda" })}>{pendentes === 1 ? "1 para enviar" : `${pendentes} para enviar`}</button>}
          {dados && instalacao.pode && <button type="button" className={SECUNDARIO} onClick={() => void instalacao.instalar()}>Baixar neste aparelho</button>}
          {dados && (
            <button type="button" aria-pressed={atual.t === "aparelho"} className={cn(SECUNDARIO, "gap-2")} onClick={() => setTela({ t: "aparelho" })}>
              <Settings aria-hidden className="h-4 w-4" />Este aparelho
            </button>
          )}
        </header>
        {dados?.empresaAtiva === false && rede === "conectado" && <OutraEmpresa dados={dados} trocou={atualizarTudo} />}
        <main className="flex min-w-0 flex-1 flex-col">{corpo}</main>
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

// Última tabela usada por cliente NESTE aparelho (o ERP só sabe quando o pedido chega).
const CHAVE_TABELAS = "pdv.tabelaPorCliente";
function ultimaTabelaLocal(): Record<string, { tabela: string; em: string }> {
  try { return JSON.parse(localStorage.getItem(CHAVE_TABELAS) || "{}"); } catch { return {}; }
}
function lembrarTabela(clienteId: string, tabela: string) {
  if (clienteId === CONSUMIDOR_FINAL_ID) return;
  try { localStorage.setItem(CHAVE_TABELAS, JSON.stringify({ ...ultimaTabelaLocal(), [clienteId]: { tabela, em: new Date().toISOString() } })); } catch { /* sem espaço: o ERP lembra */ }
}

const fatorDe = (l: Linha) => l.produto.unidades[l.unidade]?.fator ?? 1;
const qtdBase = (l: Linha) => Math.round((parseDecimal(l.qtd) || 0) * fatorDe(l) * 1000) / 1000;
const calculo = (l: Linha) => l.preco != null && l.preco > 0
  ? { quantidade: qtdBase(l), precoUnitario: l.preco, descontoPct: 0 }
  : { quantidade: qtdBase(l), precoUnitario: l.produto.preco, descontoPct: l.produto.descontoPct };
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

function Venda({ dados, historico, aviso, conectado, aoCriarCliente, wa, largarWa, turnoId, aoSalvar, orcamento, aoSalvarOrcamento, alterando, aoAlterar }: {
  dados: PdvDados; historico: PdvHistorico | null; aviso: string; conectado: boolean; aoCriarCliente: (c: ClienteCriado) => Promise<void>; wa: PedidoWa | null; largarWa: () => void;
  turnoId: string | null; aoSalvar: (p: PdvPedidoLocal) => void;
  /** Orçamento para reabrir na tela (vira pedido ao finalizar). */
  orcamento: PdvOrcamentoLocal | null; aoSalvarOrcamento: (o: PdvOrcamentoLocal) => void;
  /** Pedido do ERP em aberto, para alterar (salvar grava no próprio pedido). */
  alterando: PdvPedidoErp | null; aoAlterar: (r: { id: string; numero: string; aviso: string | null; print: PedidoPrintData | null }) => void;
}) {
  const [busca, setBusca] = useState("");
  const buscaRef = useRef<HTMLInputElement>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [clienteId, setClienteId] = useState(CONSUMIDOR_FINAL_ID);
  const [novoWa, setNovoWa] = useState(false);
  const [consultando, setConsultando] = useState<PdvProduto | null>(null);
  const condicoes = condicoesDe(dados);
  // Abre na condição à vista; a condição é escolhida na finalização.
  const idxInicial = Math.max(0, condicoes.findIndex((c) => !c.prazo));
  const [condicaoIdx, setCondicaoIdx] = useState(idxInicial);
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
  const [abaPedido, setAbaPedido] = useState<"itens" | "endereco" | "obs">("itens");
  const [endereco, setEndereco] = useState<PdvEndereco>({});
  const [operacao, setOperacao] = useState<Operacao>("BALCAO");
  // Aba Transporte: "" = automático (CIF se algum item vai para entrega, senão sem frete).
  const [tipoFreteEsc, setTipoFreteEsc] = useState<PdvTipoFrete | "">("");
  const [transportadora, setTransportadora] = useState("");
  const vendedores = dados.vendedores ?? [];
  // Vendedor do pedido: o do usuário logado (Vendedor ligado ao usuário), trocável.
  const vendedorPadrao = dados.vendedorId && vendedores.some((v) => v.id === dados.vendedorId) ? dados.vendedorId : "";
  const [vendedorId, setVendedorId] = useState(vendedorPadrao);
  useEffect(() => { if (vendedorPadrao) setVendedorId((v) => v || vendedorPadrao); }, [vendedorPadrao]);
  // Tabela de preço do pedido: começa na do balcão; "" = preço do cadastro.
  const tabelas = useMemo(() => dados.tabelas ?? [], [dados.tabelas]);
  const [tabelaId, setTabelaId] = useState(dados.tabelaPrecoId ?? "");
  // Escolhida à mão neste pedido: a automática (frete × tipo do cliente) não troca mais.
  const [tabelaManual, setTabelaManual] = useState(false);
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
  /** Tabela padrão do cliente: a do último pedido dele (no ERP ou neste aparelho). */
  function tabelaDoCliente(id: string): string {
    const padrao = dados.tabelaPrecoId ?? "";
    if (id === CONSUMIDOR_FINAL_ID) return padrao;
    const c = dados.clientes.find((x) => x.id === id);
    const local = ultimaTabelaLocal()[id];
    const servidor = c && c.tabelaEm ? { tabela: c.tabelaPrecoId ?? "", em: c.tabelaEm } : null;
    const ultima = local && (!servidor || local.em > servidor.em) ? local.tabela : servidor?.tabela;
    if (ultima === undefined) return padrao;
    return ultima === "" || ultima === padrao || tabelas.some((t) => t.id === ultima) ? ultima : padrao;
  }
  function escolherCliente(id: string) {
    setClienteId(id); setUsaCredito(false); setCreditoTxt(""); setTabelaManual(false);
    // Tabela: a automática (entrega/retirada × consumidor/revendedor); sem ela, a última usada para o cliente.
    const c = dados.clientes.find((x) => x.id === id);
    const auto = tabelaAutomatica(tabelas, (tipoFreteEsc || (linhas.some((l) => l.saida === "ENTREGA") ? "CIF" : "SEM")) === "CIF", c?.tipo === "REVENDEDOR");
    const t = auto?.id ?? tabelaDoCliente(id);
    if (t !== tabelaId) trocarTabela(t);
  }
  const [numeroPrevisto, setNumeroPrevisto] = useState("");
  useEffect(() => { void proximoNumero(dados.terminal.numero).then(setNumeroPrevisto).catch(() => {}); }, [dados.terminal.numero]);
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30_000); return () => clearInterval(t); }, []);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [recebendo, setRecebendo] = useState(false);
  // Orçamento aberto nesta tela (ao finalizar, fica marcado como convertido).
  const [orcChave, setOrcChave] = useState<string | null>(null);
  const [avisoOrc, setAvisoOrc] = useState("");
  // Finalização (popup): condição, forma, desconto, documento; depois "Deseja faturar?".
  const [finalizando, setFinalizando] = useState(false);
  const [perguntar, setPerguntar] = useState(false);
  // Contato do WhatsApp já é cliente: entra escolhido (se o aparelho conhece).
  useEffect(() => {
    if (wa?.clienteId && dados.clientes.some((c) => c.id === wa.clienteId)) escolherCliente(wa.clienteId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  const tipoFrete: PdvTipoFrete = tipoFreteEsc || (temEntrega ? "CIF" : "SEM");
  // Frete cobrado no pedido só no CIF com item para entrega.
  const cobraFrete = temEntrega && tipoFrete === "CIF";
  const frete = cobraFrete ? round2(Math.max(0, parseDecimal(freteTxt) || 0)) : 0;
  const linhaTransporte = tipoFrete === "SEM" ? ""
    : `Frete ${TIPOS_FRETE.find((t) => t.value === tipoFrete)!.label}${transportadora.trim() ? ` · Transportadora: ${transportadora.trim()}` : ""}`;
  const totalItens = Math.max(0, round2(subtotal - descTotal));
  const total = round2(totalItens + frete);
  const cliente = dados.clientes.find((c) => c.id === clienteId);
  const revendedor = cliente?.tipo === "REVENDEDOR";
  const tabelaAuto = useMemo(() => tabelaAutomatica(tabelas, tipoFrete === "CIF", revendedor), [tabelas, tipoFrete, revendedor]);
  // Item para entrega entrou ou saiu (ou o cliente mudou): segue a tabela automática.
  const trocarTabelaRef = useRef(trocarTabela);
  trocarTabelaRef.current = trocarTabela;
  useEffect(() => {
    if (!tabelaManual && tabelaAuto && tabelaAuto.id !== tabelaId) trocarTabelaRef.current(tabelaAuto.id);
  }, [tabelaAuto, tabelaManual, tabelaId]);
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
  // Tipo de frete é obrigatório (escolha do vendedor); no CIF, o endereço de entrega também.
  const enderecoFalta = tipoFreteEsc === "CIF" && ENDERECO_OBRIGATORIO.some((k) => !(endereco[k] ?? "").trim());
  const faltaTransporte = !tipoFreteEsc ? "Escolha o tipo de frete na aba Transporte."
    : enderecoFalta ? "Frete CIF: escolha ou cadastre o endereço de entrega na aba Transporte." : "";
  const falta =
    !dados.configurado ? "O gerente precisa definir os padrões em PDV › Configuração do PDV." :
    linhas.length === 0 ? "" :
    vendedores.length > 0 && !vendedorId ? "Escolha o vendedor do pedido." :
    linhas.some((l) => qtdBase(l) <= 0) ? "Informe a quantidade de todos os produtos." :
    faltaTransporte ? faltaTransporte :
    avisoDesconto ? avisoDesconto :
    prazo && consumidor ? "Para vender a prazo, escolha um cliente cadastrado." :
    prazo && ehClienteNovo(clienteId) ? "Este cliente ainda não chegou ao ERP. A prazo, só depois que a internet voltar." :
    temEntrega && consumidor ? "Para entregar, escolha um cliente cadastrado (com endereço)." :
    cpfNota && !documentoValido(cpfNota) ? "CPF ou CNPJ da nota inválido." : "";
  const podeSalvar = linhas.length > 0 && !falta && !salvando;

  const mudar = (k: string, m: Partial<Linha>) => setLinhas((ls) => ls.map((l) => (l.k === k ? { ...l, ...m } : l)));
  const remover = (k: string) => setLinhas((ls) => ls.filter((x) => x.k !== k));
  /** Venda a entregar manda os itens do depósito para entrega; Venda balcão traz de volta. "Leva agora" fica como está. */
  function mudarOperacao(o: Operacao) {
    setOperacao(o);
    const padrao = dados.saidaPadrao ?? "DEPOSITO";
    if (o === "ENTREGA") { setLinhas((ls) => ls.map((l) => (l.saida === padrao ? { ...l, saida: "ENTREGA" } : l))); setTipoFreteEsc("CIF"); }
    if (o === "BALCAO") {
      setLinhas((ls) => ls.map((l) => (l.saida === "ENTREGA" ? { ...l, saida: padrao } : l)));
      if (tipoFreteEsc === "CIF") { setTipoFreteEsc("FOB"); setEndereco({}); setFreteTxt(""); setTransportadora(""); }
    }
  }
  /** Frete e saída andam juntos: CIF = entregamos (itens em Entrega); FOB = o cliente retira (itens no depósito). */
  function mudarTipoFrete(t: PdvTipoFrete | "") {
    setTipoFreteEsc(t);
    if (t === "CIF") { setOperacao("ENTREGA"); setLinhas((ls) => ls.map((l) => (l.saida === "ENTREGA" ? l : { ...l, saida: "ENTREGA" }))); }
    if (t === "FOB") { setOperacao("BALCAO"); setLinhas((ls) => ls.map((l) => (l.saida === "ENTREGA" ? { ...l, saida: "DEPOSITO" } : l))); }
  }
  // Atalhos do pedido (só com a tela do pedido à vista): F4 quantidade, F8
  // produto, F9 cliente, Ctrl+Delete tira o último item. F10 finaliza (global).
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const busca = document.getElementById("busca");
      if (!busca?.offsetParent || recebendo || finalizando) return;
      if (e.key === "F4" && !e.ctrlKey && !e.altKey) { e.preventDefault(); const q = document.getElementById("qtd") as HTMLInputElement | null; if (q && !q.disabled) q.focus(); else busca.focus(); }
      else if (e.key === "F8" && !e.ctrlKey && !e.altKey) { e.preventDefault(); busca.focus(); }
      else if (e.key === "F9" && !e.ctrlKey && !e.altKey) { e.preventDefault(); document.getElementById("trocar-cliente")?.click(); }
      else if (e.key === "F6" && !e.ctrlKey && !e.altKey) { e.preventDefault(); document.getElementById("salvar-orcamento")?.click(); }
      else if (e.key === "Delete" && e.ctrlKey) {
        // Num campo com texto, Ctrl+Del é "apagar palavra": não tira item do pedido.
        const el = document.activeElement as HTMLInputElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && el.value && el.id !== "busca") return;
        if (document.querySelector("[data-popup]")) return;
        e.preventDefault(); setLinhas((ls) => ls.slice(0, -1));
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [recebendo, finalizando]);
  /** Linha de inclusão: o mesmo produto na mesma unidade soma a quantidade. */
  function adicionar(p: PdvProduto, extra: Partial<Linha> = {}) {
    const nova = { qtd: "1", unidade: 0, saida: "DEPOSITO" as PdvSaida, ...extra };
    // Soma só quando produto, unidade, saída e preço são os mesmos; senão é outra linha.
    const ja = linhas.find((l) => l.produto.id === p.id && l.unidade === nova.unidade && l.saida === nova.saida && (l.preco ?? null) === (nova.preco ?? null) && (l.obs ?? "") === (nova.obs ?? ""));
    if (!ja) { setLinhas((ls) => [...ls, { k: crypto.randomUUID(), produto: p, ...nova }]); return; }
    const soma = (parseDecimal(ja.qtd) || 0) + (parseDecimal(nova.qtd) || 0);
    mudar(ja.k, { ...nova, qtd: String(Math.round(soma * 1000) / 1000).replace(".", ",") });
  }
  const vendedorNome = vendedores.find((v) => v.id === vendedorId)?.nome ?? dados.vendedor;

  // Crédito sem internet poderia ser gasto duas vezes (aqui e em outro lugar).
  const caixa = dados.caixa ?? null;
  const naoRecebe = !caixa || prazo ? "" : credito > 0 && !conectado ? "Sem internet, o crédito do cliente só pode ser usado no caixa. Tire o crédito para receber aqui." : "";

  function limpar() {
    setRecebendo(false); setFinalizando(false); setPerguntar(false); setOrcChave(null); setAvisoOrc("");
    setLinhas([]); setClienteId(CONSUMIDOR_FINAL_ID); setTabelaManual(false); setCondicaoIdx(idxInicial); setForma(""); setFreteTxt(""); setCpfTxt(""); setNota(DOCUMENTO_PADRAO); setUsaCredito(false); setCreditoTxt(""); setDescTxt(""); setObs(""); setEndereco({}); setOperacao("BALCAO"); setTipoFreteEsc(""); setTransportadora(""); setAbaPedido("itens"); setBusca(""); setTabelaId(dados.tabelaPrecoId ?? ""); setVendedorId(vendedorPadrao);
    void proximoNumero(dados.terminal.numero).then(setNumeroPrevisto).catch(() => {});
  }

  // Reabrir um orçamento: preços e estoque vêm do que está salvo agora no aparelho.
  useEffect(() => {
    if (!orcamento) return;
    const r = orcamento.rascunho;
    const tb = r.tabelaId === (dados.tabelaPrecoId ?? "") ? null : tabelas.find((t) => t.id === r.tabelaId);
    const atual = (id: string) => {
      const p = dados.produtos.find((x) => x.id === id);
      if (!p || !r.tabelaId || r.tabelaId === (dados.tabelaPrecoId ?? "")) return p;
      return { ...p, ...(tb?.precos[p.id] ?? { preco: p.precoCadastro ?? p.preco, descontoPct: 0 }) };
    };
    const novas: Linha[] = [];
    let faltou = 0;
    for (const l of r.linhas) { const p = atual(l.produtoId); if (p) novas.push({ k: crypto.randomUUID(), produto: p, qtd: l.qtd, unidade: l.unidade, desc: l.desc, descPct: l.descPct, descPorUn: l.descPorUn, preco: l.preco, saida: l.saida, obs: l.obs }); else faltou++; }
    setLinhas(novas); setClienteId(dados.clientes.some((c) => c.id === r.clienteId) || r.clienteId === CONSUMIDOR_FINAL_ID ? r.clienteId : CONSUMIDOR_FINAL_ID);
    setVendedorId(r.vendedorId); setTabelaId(tb || !r.tabelaId ? r.tabelaId : dados.tabelaPrecoId ?? ""); setTabelaManual(true);
    const ic = condicoes.findIndex((c) => c.id && c.id === r.condicaoId); setCondicaoIdx(ic >= 0 ? ic : idxInicial);
    setForma(r.forma); setFreteTxt(r.freteTxt); setCpfTxt(r.cpfTxt); setDescTxt(r.descTxt); setDescPct(r.descPct); setObs(r.obs); setEndereco(r.endereco ?? {}); setTipoFreteEsc(r.tipoFrete ?? ""); setTransportadora(r.transportadora ?? ""); setOperacao(r.linhas.some((l) => l.saida === "ENTREGA") ? "ENTREGA" : "BALCAO");
    setUsaCredito(false); setCreditoTxt(""); setAbaPedido("itens"); setFinalizando(false); setPerguntar(false); setErro("");
    setOrcChave(orcamento.convertidoEm ? null : orcamento.chave);
    const vencido = orcamento.validoAte < diaSP(new Date());
    setAvisoOrc([
      `Orçamento ${orcamento.numero}${orcamento.convertidoEm ? ` (já virou o pedido ${orcamento.pedidoNumero}: isto será um pedido novo)` : ""}. Preços conferidos pela tabela de hoje.`,
      vencido ? `Venceu em ${new Date(`${orcamento.validoAte}T12:00:00`).toLocaleDateString("pt-BR")}.` : "",
      faltou ? `${faltou === 1 ? "1 produto não está" : `${faltou} produtos não estão`} mais à venda e ${faltou === 1 ? "saiu" : "saíram"}.` : "",
    ].filter(Boolean).join(" "));
    // só quando outro orçamento é aberto
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orcamento?.chave, orcamento?.convertidoEm]);

  // O orçamento saiu da tela (fechou sem finalizar): limpa para o próximo pedido.
  const tinhaOrc = useRef(false);
  useEffect(() => {
    if (tinhaOrc.current && !orcamento) limpar();
    tinhaOrc.current = !!orcamento;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orcamento]);

  // Alterar um pedido do ERP em aberto: abre com os itens e valores gravados nele.
  useEffect(() => {
    if (!alterando) return;
    const r = alterando.rascunho;
    const padrao = dados.tabelaPrecoId ?? "";
    const tId = r.tabelaPrecoId === null ? "" : r.tabelaPrecoId === padrao || tabelas.some((t) => t.id === r.tabelaPrecoId) ? r.tabelaPrecoId : padrao;
    const tb = tabelas.find((t) => t.id === tId);
    const virgula = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
    const novas: Linha[] = [];
    let faltou = 0;
    for (const i of r.itens) {
      const base = dados.produtos.find((x) => x.id === i.itemId);
      if (!base) { faltou++; continue; }
      const p = tId === padrao ? base : { ...base, ...(tb?.precos[base.id] ?? { preco: base.precoCadastro ?? base.preco, descontoPct: 0 }) };
      // Preço do pedido diferente do de hoje: vale o que foi combinado.
      const gravado = i.precoUnitario * (1 - i.descontoPct / 100);
      const preco = Math.abs(gravado - p.preco * (1 - p.descontoPct / 100)) > 0.005 ? Math.round(gravado * 100) / 100 : undefined;
      novas.push({ k: crypto.randomUUID(), produto: p, qtd: virgula(i.quantidade), unidade: 0, desc: i.desconto > 0 ? virgula(i.desconto) : undefined, descPct: false, descPorUn: false, preco, saida: i.saida, obs: i.observacao || undefined });
    }
    setLinhas(novas); setClienteId(r.clienteId); setVendedorId(r.vendedorId ?? ""); setTabelaId(tId); setTabelaManual(true);
    const ic = condicoes.findIndex((c) => c.id && c.id === r.condicaoId); setCondicaoIdx(ic >= 0 ? ic : idxInicial);
    setForma(r.forma); setFreteTxt(r.frete > 0 ? virgula(r.frete) : ""); setCpfTxt(r.cpfNota); setDescTxt(r.desconto > 0 ? virgula(r.desconto) : ""); setDescPct(false);
    setObs(r.observacoes); setEndereco(r.endereco ?? {}); setTipoFreteEsc(r.tipoFrete ?? ""); setTransportadora(r.transportadora); setOperacao(r.itens.some((i) => i.saida === "ENTREGA") ? "ENTREGA" : "BALCAO"); setUsaCredito(false); setCreditoTxt(""); setAbaPedido("itens"); setFinalizando(false); setPerguntar(false); setErro(""); setOrcChave(null);
    setAvisoOrc([
      `Alterando o pedido ${alterando.numero}${alterando.pdvNumero ? ` (${alterando.pdvNumero})` : ""}${alterando.criadoPor ? `, de ${alterando.criadoPor}` : ""}. Ele continua em aberto; Finalizar grava a alteração no ERP (precisa de internet).`,
      faltou ? `${faltou === 1 ? "1 produto não está" : `${faltou} produtos não estão`} mais à venda e ${faltou === 1 ? "saiu" : "saíram"}.` : "",
    ].filter(Boolean).join(" "));
    // só quando outro pedido é aberto
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alterando?.id]);
  // Fechou a alteração sem salvar: limpa para o próximo pedido.
  const tinhaAlt = useRef(false);
  useEffect(() => {
    if (tinhaAlt.current && !alterando) limpar();
    tinhaAlt.current = !!alterando;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alterando]);

  /** Grava a alteração no pedido do ERP (só em aberto). A prazo, `faturar` fatura em seguida. */
  async function salvarAlteracao(faturar: boolean) {
    if (!alterando || !podeSalvar) return;
    if (!conectado) { setErro("Para alterar um pedido do ERP, o aparelho precisa de internet."); return; }
    setSalvando(true); setErro("");
    try {
      const res = await fetch(`/api/pdv/pedidos/${encodeURIComponent(alterando.id)}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          terminalId: dados.terminal.id, clienteId, entrega: temEntrega ? "ENTREGA" : "RETIRADA", frete, cpfNota: cpfNota || null, condicaoId: condicao?.id ?? null,
          desconto, credito, forma: prazo ? forma || null : formaResto || null, prazo, faturar, observacoes: obs.trim().slice(0, 500) || null,
          endereco: tipoFreteEsc === "CIF" && Object.values(endereco).some((v) => v?.trim()) ? endereco : null,
          tipoFrete, transportadora: transportadora.trim() || null,
          vendedorId: vendedorId || null, tabelaPrecoId: tabelaId || null,
          itens: linhas.map((l, i) => ({ itemId: l.produto.id, ...calculo(l), desconto: porItem[i].desconto, saida: l.saida, ...(l.obs?.trim() ? { observacao: l.obs.trim() } : {}) })),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErro(j.error ?? "O ERP não aceitou a alteração."); return; }
      lembrarTabela(clienteId, tabelaId);
      const id = alterando.id;
      limpar();
      aoAlterar({ id, numero: j.data.numero, aviso: j.data.aviso ?? null, print: j.data.print ?? null });
    } catch { setErro("Sem internet: a alteração não foi gravada. Tente de novo."); }
    finally { setSalvando(false); }
  }

  /** Salva como orçamento (validade de 7 dias), imprime e limpa a tela. */
  async function salvarOrcamento() {
    if (linhas.length === 0 || salvando) return;
    if (faltaTransporte) { setErro(faltaTransporte); setAbaPedido("endereco"); return; }
    setSalvando(true); setErro("");
    try {
      const agora = new Date();
      const validoAte = diaSP(new Date(agora.getTime() + 7 * 86_400_000));
      const liquidas = ratearDesconto(linhas.map((l, i) => descontarItem(calcularLinha(calculo(l)), porItem[i].desconto)), desconto);
      const chave = orcChave ?? crypto.randomUUID();
      const o = await salvarOrcamentoLocal(dados.terminal.numero, {
        chave, criadoEm: agora.toISOString(), validoAte, clienteId, clienteNome: cliente?.nome ?? "Consumidor final", total,
        rascunho: {
          linhas: linhas.map((l) => ({ produtoId: l.produto.id, qtd: l.qtd, unidade: l.unidade, desc: l.desc, descPct: l.descPct, descPorUn: l.descPorUn, preco: l.preco, saida: l.saida, obs: l.obs })),
          clienteId, vendedorId, tabelaId, condicaoId: condicao?.id ?? null, forma, freteTxt, cpfTxt, descTxt, descPct, obs, endereco, tipoFrete: tipoFreteEsc, transportadora,
        },
        print: {
          numero: "", status: "ORCAMENTO", dataEmissao: `${diaSP(agora)}T00:00:00.000Z`, condicaoPagamento: condicao?.nome ?? null, formaPagamento: forma || null,
          vendedor: vendedorNome, observacoes: [obs.trim(), linhaTransporte, `Válido até ${new Date(`${validoAte}T12:00:00`).toLocaleDateString("pt-BR")}. Preços sujeitos à confirmação no pedido.`].filter(Boolean).join("\n"),
          valorProdutos: totalItens, valorDesconto: 0, valorFrete: frete, valorTotal: total,
          cliente: { razaoSocial: cliente?.nome ?? "Consumidor final", nomeFantasia: null, cpfCnpj: cpfNota || null, logradouro: null, numero: null, bairro: null, cidade: null, estado: null, telefone: wa?.telefone || cliente?.fone || null },
          empresa: dados.empresa,
          itens: linhas.map((l, i) => {
            const c = calculo(l);
            return { codigo: l.produto.codigo, descricao: l.obs?.trim() ? `${l.produto.descricao} — ${l.obs.trim()}` : l.produto.descricao, un: l.produto.unidades[0].sigla, quantidade: c.quantidade, precoUnitario: c.precoUnitario, valorDesconto: liquidas[i].valorDesconto, valorTotal: liquidas[i].valorTotal };
          }),
        },
      });
      const comNumero = { ...o, print: { ...o.print, numero: o.numero } };
      await mudarOrcamento(o.chave, { print: comNumero.print });
      limpar();
      aoSalvarOrcamento(comNumero);
    } catch { setErro("O orçamento não foi salvo. Confira se há espaço no aparelho e tente de novo."); }
    finally { setSalvando(false); }
  }

  async function finalizar(recebimento?: PdvRecebimento, faturar = true) {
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
          desconto, credito, forma: prazo ? forma || null : formaResto || null, prazo, ...(prazo && !faturar ? { faturar: false } : {}), observacoes: obsFinal,
          endereco: tipoFreteEsc === "CIF" && Object.values(endereco).some((v) => v?.trim()) ? endereco : null,
          tipoFrete, transportadora: transportadora.trim() || null,
          waConversaId: wa?.conversaId || null,
          vendedorId: vendedorId || null, tabelaPrecoId: tabelaId || null,
          itens: linhas.map((l, i) => ({ itemId: l.produto.id, ...calculo(l), desconto: porItem[i].desconto, saida: l.saida, ...(l.obs?.trim() ? { observacao: l.obs.trim() } : {}) })),
          ...(recebimento ? { recebimento: { ...recebimento, documentoFiscal: nota } } : {}),
        },
        print: comprovante(numero),
      }), recebimento?.turnoId && caixa ? {
        turno: recebimento.turnoId, entradas: entradasDaVenda(chave, recebimento.pagamentos, resto, (f) => ehDinheiro(f, caixa)),
      } : undefined);
      if (orcChave) void mudarOrcamento(orcChave, { pedidoNumero: pedido.envio.numero, convertidoEm: new Date().toISOString() });
      lembrarTabela(clienteId, tabelaId);
      limpar();
      aoSalvar(pedido);
      await imprimir(pedido.print);
      // Recebido aqui: o vale-retirada sai junto (o cliente apresenta no depósito).
      if (recebimento && temDeposito) void imprimir(vale(pedido.print, pedido.envio.numero, (i) => pedido.envio.itens[i].saida === "DEPOSITO"));
    } catch (e) {
      setErro(e instanceof CaixaFechadoError ? "Não foi possível registrar no caixa deste aparelho. Feche o pedido e tente de novo." : "O pedido não foi salvo. Confira se há espaço no aparelho e tente de novo.");
    } finally { setSalvando(false); }

    function comprovante(numero: string): PedidoPrintData {
      const p = comprovanteBase(numero);
      return { ...p, observacoes: [p.observacoes, ...linhas.filter((l) => l.saida !== "AGORA").map((l) => `${SAIDAS.find((x) => x.value === l.saida)!.label}: ${l.produto.descricao}`)].filter(Boolean).join("\n") || null };
    }
    function comprovanteBase(numero: string): PedidoPrintData {
      const liquidas = ratearDesconto(linhas.map((l, i) => descontarItem(calcularLinha(calculo(l)), porItem[i].desconto)), desconto);
      return {
        numero, status: "CONFIRMADO", dataEmissao: `${diaSP(agora)}T00:00:00.000Z`,
        condicaoPagamento: condicao?.nome ?? (prazo ? dados.condicaoPrazo : dados.condicaoVista), formaPagamento: prazo ? null : [
          credito > 0 ? `${FORMA_CREDITO} ${formatBRL(credito)}` : "",
          ...(recebimento ? recebimento.pagamentos.map((x) => (recebimento.pagamentos.length > 1 ? `${x.forma} ${formatBRL(x.valor)}` : x.forma)) : [formaResto]),
        ].filter(Boolean).join(" + "),
        vendedor: vendedorNome,
        observacoes: [obsFinal, linhaTransporte, recebimento ? `RECEBIDO${trocoDe(recebimento, resto) > 0 ? ` - troco ${formatBRL(trocoDe(recebimento, resto))}` : ""}` : ""].filter(Boolean).join("\n") || null,
        valorProdutos: totalItens, valorDesconto: 0, valorFrete: frete, valorTotal: total,
        cliente: {
          razaoSocial: cliente?.nome ?? "Consumidor final", nomeFantasia: null, cpfCnpj: cpfNota || null,
          logradouro: null, numero: null, bairro: null, cidade: null, estado: null, telefone: wa?.telefone || cliente?.fone || null,
        },
        empresa: dados.empresa,
        itens: linhas.map((l, i) => {
          const c = calculo(l);
          return { codigo: l.produto.codigo, descricao: l.obs?.trim() ? `${l.produto.descricao} — ${l.obs.trim()}` : l.produto.descricao, un: l.produto.unidades[0].sigla, quantidade: c.quantidade, precoUnitario: c.precoUnitario, valorDesconto: liquidas[i].valorDesconto, valorTotal: liquidas[i].valorTotal };
        }),
      };
    }
  }

  if (recebendo && caixa && turnoId) return (
    <div className="flex-1 p-4 sm:p-6"><Receber caixa={caixa} aPagar={resto} credito={credito} formaInicial={formaResto} salvando={salvando} erro={erro}
      documento={
        <div className="space-y-1.5 text-sm font-semibold">Documento
          <SelectMenu title="Documento" value={nota} onChange={(v) => setNota(v as DocumentoFiscal)} triggerClassName="h-11 w-full rounded-lg" options={opcoesDocumento(consumidor)} />
          <span className="block font-normal text-muted-foreground">{avisoDocumento(nota)}</span>
        </div>
      }
      voltar={() => setRecebendo(false)} confirmar={(rec) => void finalizar({ ...rec, turnoId })} /></div>
  );

  // Pergunta final: Sim = recebe aqui (à vista) ou fatura (a prazo); Não = vai para a fila do caixa.
  const podeReceberAqui = !!caixa && !prazo && !naoRecebe;
  function sim() {
    if (!podeSalvar) return;
    setErro("");
    if (alterando) { void salvarAlteracao(prazo); return; }
    if (prazo) { void finalizar(); return; }
    if (!podeReceberAqui) return;
    if (turnoId) { setPerguntar(false); setFinalizando(false); setRecebendo(true); }
    else setErro("O caixa deste aparelho ainda não está pronto (falta a conta Caixa da empresa). Responda Não para enviar ao caixa.");
  }
  const nao = () => { if (!podeSalvar) return; if (alterando) void salvarAlteracao(false); else void finalizar(undefined, false); };

  return (
    <div className="flex flex-1 flex-col p-4 pb-0 sm:p-6 sm:pb-0">
      <section className="min-w-0 flex-1 space-y-4 pb-4">
        {wa && (
          <div className="flex items-start gap-3 rounded-lg bg-green-100 p-3 text-sm text-green-900 dark:bg-green-500/20 dark:text-green-100">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Pedido do WhatsApp</p>
              <p className="truncate">{[wa.nome, formatarFone(wa.telefone)].filter(Boolean).join(" · ")}</p>
              {!wa.clienteId && <p className="mt-1 text-xs">Ainda não é cliente. Escolha o cadastro abaixo, cadastre ou venda como consumidor final.</p>}
              {wa.clienteId && !dados.clientes.some((c) => c.id === wa.clienteId) && (
                <p className="mt-1 text-xs">O cadastro deste cliente não está neste aparelho (outra empresa ou cliente inativo). Escolha o cliente abaixo.</p>
              )}
            </div>
            {!wa.clienteId && clienteId === CONSUMIDOR_FINAL_ID && (
              <button type="button" onClick={() => setNovoWa(true)} className="shrink-0 rounded bg-green-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-800">Cadastrar cliente</button>
            )}
            <button type="button" onClick={largarWa} className="shrink-0 rounded px-2 py-1 text-xs font-medium underline">Desvincular</button>
          </div>
        )}
        {novoWa && wa && (
          <Popup titulo="Novo cliente" fechar={() => setNovoWa(false)} largura="max-w-3xl">
            <NovoCliente nomeInicial={wa.nome ?? ""} celularInicial={formatarFone(wa.telefone)} terminalId={dados.terminal.id} cancelar={() => setNovoWa(false)}
              aoCriar={async (c) => { await aoCriarCliente(c); setNovoWa(false); escolherCliente(c.id); }} />
          </Popup>
        )}
        {avisoOrc && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-500/15 dark:text-blue-100">{avisoOrc}</p>}
        {aviso && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-800 dark:bg-red-500/20 dark:text-red-200">{aviso}</p>}
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
            <div className="flex gap-2"><dt className="text-muted-foreground">Pedido</dt><dd className="font-semibold tabular-nums">{alterando ? [alterando.numero, alterando.pdvNumero].filter(Boolean).join(" · ") : numeroPrevisto || "Novo"}</dd></div>
            <div className="flex items-center gap-2"><dt className="text-muted-foreground">Operação</dt>
              <dd><SelectMenu value={operacao} title="Operação do pedido" triggerClassName="h-8 min-w-48 rounded-lg font-semibold" onChange={(v) => mudarOperacao(v as Operacao)}
                options={alterando ? OPERACOES.filter((o) => o.value !== "DEVOLUCAO") : OPERACOES} /></dd></div>
            <div className="flex gap-2"><dt className="text-muted-foreground">Emissão</dt><dd className="font-semibold tabular-nums">{(alterando ? new Date(alterando.criadoEm) : agora).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</dd></div>
          </dl>
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <EscolherCliente dados={dados} aoCriar={aoCriarCliente} valor={clienteId} mudar={escolherCliente} />
              <ResumoCliente dados={dados} clienteId={clienteId} historico={historico} conectado={conectado} />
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
              <SelectMenu value={tabelaId} triggerClassName="h-12 w-full rounded-lg text-base" onChange={(v) => { setTabelaManual(true); trocarTabela(v); }}
                options={[...tabelas.map((t) => ({ value: t.id, label: t.nome })), { value: "", label: "Preço do cadastro" }]} />
              <p className="mt-1.5 h-5 truncate text-xs text-muted-foreground">
                {!tabelaAuto ? "" : tabelaAuto.id === tabelaId ? `Automática: ${motivoTabela(tipoFrete === "CIF", revendedor, tabelaAuto.nome)}`
                  : <>Escolhida à mão. <button type="button" className="font-semibold text-primary hover:underline" onClick={() => { setTabelaManual(false); trocarTabela(tabelaAuto.id); }}>Usar a automática</button></>}
              </p>
            </div>
          </div>
        </div>
        {operacao === "DEVOLUCAO" && <DevolucaoDoCliente dados={dados} clienteId={clienteId} conectado={conectado} />}
        <div role="tablist" aria-label="Pedido" className={cn("flex gap-1 border-b border-border", operacao === "DEVOLUCAO" && "hidden")}>
          {([["itens", `Itens${linhas.length ? ` (${linhas.length})` : ""}`], ["endereco", "Transporte"], ["obs", "Observação"]] as const).map(([a, rotulo]) => (
            <button key={a} type="button" role="tab" aria-selected={abaPedido === a} onClick={() => setAbaPedido(a)}
              className={cn("-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                abaPedido === a ? "border-blue-700 text-blue-900 dark:text-blue-100" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {rotulo}
              {a === "obs" && obs.trim() && <span className="h-2 w-2 rounded-full bg-blue-600" aria-label="tem observação" />}
              {a === "endereco" && linhas.some((l) => l.saida === "ENTREGA") && (
                <span className={cn("h-2 w-2 rounded-full", Object.values(endereco).some((v) => v?.trim()) ? "bg-green-600" : "bg-amber-500")} aria-label={Object.values(endereco).some((v) => v?.trim()) ? "preenchido" : "tem item para entrega"} />
              )}
            </button>
          ))}
        </div>
        <div className={abaPedido === "itens" && operacao !== "DEVOLUCAO" ? "contents" : "hidden"}>
        <VendaEmLista saidaPadrao={operacao === "ENTREGA" ? "ENTREGA" : dados.saidaPadrao ?? "DEPOSITO"}
          achados={achados} produtos={produtos} busca={busca} setBusca={setBusca} buscaRef={buscaRef} linhas={linhas} podeDesconto={limitePct > 0}
          adicionar={adicionar} mudar={mudar} remover={remover} consultar={setConsultando}
        />
        {consultando && <ConsultaProduto dados={dados} produto={consultando} tabelaId={tabelaId} clienteId={clienteId} clienteNome={cliente?.nome ?? "o cliente"} conectado={conectado} fechar={() => setConsultando(null)} />}
        </div>
        {abaPedido === "endereco" && operacao !== "DEVOLUCAO" && (
          <AbaTransporte tipoFrete={tipoFreteEsc} mudarTipo={mudarTipoFrete} transportadora={transportadora} mudarTransportadora={setTransportadora}
            freteTxt={freteTxt} mudarFrete={setFreteTxt} cobraFrete={cobraFrete} temEntrega={temEntrega} endereco={endereco} mudarEndereco={setEndereco}
            clienteId={consumidor ? null : clienteId} conectado={conectado} />
        )}
        {abaPedido === "obs" && operacao !== "DEVOLUCAO" && (
          <div className="space-y-2 rounded-xl border border-border bg-card p-4">
            <label htmlFor="pdv-obs" className="text-sm font-semibold">Observação do pedido</label>
            <textarea id="pdv-obs" value={obs} maxLength={500} rows={5} onChange={(e) => setObs(e.target.value)}
              placeholder="Ex.: entregar pela manhã, cliente confere na obra, separar paletes inteiros…"
              className={cn(CAMPO, "min-h-32 w-full resize-y py-2 font-normal")} />
            <p className="text-xs text-muted-foreground">Sai no pedido impresso e no PDF. {obs.length}/500</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="flex flex-wrap items-center gap-4">
            <Atalhos grupos={[
              [["F2", "Novo pedido"], ["F4", "Quantidade"], ["F8", "Pesquisar produto"]],
              [["F9", "Cliente"], ["Shift+F3", "Consultar cliente"], ["Ctrl+F3", "Consultar produto"], ["Enter", "Incluir item"], ["Ctrl+Del", "Tirar último item"]],
              [["F10", "Finalizar pedido"], ["F6", "Salvar orçamento"], ["F7", "Buscar pedido"], ["Esc", "Fechar"]],
            ]} />{SAIDAS.map((x) => <span key={x.value} className="flex items-center gap-1.5"><span className={cn("h-2.5 w-2.5 rounded-full", COR_SAIDA[x.value])} />{x.label}</span>)}</span>
          <span>Produtos, preços e estoque salvos neste aparelho em {hora(dados.atualizadoEm)}.</span>
        </div>
      </section>


      {/* Barra fixa: os totais e um botão só. Nada muda de lugar ao mexer no pedido. */}
      <div className={cn("sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-x-8 gap-y-2 border-t border-border bg-card px-4 py-3 sm:-mx-6 sm:px-6", operacao === "DEVOLUCAO" && "hidden")}>
        <dl className="flex flex-1 flex-wrap items-baseline gap-x-8 gap-y-1 text-sm">
          {([["Total produtos", subtotal], ["Desconto", descTotal], ["Frete", frete]] as const).map(([r, v]) => (
            <div key={r}><dt className="text-muted-foreground">{r}</dt><dd className="font-semibold tabular-nums">{formatBRL(v)}</dd></div>
          ))}
          <div><dt className="text-muted-foreground">Total do pedido</dt><dd className="text-2xl font-bold tabular-nums tracking-tight">{formatBRL(total)}</dd></div>
        </dl>
        {erro && !finalizando && !recebendo && <p role="alert" className="max-w-md rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro}</p>}
        {!alterando && <button id="salvar-orcamento" type="button" disabled={linhas.length === 0 || salvando} onClick={() => void salvarOrcamento()} className={cn(SECUNDARIO, "min-h-14 px-5")}>
          {orcChave ? "Atualizar orçamento" : "Salvar orçamento"}<kbd className="ml-2 hidden text-sm font-normal opacity-70 lg:inline">F6</kbd>
        </button>}
        <button type="button" data-f10={finalizando ? undefined : true} disabled={linhas.length === 0 || !dados.configurado}
          onClick={() => {
            // O que se corrige na tela do pedido é avisado aqui, antes do popup.
            const antes = vendedores.length > 0 && !vendedorId ? "Escolha o vendedor do pedido."
              : linhas.some((l) => qtdBase(l) <= 0) ? "Informe a quantidade de todos os produtos."
              : faltaTransporte ? faltaTransporte
              : temEntrega && consumidor ? "Para entregar, escolha um cliente cadastrado (com endereço)." : "";
            setErro(antes); setPerguntar(false);
            if (antes) { if (faltaTransporte) setAbaPedido("endereco"); else if (temEntrega && consumidor) document.getElementById("trocar-cliente")?.focus(); return; }
            setFinalizando(true);
          }} className={cn(PRIMARIO, "min-h-14 min-w-64 text-lg")}>
          {alterando ? "Salvar alteração" : "Finalizar pedido"}<kbd className="ml-2 hidden text-sm font-normal opacity-80 lg:inline">F10</kbd>
        </button>
        {!dados.configurado && <p className="w-full text-sm text-amber-800 dark:text-amber-200">O gerente precisa configurar o PDV (ERP › PDV › Configuração do PDV).</p>}
      </div>

      {finalizando && (
        <Popup titulo={alterando ? `Alteração do pedido ${alterando.numero}` : `Finalização do pedido ${numeroPrevisto}`} descricao={cliente?.nome ?? "Consumidor final"} largura="max-w-4xl"
          fechar={() => { if (perguntar) setPerguntar(false); else setFinalizando(false); }}>
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr_1fr]">
              <div className="rounded-lg bg-muted px-4 py-3"><p className="text-sm text-muted-foreground">Total produtos</p><p className="text-2xl font-bold tabular-nums">{formatBRL(subtotal)}</p></div>
              <div className="space-y-2 rounded-lg bg-muted px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="desconto" className="text-muted-foreground">Desconto</label>
                  {limitePct > 0 ? (
                    <span className="flex items-center gap-1.5">
                      <TipoDesconto pct={descPct} mudar={(v) => { setDescPct(v); setDescTxt(""); }} />
                      <input id="desconto" inputMode="decimal" value={descTxt} placeholder="0" aria-invalid={!!avisoDesconto && desconto > 0}
                        onChange={(e) => setDescTxt(e.target.value.replace(/[^0-9.,]/g, ""))}
                        className={cn(CAMPO, "h-9 w-24 text-right font-semibold", avisoDesconto && desconto > 0 && "border-red-600")} />
                    </span>
                  ) : <span className="tabular-nums">{formatBRL(descTotal)}</span>}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="frete" className="text-muted-foreground">Frete</label>
                  {cobraFrete ? <input id="frete" inputMode="decimal" value={freteTxt} placeholder="0,00" onChange={(e) => setFreteTxt(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-9 w-24 text-right font-semibold")} />
                    : <span className="tabular-nums">{formatBRL(0)}</span>}
                </div>
              </div>
              <div className="rounded-lg bg-blue-50 px-4 py-3 dark:bg-blue-500/10"><p className="text-sm text-muted-foreground">Total do pedido</p><p className="text-3xl font-bold tabular-nums tracking-tight">{formatBRL(total)}</p></div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-sm font-semibold">Condição de pagamento <span className="font-normal text-muted-foreground">(intenção)</span></p>
                <SelectMenu value={String(Math.min(condicaoIdx, condicoes.length - 1))} triggerClassName="h-12 w-full rounded-lg text-base"
                  options={condicoes.map((c, i) => ({ value: String(i), label: c.nome }))}
                  onChange={(v) => { setCondicaoIdx(Number(v)); setForma(""); setUsaCredito(false); setCreditoTxt(""); }} />
              </div>
              <div className={cn("space-y-1.5", credito > 0 && resto <= 0 && "invisible")}>
                <p className="text-sm font-semibold">Forma de pagamento <span className="font-normal text-muted-foreground">(intenção, opcional)</span></p>
                <SelectMenu value={forma} placeholder="A combinar" triggerClassName="h-12 w-full rounded-lg text-base"
                  options={formasDaCondicao.map((f) => ({ value: f, label: f }))} onChange={setForma} />
              </div>
              {saldo > 0 && !prazo && (
                <div className="space-y-2 sm:col-span-2">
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
                </div>
              )}
              {consumidor && (
                <label className="block space-y-1.5">
                  <span className="text-sm font-semibold">CPF na nota (opcional)</span>
                  <input inputMode="numeric" value={cpfTxt} maxLength={18} placeholder="Só se o cliente pedir"
                    onChange={(e) => setCpfTxt(e.target.value.replace(/[^0-9./-]/g, ""))} className={cn(CAMPO, "h-12")} />
                </label>
              )}
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-sm font-semibold">Observação (opcional)</span>
                <input value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} className={cn(CAMPO, "h-11")} />
              </label>
            </div>

            <p className="text-sm text-muted-foreground">Condição e forma são a intenção do cliente. Só são confirmadas ao faturar: aqui, se responder Sim a seguir, ou no caixa, que pode trocar.</p>
            {(falta || erro) && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro || falta}</p>}
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => setFinalizando(false)} className={cn(SECUNDARIO, "min-h-12")}>Cancelar <kbd className="ml-1 text-xs font-normal opacity-70">Esc</kbd></button>
              <button type="button" data-f10={perguntar ? undefined : true} disabled={!podeSalvar} onClick={() => { setErro(""); if ((!caixa || alterando) && !prazo) nao(); else setPerguntar(true); }} className={cn(PRIMARIO, "min-h-12 min-w-48 text-base")}>
                {salvando ? "Salvando…" : alterando && !prazo ? "Salvar alteração" : !caixa && !prazo ? "Enviar ao caixa" : "Continuar"}<kbd className="ml-2 text-sm font-normal opacity-80">F10</kbd>
              </button>
            </div>
          </div>
        </Popup>
      )}

      {finalizando && perguntar && (
        <Popup titulo="Deseja faturar o pedido?" fechar={() => setPerguntar(false)}
          descricao={prazo ? `${condicao?.nome}: o título vai para o Contas a Receber e os itens para a Expedição.` : `${formatBRL(resto)} a receber${resto > 0 && formaResto ? ` em ${formaResto}` : ""}.`}>
          <div className="space-y-3" onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key.toLowerCase();
            if (k === "s") { e.preventDefault(); sim(); } else if (k === "n") { e.preventDefault(); nao(); }
          }}>
            <button type="button" autoFocus={prazo || podeReceberAqui} disabled={salvando || (!prazo && !podeReceberAqui)} onClick={sim} className={cn(PRIMARIO, "min-h-14 w-full justify-between px-5 text-left text-base")}>
              <span><span className="block font-bold">Sim</span><span className="block text-sm font-normal opacity-90">{prazo ? "Faturar agora (a prazo)" : !caixa ? "Este aparelho não recebe" : turnoId ? "Receber agora neste caixa" : "O caixa deste aparelho ainda não está pronto"}</span></span>
              <kbd className="text-sm opacity-80">S</kbd>
            </button>
            <button type="button" autoFocus={!prazo && !podeReceberAqui} disabled={salvando} onClick={nao} className={cn(SECUNDARIO, "min-h-14 w-full justify-between px-5 text-left text-base")}>
              <span><span className="block font-bold">Não</span><span className="block text-sm font-normal text-muted-foreground">Enviar para o caixa {prazo ? "faturar" : "receber"}</span></span>
              <kbd className="text-sm opacity-70">N</kbd>
            </button>
            {naoRecebe && <p className="text-sm text-muted-foreground">{naoRecebe}</p>}
            {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
            <button type="button" onClick={() => setPerguntar(false)} className="w-full py-2 text-sm font-semibold text-muted-foreground hover:text-foreground">Cancelar <kbd className="ml-1 text-xs">Esc</kbd></button>
          </div>
        </Popup>
      )}
    </div>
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
const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];

/** Aba Transporte: tipo de frete, transportadora, valor do frete e endereço de entrega. */
function AbaTransporte({ tipoFrete, mudarTipo, transportadora, mudarTransportadora, freteTxt, mudarFrete, cobraFrete, temEntrega, endereco, mudarEndereco, clienteId, conectado }: {
  /** null = consumidor final (sem endereços cadastrados). */
  clienteId: string | null; conectado: boolean;
  /** "" = ainda não escolhido (obrigatório). */
  tipoFrete: PdvTipoFrete | ""; mudarTipo: (t: PdvTipoFrete | "") => void; transportadora: string; mudarTransportadora: (v: string) => void;
  freteTxt: string; mudarFrete: (v: string) => void; cobraFrete: boolean; temEntrega: boolean; endereco: PdvEndereco; mudarEndereco: (e: PdvEndereco) => void;
}) {
  // Só o CIF (entrega) leva endereço, transportadora e frete; FOB é retirada na empresa.
  const comEndereco = tipoFrete === "CIF";
  const escolher = (t: PdvTipoFrete) => {
    mudarTipo(t);
    if (t !== "CIF") { mudarEndereco({}); mudarFrete(""); mudarTransportadora(""); }
  };
  return (
    <div className="space-y-4">
      <div className={cn("grid gap-4 rounded-xl border border-border bg-card p-4", comEndereco && "md:grid-cols-[auto_minmax(0,1fr)_10rem]")}>
        <div className="space-y-1.5">
          <p className={cn("text-sm font-semibold", !tipoFrete && "text-danger")}>Tipo de frete <span aria-hidden>*</span><span className="sr-only">(obrigatório)</span></p>
          <div role="radiogroup" aria-label="Tipo de frete" className="flex flex-wrap gap-1">
            {/* "Sem frete" fica só para pedidos antigos: na prática é CIF ou FOB. */}
            {TIPOS_FRETE.filter((t) => t.value !== "SEM" || tipoFrete === "SEM").map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={tipoFrete === t.value} title={t.dica} onClick={() => escolher(t.value)} className={cn(opcao(tipoFrete === t.value), "px-4")}>{t.label}</button>
            ))}
          </div>
          <p className={cn("text-xs", tipoFrete ? "text-muted-foreground" : "text-danger")}>
            {tipoFrete ? TIPOS_FRETE.find((t) => t.value === tipoFrete)!.dica : "Obrigatório: escolha CIF (entrega) ou FOB (retirada)."}
          </p>
        </div>
        {comEndereco && (
          <label className="block space-y-1.5 text-sm font-semibold">Transportadora <span className="font-normal text-muted-foreground">(opcional)</span>
            <input value={transportadora} maxLength={120} onChange={(e) => mudarTransportadora(e.target.value)} placeholder="Caminhão próprio, ou o nome da transportadora" className={cn(CAMPO, "h-11 font-normal")} />
          </label>
        )}
        {comEndereco && (
          <label className="block space-y-1.5 text-sm font-semibold">Valor do frete
            <input inputMode="decimal" disabled={!cobraFrete} value={cobraFrete ? freteTxt : ""} placeholder={cobraFrete ? "0,00" : "—"} onChange={(e) => mudarFrete(e.target.value.replace(/[^0-9.,]/g, ""))}
              className={cn(CAMPO, "h-11 text-right font-semibold disabled:opacity-60")} />
            {!cobraFrete && <span className="block text-xs font-normal text-muted-foreground">{temEntrega ? "Só no CIF." : "Só com item para entrega."}</span>}
          </label>
        )}
      </div>
      {comEndereco && <EnderecoEntrega clienteId={clienteId} conectado={conectado} endereco={endereco} mudar={mudarEndereco} />}
    </div>
  );
}

const ENDERECO_OBRIGATORIO = ["logradouro", "numero", "bairro", "cidade", "estado"] as const;

type EnderecoDoCliente = { id: string; principal: boolean; apelido: string | null } & { [K in keyof PdvEndereco]-?: string | null };
const chaveEnd = (e: { logradouro?: string | null; numero?: string | null; cidade?: string | null }) =>
  [e.logradouro, e.numero, e.cidade].map((x) => semAcento((x ?? "").trim().replace(/\s+/g, " "))).join("|");
const linhaEnd = (e: PdvEndereco | EnderecoDoCliente) =>
  [[e.logradouro, e.numero].filter(Boolean).join(", "), e.complemento, e.bairro, [e.cidade, e.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ");
const paraPedido = (e: EnderecoDoCliente): PdvEndereco => ({
  cep: e.cep ?? "", logradouro: e.logradouro ?? "", numero: e.numero ?? "", complemento: e.complemento ?? "",
  bairro: e.bairro ?? "", cidade: e.cidade ?? "", estado: e.estado ?? "", referencia: e.referencia ?? "",
});

/**
 * CIF/FOB: o endereço de entrega é um dos cadastrados do cliente (principal +
 * obras/filiais). Sem nenhum, cadastra aqui (vai para o cadastro) e já fica
 * escolhido. Sem internet, digita (a lista vem do ERP).
 */
function EnderecoEntrega({ clienteId, conectado, endereco, mudar }: { clienteId: string | null; conectado: boolean; endereco: PdvEndereco; mudar: (e: PdvEndereco) => void }) {
  const [lista, setLista] = useState<EnderecoDoCliente[] | null>(null);
  const [novo, setNovo] = useState<PdvEndereco | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let vivo = true;
    setLista(null); setNovo(null); setMsg("");
    if (!conectado || !clienteId) return;
    void chamar(`/api/pdv/clientes/${encodeURIComponent(clienteId)}/enderecos`).then(async (r) => {
      const j = r?.ok ? await r.json().catch(() => null) : null;
      if (!vivo) return;
      const l: EnderecoDoCliente[] = j?.data ?? [];
      setLista(l);
      if (l.length === 0) setNovo({});
    });
    return () => { vivo = false; };
  }, [clienteId, conectado]);

  async function salvarNovo() {
    if (!novo || !clienteId) return;
    if (ENDERECO_OBRIGATORIO.some((k) => !(novo[k] ?? "").trim())) { setMsg("Preencha rua, número, bairro, cidade e UF."); return; }
    setSalvando(true); setMsg("");
    const r = await chamar(`/api/pdv/clientes/${encodeURIComponent(clienteId)}/enderecos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(novo) });
    const j = r ? await r.json().catch(() => null) : null;
    setSalvando(false);
    if (!r?.ok) { setMsg(j?.error ?? "Sem internet: o endereço não foi cadastrado."); return; }
    const e = j.data as EnderecoDoCliente;
    setLista((l) => (l ? (l.some((x) => x.id === e.id) ? l : [...l, e]) : [e]));
    setNovo(null);
    mudar(paraPedido(e));
  }

  const titulo = <p className="text-sm font-semibold">Endereço de entrega <span aria-hidden className="text-danger">*</span><span className="sr-only">(obrigatório)</span></p>;
  if (!clienteId) {
    return (
      <div className="space-y-2 rounded-xl border border-border bg-card p-4">
        {titulo}
        <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">Para entrega (CIF), escolha um cliente cadastrado: o endereço fica no cadastro dele.</p>
      </div>
    );
  }
  if (!conectado) {
    return (
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        {titulo}
        <p className="text-sm text-muted-foreground">Sem internet: os endereços cadastrados aparecem quando o aparelho conectar. Por enquanto, digite o endereço.</p>
        <CamposEndereco valor={endereco} mudar={mudar} />
      </div>
    );
  }
  if (!lista) return <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">Buscando os endereços do cliente…</div>;

  const atual = chaveEnd(endereco);
  const vazio = atual === "||";
  const escolhido = vazio ? null : lista.find((e) => chaveEnd(e) === atual) ?? null;
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      {titulo}
      {lista.length > 0 && (
        <div role="radiogroup" aria-label="Endereço de entrega" className="grid gap-2 sm:grid-cols-2">
          {lista.map((e) => {
            const on = escolhido?.id === e.id;
            return (
              <button key={e.id} type="button" role="radio" aria-checked={on} onClick={() => { setNovo(null); setMsg(""); mudar(paraPedido(e)); }}
                className={cn("rounded-lg border px-3 py-2 text-left text-sm", on ? "border-primary bg-blue-50 ring-1 ring-primary dark:bg-blue-500/10" : "border-border hover:bg-muted")}>
                <span className="block font-semibold">{e.apelido || (e.principal ? "Endereço do cadastro" : "Endereço de entrega")}</span>
                <span className="block text-muted-foreground">{linhaEnd(e)}</span>
              </button>
            );
          })}
          {!vazio && !escolhido && (
            // Pedido antigo/alterado com endereço que não está no cadastro: segue valendo até trocar.
            <div role="radio" aria-checked className="rounded-lg border border-primary bg-blue-50 px-3 py-2 text-sm ring-1 ring-primary dark:bg-blue-500/10">
              <span className="block font-semibold">Endereço deste pedido</span>
              <span className="block text-muted-foreground">{linhaEnd(endereco)}</span>
            </div>
          )}
        </div>
      )}
      {lista.length > 0 && vazio && !novo && <p className="text-sm text-danger">Escolha o endereço de entrega.</p>}
      {novo ? (
        <div className="space-y-3 rounded-lg border border-dashed border-border p-3">
          <p className="text-sm font-semibold">{lista.length === 0 ? "O cliente não tem endereço cadastrado. Cadastre o endereço de entrega:" : "Novo endereço de entrega"}</p>
          <CamposEndereco valor={novo} mudar={setNovo} comApelido />
          <div className="flex flex-wrap justify-end gap-2">
            {lista.length > 0 && <button type="button" onClick={() => { setNovo(null); setMsg(""); }} className={cn(SECUNDARIO, "min-h-10")}>Cancelar</button>}
            <button type="button" disabled={salvando} onClick={() => void salvarNovo()} className={cn(PRIMARIO, "min-h-10")}>{salvando ? "Salvando…" : "Cadastrar e usar este endereço"}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => { setNovo({}); setMsg(""); }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
          <Plus aria-hidden className="h-4 w-4" />Cadastrar outro endereço
        </button>
      )}
      {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
    </div>
  );
}

/** Campos do endereço (rua, número, bairro, cidade e UF obrigatórios). */
function CamposEndereco({ valor, mudar, comApelido = false }: { valor: PdvEndereco & { apelido?: string }; mudar: (e: PdvEndereco & { apelido?: string }) => void; comApelido?: boolean }) {
  const obrig = (k: string) => (ENDERECO_OBRIGATORIO as readonly string[]).includes(k);
  const valorRef = useRef(valor);
  valorRef.current = valor;
  const cepBusca = useCepAuto(valor.cep, (e) => mudar(aplicarCep(valorRef.current, e)));
  const campo = (rotulo: string, chave: keyof PdvEndereco | "apelido", extra: React.InputHTMLAttributes<HTMLInputElement> = {}, classe = "") => {
    const faltando = obrig(chave) && !(valor[chave] ?? "").trim();
    return (
      <label className={cn("block space-y-1 text-sm font-semibold", classe)}>{rotulo}{obrig(chave) && <span aria-hidden className={faltando ? "text-danger" : undefined}> *</span>}
        <input value={valor[chave] ?? ""} required={obrig(chave)} aria-invalid={faltando || undefined} onChange={(e) => mudar({ ...valor, [chave]: e.target.value })} className={cn(CAMPO, "h-11 font-normal", faltando && "border-danger")} {...extra} />
      </label>
    );
  };
  return (
    <div className="grid grid-cols-6 gap-3">
      {comApelido && campo("Apelido (ex.: Obra Centro)", "apelido", { maxLength: 60 }, "col-span-6 sm:col-span-3")}
      {campo("CEP", "cep", { inputMode: "numeric", maxLength: 9 }, comApelido ? "col-span-6 sm:col-span-3" : "col-span-3 sm:col-span-1")}
      {campo("Rua", "logradouro", { maxLength: 150 }, "col-span-6 sm:col-span-4")}
      {campo("Número", "numero", { maxLength: 20 }, "col-span-3 sm:col-span-2")}
      {campo("Complemento", "complemento", { maxLength: 100 }, "col-span-3 sm:col-span-2")}
      {campo("Bairro", "bairro", { maxLength: 100 }, "col-span-6 sm:col-span-2")}
      {campo("Cidade", "cidade", { maxLength: 100 }, "col-span-4 sm:col-span-1")}
      <div className="col-span-2 space-y-1 text-sm font-semibold sm:col-span-1">UF<span aria-hidden className={!valor.estado ? "text-danger" : undefined}> *</span>
        <SelectMenu value={valor.estado ?? ""} onChange={(v) => mudar({ ...valor, estado: v })} placeholder="UF" title="UF" triggerClassName={cn("h-11 w-full", !valor.estado && "border-danger")}
          options={UFS.map((u) => ({ value: u, label: u }))} />
      </div>
      {campo("Referência e quem recebe", "referencia", { maxLength: 200, placeholder: "Ex.: obra ao lado do mercado, falar com Sr. João" }, "col-span-6")}
      {cepBusca && <p className="col-span-6 text-xs text-muted-foreground">{cepBusca === "buscando" ? "Buscando o endereço do CEP…" : cepBusca === "nao-achou" ? "CEP não encontrado: preencha o endereço." : ""}</p>}
    </div>
  );
}

function VendaEmLista({ achados, produtos, busca, setBusca, buscaRef, linhas, podeDesconto, adicionar, mudar, remover, consultar, saidaPadrao }: {
  achados: PdvProduto[]; produtos: PdvProduto[]; busca: string; setBusca: (v: string) => void; buscaRef: React.RefObject<HTMLInputElement>;
  linhas: Linha[]; podeDesconto: boolean; adicionar: (p: PdvProduto, extra?: Partial<Linha>) => void; mudar: Mudar; remover: (id: string) => void;
  /** Saída do item novo, pela operação do pedido. */
  saidaPadrao: PdvSaida;
  /** Consulta do produto (estoque por local, preço nas tabelas, últimas vendas). */
  consultar: (p: PdvProduto) => void;
}) {
  const [marcado, setMarcado] = useState(-1);
  const [aberta, setAberta] = useState(false);
  const [sel, setSel] = useState<PdvProduto | null>(null);
  const [qtd, setQtd] = useState("1");
  const [un, setUn] = useState(0);
  const [saida, setSaida] = useState<PdvSaida>(saidaPadrao);
  useEffect(() => { setSaida(saidaPadrao); }, [saidaPadrao]);
  // Desconto digitado: guarda o que a pessoa escreveu (% ou R$); o outro é calculado.
  const [desc, setDesc] = useState<{ modo: "pct" | "rs"; txt: string }>({ modo: "rs", txt: "" });
  // Unitário editado à mão (na unidade escolhida). null = segue a tabela.
  const [preco, setPreco] = useState<number | null>(null);
  const [precoTxt, setPrecoTxt] = useState("");
  const [editandoPreco, setEditandoPreco] = useState(false);
  const [obsItem, setObsItem] = useState("");
  // Item da grade em alteração: fica na grade (marcado) até "Salvar item"; Esc desiste.
  const [alterando, setAlterando] = useState<Linha | null>(null);
  const qtdRef = useRef<HTMLInputElement>(null);
  const listaRef = useRef<HTMLUListElement>(null);
  const sugestoes = aberta ? achados.slice(0, 200) : [];
  // Sem texto, nada vem marcado: um Enter a mais não escolhe o primeiro produto.
  const atual = Math.min(busca.trim() ? Math.max(0, marcado) : marcado, sugestoes.length - 1);
  const marcar = (i: number) => {
    setMarcado(i);
    // Rola só a lista (scrollIntoView arrastaria a tela do pedido junto).
    const ul = listaRef.current, li = ul?.children[i + 1] as HTMLElement | undefined;
    if (!ul || !li) return;
    const topo = (ul.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0; // cabeçalho fixo
    if (li.offsetTop - topo < ul.scrollTop) ul.scrollTop = li.offsetTop - topo;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  };

  // Preço sempre da tabela ATUAL do pedido: trocar a tabela com o produto
  // escolhido muda o unitário (a não ser que ele tenha sido editado).
  const item = sel ? produtos.find((p) => p.id === sel.id) ?? sel : null;
  const fator = item?.unidades[un]?.fator ?? 1;
  const tabelaUn = item ? round2(item.preco * fator * (1 - (item.descontoPct ?? 0) / 100)) : 0;
  // Unitário editado: acima da tabela é o preço; abaixo vira desconto por unidade.
  const acima = preco != null && preco > tabelaUn;
  const abaixo = preco != null && preco < tabelaUn;
  const semPermissao = abaixo && !podeDesconto;
  const unitario = acima ? preco! : tabelaUn;
  const rsNum = abaixo
    ? (podeDesconto ? round2(tabelaUn - preco!) : 0)
    : Math.min(unitario, Math.max(0, desc.modo === "rs" ? parseDecimal(desc.txt) || 0 : round2((unitario * Math.min(100, parseDecimal(desc.txt) || 0)) / 100)));
  const pctNum = unitario > 0 ? (rsNum / unitario) * 100 : 0;
  const unitLiq = round2(unitario - rsNum);
  const qtdNum = parseDecimal(qtd) || 0;
  // Unitário 10× acima da tabela é quase sempre unidade trocada (preço do milheiro
  // digitado na unidade UN): o pedido saía com R$ 2.000/UN e um desconto gigante.
  const unidadeTrocada = acima && tabelaUn > 0 && preco! > tabelaUn * 10;
  const podeIncluir = !!item && item.preco > 0 && qtdNum > 0 && !unidadeTrocada;
  const descPctTxt = preco != null || desc.modo === "rs" ? (rsNum > 0 ? num(pctNum) : "") : desc.txt;
  const descRsTxt = preco != null || desc.modo === "pct" ? (rsNum > 0 ? num(rsNum) : "") : desc.txt;
  const precoMostrado = editandoPreco ? precoTxt : preco != null ? num(preco) : "";

  function zerarPreco() { setDesc({ modo: "rs", txt: "" }); setPreco(null); setPrecoTxt(""); }
  function escolher(p: PdvProduto | undefined) {
    if (!p || p.preco <= 0) return;
    setSel(p); setUn(0); setQtd("1"); zerarPreco();
    setBusca(`${p.codigo} — ${p.descricao}`); setMarcado(-1); setAberta(false);
    setTimeout(() => { qtdRef.current?.focus(); qtdRef.current?.select(); }, 0);
  }
  function limparEntrada() { setSel(null); setQtd("1"); setUn(0); setSaida(saidaPadrao); zerarPreco(); setBusca(""); setObsItem(""); setAlterando(null); }
  /** Alterar item (F4 do Horus): a linha volta para a inclusão com tudo o que tinha. */
  /** Desiste da alteração: o item fica na grade como estava. */
  function devolver() { setAlterando(null); }
  function alterar(l: Linha) {
    const f = l.produto.unidades[l.unidade]?.fator ?? 1;
    const q = parseDecimal(l.qtd) || 0;
    setAlterando(l);
    setSel(l.produto); setUn(l.unidade); setQtd(l.qtd); setSaida(l.saida); setObsItem(l.obs ?? "");
    setBusca(`${l.produto.codigo} — ${l.produto.descricao}`); setAberta(false); setMarcado(-1);
    setEditandoPreco(false); setPrecoTxt("");
    if (l.preco != null) { setPreco(round2(l.preco * f)); setDesc({ modo: "rs", txt: "" }); }
    else {
      setPreco(null);
      const txt = l.desc ?? "";
      // Desconto da linha inteira vira desconto por unidade (a inclusão trabalha por unidade).
      setDesc(l.descPct ? { modo: "pct", txt } : l.descPorUn || !txt || q <= 0 ? { modo: "rs", txt } : { modo: "rs", txt: num(round2((parseDecimal(txt) || 0) / q)) });
    }
    setTimeout(() => { qtdRef.current?.focus(); qtdRef.current?.select(); }, 0);
  }
  /** Esc durante a alteração: o item volta para a grade como estava. */
  function cancelarAlteracao() { devolver(); limparEntrada(); }
  /** Ao sair do Unitário: guarda o valor digitado (igual à tabela = volta a seguir a tabela). */
  function fixarPreco() {
    setEditandoPreco(false);
    const v = round2(parseDecimal(precoTxt) || 0);
    if (precoTxt.trim() === "" || v <= 0 || v === tabelaUn) { setPreco(null); return; }
    setPreco(v); setDesc({ modo: "rs", txt: "" });
  }
  function mudarDesc(modo: "pct" | "rs", txt: string) { setPreco(null); setPrecoTxt(""); setDesc({ modo, txt }); }
  function incluir() {
    if (!item || !podeIncluir) return;
    const desconto: Partial<Linha> = rsNum > 0 ? { desc: String(rsNum).replace(".", ","), descPct: false, descPorUn: true } : { desc: undefined, descPct: undefined, descPorUn: false };
    const novo: Partial<Linha> = { qtd, unidade: un, saida, ...desconto, preco: acima ? Math.round((preco! / fator) * 1e6) / 1e6 : undefined, obs: obsItem.trim() || undefined };
    // Alteração: troca a própria linha (não soma com outra igual).
    if (alterando) mudar(alterando.k, { produto: item, ...novo }); else adicionar(item, novo);
    setAlterando(null);
    limparEntrada();
    buscaRef.current?.focus();
  }
  const enterInclui = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); incluir(); } };
  // Ctrl+F3: consulta o produto escolhido (ou o último da grade).
  const paraConsultar = item ?? linhas[linhas.length - 1]?.produto ?? null;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "F3" || !e.ctrlKey || e.shiftKey || e.altKey || !paraConsultar) return;
      if (!buscaRef.current?.offsetParent || document.querySelector("[data-popup]")) return;
      e.preventDefault(); consultar(paraConsultar);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [paraConsultar, consultar, buscaRef]);
  const rotulo = "mb-1 block text-xs font-semibold text-muted-foreground";

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4 xl:grid-cols-[minmax(240px,3fr)_repeat(7,minmax(0,1fr))_auto]">
          <div className="relative col-span-2 md:col-span-4 xl:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="busca" className={rotulo}>{alterando ? "Alterando item (Esc desiste)" : "Produto (código ou nome)"}</label>
              {item && <button type="button" onClick={() => consultar(item)} className="mb-1 text-xs font-semibold text-primary hover:underline">Consultar produto <kbd className="font-normal opacity-70">Ctrl+F3</kbd></button>}
            </div>
            <input
              id="busca" ref={buscaRef} type="search" autoComplete="off" value={busca} placeholder="Clique para ver os produtos"
              role="combobox" aria-expanded={aberta} aria-controls="sugestoes" aria-activedescendant={aberta && atual >= 0 ? `sug-${atual}` : undefined}
              onClick={() => setAberta(true)} onBlur={() => setAberta(false)}
              onChange={(e) => { devolver(); setBusca(e.target.value); setSel(null); setMarcado(-1); setAberta(true); listaRef.current?.scrollTo({ top: 0 }); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); if (!aberta) setAberta(true); else marcar(Math.min(atual + 1, sugestoes.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); marcar(Math.max(atual - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); if (aberta) escolher(sugestoes[atual]); else if (sel) qtdRef.current?.focus(); }
                else if (e.key === "Escape") { if (aberta || busca || sel) e.nativeEvent.stopImmediatePropagation(); /* só limpa a busca: o pedido fica aberto */ cancelarAlteracao(); setAberta(false); }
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
          <label>
            <span className={rotulo}>Unitário</span>
            <input id="preco-unit" inputMode="decimal" value={precoMostrado} disabled={!sel} placeholder={num(tabelaUn)} aria-describedby="preco-unit-nota"
              onFocus={(e) => { setEditandoPreco(true); setPrecoTxt(num(preco ?? tabelaUn)); setTimeout(() => e.target.select(), 0); }}
              onChange={(e) => setPrecoTxt(limpaNum(e.target.value))} onBlur={fixarPreco}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); qtdRef.current?.focus(); } }}
              className={cn(CAMPO, "h-11 text-right", preco != null && "font-semibold", semPermissao && "border-red-600")} />
          </label>
          <label>
            <span className={rotulo}>Desc. unit. (%)</span>
            <input inputMode="decimal" value={descPctTxt} disabled={!sel || !podeDesconto} placeholder="0,00" onKeyDown={enterInclui}
              onChange={(e) => mudarDesc("pct", limpaNum(e.target.value))}
              className={cn(CAMPO, "h-11 text-right")} />
          </label>
          <label>
            <span className={rotulo}>Desc. unit. (R$)</span>
            <input inputMode="decimal" value={descRsTxt} disabled={!sel || !podeDesconto} placeholder="0,00" onKeyDown={enterInclui}
              onChange={(e) => mudarDesc("rs", limpaNum(e.target.value))}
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
                options={sel.unidades.map((u, i) => ({ value: String(i), label: u.sigla }))} onChange={(v) => { setUn(Number(v)); zerarPreco(); }} />
            ) : <p className="flex h-11 items-center rounded-lg bg-muted px-3 text-muted-foreground">{sel?.unidades[0].sigla ?? "—"}</p>}
          </div>
          <label>
            <span className={rotulo}>Quantidade</span>
            <input id="qtd" ref={qtdRef} inputMode="decimal" value={qtd} disabled={!sel} onFocus={(e) => e.target.select()} onKeyDown={enterInclui}
              onChange={(e) => setQtd(limpaNum(e.target.value))} className={cn(CAMPO, "h-11 text-right font-semibold")} />
          </label>
          <div>
            <span className={rotulo}>Saída</span>
            <SelectMenu value={saida} title="Saída" triggerClassName="h-11 w-full rounded-lg" options={SAIDAS} onChange={(v) => setSaida(v as PdvSaida)} />
          </div>
          <button type="button" disabled={!podeIncluir} onClick={incluir} className={cn(PRIMARIO, "col-span-2 h-11 px-5 md:col-span-1")}>{alterando ? "Salvar item" : "Incluir"}</button>
        </div>
        <p id="preco-unit-nota" className={cn("mt-2 text-xs", semPermissao || unidadeTrocada ? "text-danger" : "text-muted-foreground", preco == null && "sr-only")}>
          {unidadeTrocada ? `Unitário ${formatBRL(preco!)} por ${item?.unidades[un]?.sigla ?? "unidade"} é mais de 10 vezes a tabela (${formatBRL(tabelaUn)}). Confira a unidade: para o preço do milheiro, escolha a unidade do milheiro.`
            : semPermissao ? `Preço abaixo da tabela (${formatBRL(tabelaUn)}) é desconto, e o desconto não está liberado para você.`
            : preco != null ? `Unitário editado: ${formatBRL(preco)} (tabela ${formatBRL(tabelaUn)}). Trocar a tabela não muda este valor.${abaixo ? " A diferença entra como desconto." : ""}`
            : "Dá para digitar outro preço. Abaixo da tabela entra como desconto."}
        </p>
        {podeDesconto && rsNum > 0 && pctNum > 0 && preco == null && <p className="mt-2 text-xs text-muted-foreground">Desconto de {num(pctNum)}% por unidade ({formatBRL(rsNum)}); o limite do seu desconto vale para o pedido.</p>}
      </div>

      <div className="relative overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[640px] text-left text-sm xl:min-w-[1080px]">
          <thead>
            <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
              <th scope="col" className="w-3 py-2 pl-3" />
              <th scope="col" className="hidden px-2 py-2 font-semibold xl:table-cell">Código</th>
              <th scope="col" className="px-2 py-2 font-semibold">Descrição</th>
              <th scope="col" className="px-2 py-2 font-semibold">UN</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Quantidade</th>
              <th scope="col" className="px-2 py-2 font-semibold">Saída</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Valor unitário</th>
              <th scope="col" className="hidden px-2 py-2 text-right font-semibold xl:table-cell">Total produtos</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Total desc.</th>
              <th scope="col" className="hidden px-2 py-2 text-right font-semibold xl:table-cell">Vlr unit. líq.</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Total líquido</th>
              <th scope="col" className="w-32 px-1 py-2"><span className="sr-only">Ações</span></th>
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
              <tbody key={l.k} className={cn("border-b border-border last:border-0", alterando?.k === l.k && "bg-amber-50 dark:bg-amber-500/10")}>
                <tr>
                  <td className="py-1.5 pl-3"><span title={SAIDAS.find((x) => x.value === l.saida)?.label} className={cn("block h-2.5 w-2.5 rounded-full", COR_SAIDA[l.saida])} /></td>
                  <td className="hidden whitespace-nowrap px-2 py-1.5 text-muted-foreground xl:table-cell">{p.codigo}</td>
                  <th scope="row" className="px-2 py-1.5 font-semibold">{p.descricao}
                    {l.obs && <span className="block text-xs font-normal italic text-foreground">Obs.: {l.obs}</span>}
                    <span className={cn("block text-xs font-normal", passaDoEstoque(l) ? "text-amber-800 dark:text-amber-200" : "text-muted-foreground")}>
                      Estoque {p.estoque == null ? "–" : `${semPontos(p.estoque)} ${p.unidades[0].sigla}`}
                    </span>
                  </th>
                  <td className="px-2 py-1.5">
                    {p.unidades.length > 1 ? (
                      <SelectMenu value={String(l.unidade)} title={`Unidade de ${p.descricao}`} triggerClassName="h-9 rounded-lg"
                        options={p.unidades.map((u, i) => ({ value: String(i), label: u.sigla }))} onChange={(v) => mudar(l.k, { unidade: Number(v) })} />
                    ) : <span className="text-muted-foreground">{p.unidades[0].sigla}</span>}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <input data-qtd={p.id} inputMode="decimal" aria-label={`Quantidade de ${p.descricao}`} value={l.qtd}
                      onFocus={(e) => e.target.select()} onChange={(e) => mudar(l.k, { qtd: limpaNum(e.target.value) })}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscaRef.current?.focus(); } }}
                      className={cn(CAMPO, "h-9 w-20 text-right font-semibold")} />
                  </td>
                  <td className="px-2 py-1.5">
                    <SelectMenu value={l.saida} triggerClassName="h-9 w-40 rounded-lg" title={`Saída de ${p.descricao}`}
                      options={SAIDAS} onChange={(v) => mudar(l.k, { saida: v as PdvSaida })} />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{num(unit)}
                    {l.preco != null && <span className="block text-xs text-muted-foreground">tabela {num(round2(p.preco * fatorDe(l) * (1 - (p.descontoPct ?? 0) / 100)))}</span>}
                  </td>
                  <td className="hidden whitespace-nowrap px-2 py-1.5 text-right tabular-nums xl:table-cell">{num(total)}</td>
                  <td className="px-2 py-1.5 text-right">
                    {podeDesconto ? (
                      <input inputMode="decimal" aria-label={`Desconto em R$ de ${p.descricao}`} placeholder="0,00"
                        value={l.descPorUn || l.descPct ? num(desc) : l.desc ?? ""}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => mudar(l.k, { desc: limpaNum(e.target.value) || undefined, descPct: false, descPorUn: false })}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); buscaRef.current?.focus(); } }}
                        className={cn(CAMPO, "h-9 w-24 text-right tabular-nums")} />
                    ) : <span className="tabular-nums text-muted-foreground">{num(desc)}</span>}
                  </td>
                  <td className="hidden whitespace-nowrap px-2 py-1.5 text-right tabular-nums xl:table-cell">{num(q > 0 ? liq / q : unit)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{num(liq)}</td>
                  <td className="px-1 py-1.5">
                    <div className="flex justify-end">
                      <button type="button" title="Alterar item (preço, desconto, observação)" aria-label={`Alterar ${p.descricao}`} onClick={() => alterar(l)} className={cn(BOTAO, "w-10 px-0 text-muted-foreground hover:bg-muted")}><Pencil aria-hidden className="h-4 w-4" /></button>
                      <button type="button" title="Consultar produto" aria-label={`Consultar ${p.descricao}`} onClick={() => consultar(p)} className={cn(BOTAO, "w-10 px-0 text-muted-foreground hover:bg-muted")}><PackageSearch aria-hidden className="h-4 w-4" /></button>
                      <button type="button" aria-label={`Tirar ${p.descricao} do pedido`} onClick={() => { remover(l.k); buscaRef.current?.focus(); }} className={cn(BOTAO, "w-11 px-0 text-xl text-muted-foreground hover:bg-muted")}>×</button>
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
  const caixaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!caixaRef.current?.contains(e.target as Node)) { setAberto(false); setQ(""); } };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);
  if (novo) return (
    <Popup titulo="Novo cliente" fechar={() => setNovo(false)} largura="max-w-3xl">
      <NovoCliente nomeInicial={q.trim()} terminalId={dados.terminal.id} cancelar={() => setNovo(false)}
        aoCriar={async (c) => { await aoCriar(c); setNovo(false); escolher(c.id); setAviso(c.aviso ?? ""); }} />
    </Popup>
  );
  if (!aberto) return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">Cliente</p>
      <button id="trocar-cliente" type="button" onClick={() => setAberto(true)} aria-label={`Cliente: ${atual?.nome ?? "Consumidor final"}. Trocar`}
        className="flex h-12 w-full items-center justify-between gap-3 rounded-lg border border-input bg-background px-3 text-left text-base hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate">{atual?.nome ?? "Consumidor final"}</span>
        <span className="shrink-0 text-sm font-semibold text-blue-700 dark:text-blue-300">Trocar</span>
      </button>
      {aviso && <p role="status" className="text-sm text-muted-foreground">{aviso}</p>}
    </div>
  );
  return (
    <div ref={caixaRef} className="relative space-y-1.5">
      <EscClose onClose={() => { setAberto(false); setQ(""); }} />
      {/* Mesma altura do estado fechado (p + botão h-12): abrir não mexe na tela. */}
      <label className="block space-y-1.5">
        <span className="block text-sm font-semibold">Cliente</span>
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, fantasia ou CPF/CNPJ" className={cn(CAMPO, "block h-12")} />
      </label>
      {/* Por cima da tela: a lista não estica o cabeçalho do pedido. */}
      <div onMouseDown={(e) => e.preventDefault()}
        className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
        <ul className="max-h-72 divide-y divide-border overflow-y-auto">
          {lista.map((c) => (
            <li key={c.id}><button type="button" onClick={() => escolher(c.id)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted">
              <span>{c.nome}</span>{c.doc && <span className="whitespace-nowrap text-sm text-muted-foreground">final {c.doc}</span>}
            </button></li>
          ))}
          {q.trim() && lista.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">Nenhum cliente encontrado.</li>}
          {!q.trim() && dados.clientes.length > 51 && <li className="px-3 py-2 text-xs text-muted-foreground">{dados.clientes.length - 1} clientes. Digite para achar os outros.</li>}
          <li><button type="button" onClick={() => escolher(CONSUMIDOR_FINAL_ID)} className="min-h-11 w-full px-3 py-2 text-left font-semibold hover:bg-muted">Consumidor final</button></li>
        </ul>
        {dados.podeCadastrar && (
          <div className="border-t border-border p-2">
            <button type="button" className={cn(SECUNDARIO, "w-full")} onClick={() => setNovo(true)}>Cadastrar cliente novo</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Orçamento salvo: imprimir, PDF A4 ou encaminhar pelo WhatsApp — o vendedor escolhe. */
function OrcamentoSalvo({ orc, fechar }: { orc: PdvOrcamentoLocal; fechar: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <Popup titulo={`Orçamento ${orc.numero} salvo`} descricao={`${orc.clienteNome} · ${formatBRL(orc.total)}. Como quer enviar?`} fechar={fechar}>
      <div className="grid gap-2 sm:grid-cols-3">
        <button type="button" autoFocus onClick={() => { void imprimir(orc.print); fechar(); }} className={cn(SECUNDARIO, "min-h-12")}>Imprimir</button>
        <button type="button" onClick={() => { printPedidoA4(orc.print); fechar(); }} className={cn(SECUNDARIO, "min-h-12")}>PDF A4</button>
        <button type="button" disabled={enviando} onClick={async () => { setEnviando(true); const m = await pdfPeloWhatsApp(orc.print); setEnviando(false); if (m) setMsg(m); else fechar(); }} className={cn(BOTAO_WHATSAPP, "min-h-12")}>
          <WhatsAppIcone className="h-5 w-5" />{enviando ? "Gerando PDF…" : "WhatsApp"}
        </button>
      </div>
      {msg && <p role="status" className="text-sm text-muted-foreground">{msg}</p>}
      <div className="flex justify-end"><button type="button" onClick={fechar} className={SECUNDARIO}>Agora não</button></div>
    </Popup>
  );
}

/**
 * PDF A4 do pedido/orçamento pelo WhatsApp: no celular anexa direto (compartilhar);
 * no computador baixa o PDF e abre o WhatsApp na conversa do cliente para anexar.
 */
async function pdfPeloWhatsApp(p: PedidoPrintData): Promise<string> {
  try { return await enviarPedidoWhatsAppPDF(p); }
  catch (e) { return e instanceof Error ? `Não consegui gerar o PDF: ${e.message}` : "Não consegui gerar o PDF."; }
}

async function imprimir(p: PedidoPrintData) {
  try { await printEscPosUSB(buildPedidoEscPos(p, 48)); }
  catch { try { printPedidoTermicaDialog(p); } catch { /* "Imprimir de novo" continua na tela */ } }
}

/** 5596991234567 → (96) 99123-4567; outros países ficam com +DDI. */
function formatarFone(t: string) {
  const d = t.replace(/\D/g, "");
  if (!d) return "";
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
  const faturado = pedido.envio.prazo && pedido.envio.faturar !== false; // "Não" = foi para o caixa faturar
  const [enviandoPdf, setEnviandoPdf] = useState(false);
  const [erroPdf, setErroPdf] = useState("");
  return (
    <Centro>
      <div className="w-full max-w-lg space-y-5 rounded-xl border border-border bg-card p-6 sm:p-8">
        <h2 className={cn("text-2xl font-bold", pedido.situacao === "ERRO" && "text-danger")}>{pedido.situacao === "ERRO" ? "Pedido não aceito pelo ERP" : rec ? "Venda recebida" : faturado ? (enviado ? "Pedido faturado" : "Pedido salvo neste aparelho") : enviado || naRede ? "Pedido enviado ao caixa" : "Pedido salvo neste aparelho"}</h2>
        {troco > 0 && <p className="flex items-center justify-between rounded-lg bg-green-100 px-4 py-3 text-lg font-semibold text-green-800 dark:bg-green-500/20 dark:text-green-200"><span>Troco</span><span className="text-3xl tabular-nums">{formatBRL(troco)}</span></p>}
        <dl className="flex flex-wrap justify-between gap-4 border-y border-border py-4">
          <div><dt className="text-sm text-muted-foreground">Pedido</dt><dd className="text-2xl font-bold">{pedido.envio.numero}</dd></div>
          {pedido.numeroErp && <div><dt className="text-sm text-muted-foreground">No ERP</dt><dd className="text-2xl font-bold">{pedido.numeroErp}</dd></div>}
          <div><dt className="text-sm text-muted-foreground">Total</dt><dd className="text-2xl font-bold tabular-nums">{formatBRL(pedido.total)}</dd></div>
        </dl>
        {pedido.aviso && !pedido.erro && <p role="alert" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{pedido.aviso}</p>}
        <p aria-live="polite" className={pedido.erro ? "rounded-lg bg-red-100 p-3 font-medium text-red-800 dark:bg-red-500/20 dark:text-red-200" : "text-muted-foreground"}>
          {pedido.erro ?? pedido.conferir ?? (faturado ? (enviado
            ? "Título no Contas a Receber. Os itens estão em Expedição, Itens pendentes."
            : "Vai para o ERP sozinho quando a internet voltar: lá nasce o título e os itens vão para a expedição.") : rec ? (enviado ? "Estoque e caixa já registrados no ERP." : "Salva neste aparelho. O estoque e o caixa são registrados no ERP quando a internet voltar.") : enviado ? "Já está na fila do caixa para receber o pagamento." : naRede ? "Já aparece nos caixas pela rede da loja. Vai para o ERP sozinho quando a internet voltar." : "Vai para o ERP sozinho quando a internet voltar. O comprovante sai com este número.")}
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" autoFocus onClick={nova} className={cn(PRIMARIO, "min-h-12 flex-1")}>Novo pedido</button>
          <button type="button" onClick={() => imprimir(pedido.print)} className={cn(SECUNDARIO, "min-h-12")}>Imprimir de novo</button>
          <button type="button" disabled={enviandoPdf} onClick={async () => { setEnviandoPdf(true); setErroPdf(await pdfPeloWhatsApp(pedido.print)); setEnviandoPdf(false); }} className={cn(BOTAO_WHATSAPP, "min-h-12")}>
            <WhatsAppIcone className="h-5 w-5" />{enviandoPdf ? "Gerando PDF…" : "Encaminhar PDF pelo WhatsApp"}
          </button>
          {rec && emiteNoFiscal(rec.documentoFiscal) && enviado && pedido.idErp && pedido.numeroErp && (
            <a href={linkEmitirNota(pedido.idErp, pedido.numeroErp)} target="_blank" rel="noreferrer" className={cn(SECUNDARIO, "min-h-12 inline-flex items-center")}>
              Emitir NF-e no Fiscal
            </a>
          )}
        </div>
        {erroPdf && <p role="alert" className="text-sm text-danger">{erroPdf}</p>}
      </div>
    </Centro>
  );
}

/** Tela padrão do Pedido de venda: os últimos pedidos; "Incluir" abre a tela do pedido. */
function ListaDePedidos({ incluir, orcamentos, abrirOrcamento, excluirOrcamento, ...p }: {
  incluir: () => void; pedidos: PdvPedidoLocal[]; recebimentos: PdvRecebimentoLocal[]; clientesNovos: number; tentar: () => Promise<void>; excluir: (p: PdvPedidoLocal) => Promise<void>;
  orcamentos: PdvOrcamentoLocal[]; abrirOrcamento: (o: PdvOrcamentoLocal) => void; excluirOrcamento: (o: PdvOrcamentoLocal) => Promise<void>;
  /** Status no ERP (id do pedido → em aberto/faturado/cancelado), do último histórico. */
  statusErp: Record<string, StatusPdv>;
}) {
  // Orçamentos ficam junto dos pedidos deste aparelho ("orcamentos" é valor antigo guardado).
  const [ver, setVer] = usePersistedState<"aparelho" | "loja" | "orcamentos">("pdv.pedidos.ver", "aparelho");
  const daLoja = ver === "loja";
  useEffect(() => {
    const buscar = () => { flushSync(() => setVer("aparelho")); const el = document.getElementById("buscar-pedido") as HTMLInputElement | null; el?.focus(); el?.select(); };
    window.addEventListener("pdv-buscar-pedido", buscar);
    return () => window.removeEventListener("pdv-buscar-pedido", buscar);
  }, [setVer]);
  return (
    <div className="flex-1">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
      <h2 className="text-2xl font-bold">Pedidos de venda</h2>
      <div role="group" aria-label="Quais pedidos" className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={!daLoja} onClick={() => setVer("aparelho")} className={cn(opcao(!daLoja), "px-4")}>Deste aparelho</button>
        <button type="button" aria-pressed={daLoja} onClick={() => setVer("loja")} className={cn(opcao(daLoja), "px-4")}>Da loja no dia</button>
        <span className="mx-2 hidden h-6 w-px bg-border sm:block" />
        <button type="button" autoFocus onClick={incluir} className={cn(PRIMARIO, "gap-2 px-5")}><Plus aria-hidden className="h-4 w-4" />Incluir pedido<kbd className="ml-1 hidden text-xs font-normal opacity-80 lg:inline">F2</kbd></button>
      </div>
      </div>
      {daLoja ? <PedidosDoDia noPrograma /> : <PedidosDoAparelho {...p} orcamentos={orcamentos} abrirOrcamento={abrirOrcamento} excluirOrcamento={excluirOrcamento} />}
    </div>
  );
}

function PedidosDoAparelho({ pedidos, recebimentos, clientesNovos, tentar, excluir, orcamentos, abrirOrcamento, excluirOrcamento, statusErp }: {
  pedidos: PdvPedidoLocal[]; recebimentos: PdvRecebimentoLocal[]; clientesNovos: number; tentar: () => Promise<void>; excluir: (p: PdvPedidoLocal) => Promise<void>;
  orcamentos: PdvOrcamentoLocal[]; abrirOrcamento: (o: PdvOrcamentoLocal) => void; excluirOrcamento: (o: PdvOrcamentoLocal) => Promise<void>;
  statusErp: Record<string, StatusPdv>;
}) {
  // Ainda no aparelho (não chegou ao ERP) conta como em aberto; recebido aqui, como faturado.
  const statusDe = (p: PdvPedidoLocal): StatusPdv => (p.idErp && statusErp[p.idErp]) || (p.envio.recebimento ? "FATURADO" : "ABERTO");
  const [indo, setIndo] = useState(false);
  const [excluindoOrc, setExcluindoOrc] = useState<PdvOrcamentoLocal | null>(null);
  const [erroEnvio, setErroEnvio] = useState("");
  const hoje = diaSP(new Date());
  // Pedidos e orçamentos (os que ainda não viraram pedido) numa lista só, do mais novo.
  const [busca, setBusca] = useState("");
  const termos = semAcento(busca).split(/\s+/).filter(Boolean);
  const acha = (...txt: (string | null | undefined)[]) => { const t = semAcento(txt.filter(Boolean).join(" ")); return termos.every((x) => t.includes(x)); };
  const linhas = [
    ...pedidos.filter((p) => acha(p.envio.numero, p.numeroErp, p.clienteNome)).map((p) => ({ tipo: "pedido" as const, em: p.envio.vendidoEm, p })),
    ...orcamentos.filter((o) => !o.convertidoEm && acha(o.numero, o.clienteNome)).map((o) => ({ tipo: "orcamento" as const, em: o.criadoEm, o })),
  ].sort((a, b) => b.em.localeCompare(a.em));
  const [detalhe, setDetalhe] = useState<PdvPedidoLocal | null>(null);
  const faltam = recebimentos.filter((r) => r.situacao !== "ENVIADO").length;
  const pendentes = pedidos.filter((p) => p.situacao !== "ENVIADO").length + faltam + clientesNovos;
  const recebidoHoje = resumoDoDia(pedidos, diaSP(new Date()), (iso) => diaSP(new Date(iso)), recebimentos);
  return (
    <div className="w-full space-y-5 p-4 pt-2 sm:p-6 sm:pt-2">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-muted-foreground">{pendentes === 0 ? "Pedidos deste aparelho (7 dias) e orçamentos da loja. Tudo enviado ao ERP." : pendentes === 1 ? "1 para enviar ao ERP. " : `${pendentes} para enviar ao ERP. `}{pendentes === 0 ? "" : `${clientesNovos > 0 ? `${clientesNovos === 1 ? "Inclui 1 cliente novo" : `Inclui ${clientesNovos} clientes novos`}. ` : ""}Não limpe os dados do navegador antes do envio.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative">
            <span className="sr-only">Buscar pedido</span>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input id="buscar-pedido" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off"
              onKeyDown={(e) => { if (e.key === "Escape" && busca) { e.nativeEvent.stopImmediatePropagation(); setBusca(""); } }}
              placeholder="Buscar nº ou cliente (F7)" className={cn(CAMPO, "block h-10 w-72 pl-9 text-sm")} />
          </label>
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
      {erroEnvio && <p role="alert" className="text-sm text-danger">{erroEnvio}</p>}
      {linhas.length === 0 && <p className="text-muted-foreground">{termos.length ? `Nada encontrado para "${busca.trim()}" (pedidos deste aparelho dos últimos 7 dias e orçamentos da loja dos últimos 60).` : "Nenhum pedido neste aparelho ainda."}</p>}
      {linhas.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-xs text-muted-foreground">
                <th scope="col" className="w-8 px-3 py-2"><span className="sr-only">Status</span></th>
                <th scope="col" className="px-3 py-2 font-semibold">Pedido</th>
                <th scope="col" className="px-3 py-2 font-semibold">Emissão</th>
                <th scope="col" className="px-3 py-2 font-semibold">Cliente</th>
                <th scope="col" className="px-3 py-2 font-semibold">Pagamento</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Total</th>
                <th scope="col" className="px-3 py-2 font-semibold">Situação</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {linhas.map((l) => l.tipo === "orcamento" ? (
                <LinhaOrcamento key={l.o.chave} o={l.o} vencido={l.o.validoAte < hoje} abrir={abrirOrcamento} excluir={() => setExcluindoOrc(l.o)} erro={setErroEnvio} />
              ) : ((p) => (
                <tr key={p.chave} className="cursor-pointer align-top hover:bg-muted/40" onClick={() => setDetalhe(p)}>
                  <td className="px-3 py-2.5"><Bolinha status={statusDe(p)} /></td>
                  <th scope="row" className="whitespace-nowrap px-3 py-2 font-bold">{p.envio.numero}{p.numeroErp && <span className="block text-xs font-normal text-muted-foreground">{p.numeroErp}</span>}</th>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">{hora(p.envio.vendidoEm)}</td>
                  <td className="px-3 py-2">{p.clienteNome}{(p.erro || p.conferir || p.aviso) && <span className="block text-xs text-muted-foreground">{p.erro ?? p.conferir ?? p.aviso}</span>}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {p.envio.prazo ? "A prazo" : p.envio.recebimento ? [...(p.envio.credito > 0 ? [FORMA_CREDITO] : []), ...p.envio.recebimento.pagamentos.map((x) => x.forma)].join(" + ") : "No caixa"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(p.total)}</td>
                  <td className="px-3 py-2">
                    <span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold",
                      p.conferir ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" :
                      p.situacao === "ENVIADO" ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" :
                      p.situacao === "ERRO" ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200" :
                      "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100")}>
                      {p.conferir ? "Conferir no caixa" : p.situacao === "ENVIADO" ? "Enviado" : p.situacao === "ERRO" ? "Não aceito" : "Para enviar"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3 text-sm")} onClick={() => imprimir(p.print)}>Imprimir</button>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<button type="button" aria-label={`Mais ações do pedido ${p.envio.numero}`} className={cn(SECUNDARIO, "ml-2 min-h-9 w-9 px-0 align-middle")}><MoreHorizontal className="h-4 w-4" /></button>} />
                      <DropdownMenuContent align="end"><MenuEnviar print={p.print} erro={setErroEnvio} /></DropdownMenuContent>
                    </DropdownMenu>
                    {/* Venda com dinheiro já recebido não pode ser apagada do aparelho. */}
                    {p.situacao === "ERRO" && !p.envio.recebimento && (
                      <button type="button" className={cn(SECUNDARIO, "ml-2 min-h-9 px-3 text-sm text-danger")}
                        onClick={() => { if (confirm(`Excluir o pedido ${p.envio.numero}? Ele não foi para o ERP e não dá para recuperar.`)) void excluir(p); }}>
                        Excluir
                      </button>
                    )}
                  </td>
                </tr>
              ))(l.p))}
            </tbody>
          </table>
        </div>
      )}
      {excluindoOrc && (
        <Popup titulo={`Excluir o orçamento ${excluindoOrc.numero}?`} fechar={() => setExcluindoOrc(null)}>
          <p>Ele sai da lista de todos os aparelhos da loja e não dá para recuperar.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={SECUNDARIO} onClick={() => setExcluindoOrc(null)}>Cancelar</button>
            <button type="button" className={cn(SECUNDARIO, "text-danger")} onClick={() => { const o = excluindoOrc; setExcluindoOrc(null); void excluirOrcamento(o); }}>Excluir</button>
          </div>
        </Popup>
      )}
      {linhas.some((l) => l.tipo === "pedido") && <LegendaStatus />}
      {detalhe && <DetalhePedido pedido={detalhe} status={statusDe(detalhe)} fechar={() => setDetalhe(null)} />}
    </div>
  );
}

/** Itens de envio do menu ⋯ (pedido e orçamento). */
function MenuEnviar({ print, erro }: { print: PedidoPrintData; erro: (m: string) => void }) {
  return (
    <>
      <DropdownMenuItem onClick={async () => { erro(""); erro(await pdfPeloWhatsApp(print)); }}><WhatsAppIcone className="mr-2 text-[#25D366]" />Encaminhar PDF pelo WhatsApp</DropdownMenuItem>
      <DropdownMenuItem onClick={() => enviarPedidoWhatsApp(print)}><WhatsAppIcone className="mr-2 text-[#25D366]" />Enviar texto pelo WhatsApp</DropdownMenuItem>
      <DropdownMenuItem onClick={() => printPedidoA4(print)}><FileText className="mr-2 h-4 w-4" />PDF (salvar ou imprimir A4)</DropdownMenuItem>
    </>
  );
}

/** Orçamento na lista do aparelho: mesma linha dos pedidos, situação "Orçamento". */
function LinhaOrcamento({ o, vencido, abrir, excluir, erro }: { o: PdvOrcamentoLocal; vencido: boolean; abrir: (o: PdvOrcamentoLocal) => void; excluir: () => void; erro: (m: string) => void }) {
  const validade = new Date(`${o.validoAte}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return (
    <tr className="cursor-pointer align-top hover:bg-muted/40" onClick={() => abrir(o)} title="Abrir o orçamento">
      <td className="px-3 py-2.5"><span aria-hidden className="inline-block h-3 w-3 rounded-full bg-violet-500 ring-1 ring-black/10" /></td>
      <th scope="row" className="whitespace-nowrap px-3 py-2 font-bold">{o.numero}<span className="block text-xs font-normal text-muted-foreground">Orçamento{o.criadoPor ? ` · ${o.criadoPor.split(" ")[0]}` : ""}</span></th>
      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">{hora(o.criadoEm)}</td>
      <td className="px-3 py-2">{o.clienteNome}</td>
      <td className="px-3 py-2 text-muted-foreground">{vencido ? `Venceu em ${validade}` : `Válido até ${validade}`}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(o.total)}</td>
      <td className="px-3 py-2">
        <span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold",
          vencido ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-100")}>
          {vencido ? "Orçamento vencido" : "Orçamento"}
        </span>
      </td>
      <td className="whitespace-nowrap px-3 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={cn(PRIMARIO, "min-h-9 px-3 text-sm")} onClick={() => abrir(o)}>Virar pedido</button>
          <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3 text-sm")} onClick={() => void imprimir(o.print)}>Imprimir</button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" aria-label={`Mais ações do orçamento ${o.numero}`} className={cn(SECUNDARIO, "min-h-9 w-9 px-0")}><MoreHorizontal className="h-4 w-4" /></button>} />
            <DropdownMenuContent align="end">
              <MenuEnviar print={o.print} erro={erro} />
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={excluir}><Trash2 className="mr-2 h-4 w-4" />Excluir</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </tr>
  );
}

/** Detalhes do pedido com o que o aparelho guardou (abre sem internet). */
function DetalhePedido({ pedido: p, status, fechar }: { pedido: PdvPedidoLocal; status: StatusPdv; fechar: () => void }) {
  const pr = p.print, rec = p.envio.recebimento;
  const [aviso, setAviso] = useState("");
  const [indo, setIndo] = useState(false);
  async function alterar() {
    if (status !== "ABERTO") { setAviso(SO_EM_ABERTO); return; }
    if (!p.idErp) { setAviso("Este pedido ainda não chegou ao ERP. Envie primeiro (com internet) e depois altere."); return; }
    setIndo(true);
    const msg = await alterarPedidoErp(p.idErp).finally(() => setIndo(false));
    if (msg) setAviso(msg); else fechar();
  }
  const pagamento = p.envio.prazo ? `A prazo${pr.condicaoPagamento ? ` (${pr.condicaoPagamento})` : ""}` : rec
    ? [...(p.envio.credito > 0 ? [`${FORMA_CREDITO} ${formatBRL(p.envio.credito)}`] : []), ...rec.pagamentos.map((x) => `${x.forma} ${formatBRL(x.valor)}`)].join(" + ")
    : `No caixa${pr.condicaoPagamento ? ` · intenção: ${pr.condicaoPagamento}${pr.formaPagamento ? `, ${pr.formaPagamento}` : ""}` : ""}`;
  return (
    <Popup titulo={`Pedido ${p.envio.numero}${p.numeroErp ? ` · ${p.numeroErp}` : ""}`} descricao={`${p.clienteNome} · ${hora(p.envio.vendidoEm)}`} largura="max-w-3xl" fechar={fechar}>
      <div className="space-y-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-muted-foreground">Pagamento</dt><dd className="font-semibold">{pagamento}</dd></div>
          <div><dt className="text-muted-foreground">Vendedor</dt><dd className="font-semibold">{pr.vendedor ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">Status</dt><dd className="flex items-center gap-2 font-semibold"><Bolinha status={status} />{status === "ABERTO" ? "Pedido em aberto" : status === "FATURADO" ? "Pedido faturado" : "Pedido cancelado"}</dd></div>
          <div><dt className="text-muted-foreground">Situação</dt><dd className="font-semibold">{p.conferir ? "Conferir no caixa" : p.situacao === "ENVIADO" ? "Enviado ao ERP" : p.situacao === "ERRO" ? "Não aceito pelo ERP" : "Para enviar"}</dd></div>
          {pr.cliente.cpfCnpj && <div><dt className="text-muted-foreground">CPF/CNPJ na nota</dt><dd className="font-semibold">{pr.cliente.cpfCnpj}</dd></div>}
        </dl>
        {(p.erro || p.aviso) && <p className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{p.erro ?? p.aviso}</p>}
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr>
              <th className="px-3 py-2 font-semibold">Produto</th><th className="px-3 py-2 text-right font-semibold">Qtd</th>
              <th className="px-3 py-2 text-right font-semibold">Unitário</th><th className="px-3 py-2 text-right font-semibold">Desconto</th><th className="px-3 py-2 text-right font-semibold">Total</th>
            </tr></thead>
            <tbody className="divide-y divide-border">
              {pr.itens.map((i, k) => (
                <tr key={k}>
                  <td className="px-3 py-2">{i.codigo && <span className="mr-1 text-muted-foreground">{i.codigo}</span>}{i.descricao}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{i.quantidade.toLocaleString("pt-BR")} {i.un}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatBRL(i.precoUnitario)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{i.valorDesconto ? formatBRL(i.valorDesconto) : "—"}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(i.valorTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Produtos</dt><dd className="tabular-nums">{formatBRL(pr.valorProdutos)}</dd></div>
          {pr.valorFrete > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Frete</dt><dd className="tabular-nums">{formatBRL(pr.valorFrete)}</dd></div>}
          <div className="flex justify-between border-t border-border pt-1 text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{formatBRL(p.total)}</dd></div>
        </dl>
        {pr.observacoes && <div className="text-sm"><p className="text-muted-foreground">Observações e entrega</p><p className="whitespace-pre-line">{pr.observacoes}</p></div>}
        <div className="flex justify-end gap-2">
          <button type="button" className={SECUNDARIO} onClick={() => void imprimir(pr)}>Imprimir</button>
          <button type="button" className={SECUNDARIO} disabled={indo} onClick={() => void alterar()}><Pencil aria-hidden className="mr-2 h-4 w-4" />{indo ? "Abrindo…" : "Alterar pedido"}</button>
          <button type="button" className={PRIMARIO} onClick={fechar}>Fechar</button>
        </div>
      </div>
      {aviso && (
        <Popup titulo="Atenção" fechar={() => setAviso("")}>
          <p>{aviso}</p>
          <div className="mt-4 flex justify-end"><button type="button" autoFocus className={PRIMARIO} onClick={() => setAviso("")}>OK</button></div>
        </Popup>
      )}
    </Popup>
  );
}
