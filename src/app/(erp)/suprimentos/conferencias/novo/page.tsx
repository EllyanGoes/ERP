"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EtapaLayout, EtapaSecao, EtapaRodapeAcoes } from "@/components/compras/etapa/EtapaUI";
import SelectMenu from "@/components/shared/SelectMenu";
import { decimalToNumber, formatBRL } from "@/lib/utils";
import { useTabTitle, useTabsContext } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { useCreateFlow } from "@/components/shared/useCreateFlow";
import { Link2, X, Plus, Trash2, Search, ExternalLink, AlertTriangle, FileText, ChevronRight, FileUp } from "lucide-react";
import InfoHint from "@/components/shared/InfoHint";
import { cn } from "@/lib/utils";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import PrecoPedidoDialog, { type PrecoPergunta } from "@/components/suprimentos/PrecoPedidoDialog";
import ModoToggle from "@/components/suprimentos/ModoToggle";
import DuplicatasTab from "@/components/suprimentos/DuplicatasTab";
import NaturezaCombobox, { type NaturezaOpt } from "@/components/financeiro/NaturezaCombobox";
import { previewDuplicatasDE, type CondicaoFull, type ParcelaCustomRow } from "@/lib/duplicatas-preview";

/** Rótulo de campo no padrão das telas de etapa da compra (EtapaCampo). */
const ROTULO = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

const UF_LIST = [
  "AC","AL","AM","AP","BA","CE","DF","ES","GO","MA","MG","MS","MT",
  "PA","PB","PE","PI","PR","RJ","RN","RO","RR","RS","SC","SE","SP","TO",
];

type Fornecedor = {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cpfCnpj: string | null;
};

// Resposta de /api/suprimentos/conferencias/importar-xml (NF-e parseada + matches)
type NfeImportItem = {
  nItem: number;
  cProd: string;
  cEAN: string | null;
  xProd: string;
  ncm: string | null;
  cfop: string | null;
  uCom: string;
  qCom: number;
  vUnCom: number;
  vProd: number;
  vDesc: number;
  vIPI: number;
  vICMS: number;
  match: { itemId: string; codigo: string; descricao: string; unidadeMedida: string; confianca: string } | null;
};
type NfeImportData = {
  chave: string | null;
  numero: string;
  serie: string;
  emissao: string | null;
  emitente: { cnpj: string; nome: string; fantasia: string | null; ie: string | null; uf: string | null };
  fornecedor: { id: string; razaoSocial: string; nomeFantasia: string | null } | null;
  itens: NfeImportItem[];
  totais: { vProd: number; vFrete: number; vSeg: number; vDesc: number; vOutro: number; vIPI: number; vICMS: number; vNF: number };
  duplicatas: { numero: string | null; vencimento: string | null; valor: number }[];
};

type Produto = {
  id: string;
  codigo: string;
  descricao: string;
  unidadeMedida: string;
};

type LocalEstoque = {
  id: string;
  nome: string;
};

type PedidoOption = {
  id: string;
  numero: string; // = número da compra (PC-0430, ou PC-0430/2)
  valorTotal?: unknown;
  // Financeiro do pedido (prévia de duplicatas)
  condicaoPagamentoId?: string | null;
  condicoesPagamento?: string | null;
  frete?: unknown;
  seguro?: unknown;
  despesas?: unknown;
  vrDesconto?: unknown;
  intragrupo?: boolean | null;
  fornecedor: { id: string; razaoSocial: string; nomeFantasia: string | null };
  itens: Array<{
    id: string;
    quantidade: unknown;
    precoUnitario?: unknown;
    valorTotal?: unknown;
    unidadeId?: string | null;
    item: { id: string; codigo: string; descricao: string; unidadeMedida: string };
  }>;
};

// Unidade de compra do item (base + alternativas). unidadeId "" = unidade base
// (principal); fator converte a qtd comprada para a base e divide o preço.
type UnidadeItemOpt = { unidadeId: string; sigla: string; fator: number; base: boolean };
type ItemUnidadeApi = { unidadeId: string; isPrincipal: boolean; fatorConversao: unknown; unidade: { sigla: string } };

function buildUnidadesDoItem(rows: ItemUnidadeApi[], fallbackSigla: string): UnidadeItemOpt[] {
  const principal = rows.find((r) => r.isPrincipal);
  const base: UnidadeItemOpt = { unidadeId: "", sigla: principal?.unidade.sigla ?? fallbackSigla, fator: 1, base: true };
  const alt = rows
    .filter((r) => !r.isPrincipal && r.fatorConversao != null)
    .map((r) => ({ unidadeId: r.unidadeId, sigla: r.unidade.sigla, fator: parseFloat(String(r.fatorConversao)), base: false }));
  return [base, ...alt];
}

// Pedido de Compra compatível sugerido pelo endpoint /match (anti-duplicidade).
type MatchResult = {
  id: string;
  numero: string;
  status: string;
  fornecedor: { id: string; razaoSocial: string; nomeFantasia: string | null };
  necessidadeNumero: string | null;
  cotacaoNumero: string | null;
  matchCount: number;
  totalItens: number;
  itens: PedidoOption["itens"];
};

type ItemRow = {
  _key: string;
  paiKey: string; // componente: _key da linha PAI (decompõe o preço; fora do estoque/total)
  itemId: string;
  codigo: string;
  descricao: string;
  unidadeMedida: string;
  unidadeId: string;
  localEstoqueId: string;
  centroCustoId: string;
  tesId: string;
  compoeCusto: boolean | null;
  naturezaFinanceiraId: string; // natureza da linha (default: sugestão do TES)
  quantidadePedida: string;
  quantidadeRecebida: string;
  vlrUnitario: string;
  desconto: string;
  vlrTotal: string;
  vlrIPI: string;
  vlrICMS: string;
  tipoEntrada: string;
  codFiscal: string;
};

function getItemStatus(pedida: number, recebida: number): { label: string; cls: string } {
  if (recebida === 0) return { label: "Faltante", cls: "bg-danger/15 text-danger" };
  if (Math.abs(pedida - recebida) > 0.001) return { label: "Divergência", cls: "bg-warning/15 text-warning" };
  return { label: "OK", cls: "bg-success/15 text-success" };
}

function makeKey() {
  return Math.random().toString(36).slice(2);
}

function emptyRow(): ItemRow {
  return {
    _key: makeKey(),
    paiKey: "",
    itemId: "",
    codigo: "",
    descricao: "",
    unidadeMedida: "",
    unidadeId: "",
    localEstoqueId: "",
    centroCustoId: "",
    tesId: "",
    compoeCusto: null,
    naturezaFinanceiraId: "",
    quantidadePedida: "",
    quantidadeRecebida: "",
    vlrUnitario: "",
    desconto: "",
    vlrTotal: "",
    vlrIPI: "",
    vlrICMS: "",
    tipoEntrada: "",
    codFiscal: "",
  };
}

/* Portal-based product search cell — avoids clipping by overflow-x-auto */
function ProdSearchCell({
  rowKey,
  value,
  produtos,
  onSelect,
  onClear,
}: {
  rowKey: string;
  value: string;
  produtos: Produto[];
  onSelect: (key: string, p: Produto) => void;
  onClear: (key: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { setQuery(value); }, [value]);

  function openDrop() {
    if (inputRef.current) {
      const r = inputRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + window.scrollY + 2, left: r.left + window.scrollX, width: Math.max(r.width, 288) });
    }
    setOpen(true);
  }

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return produtos.filter((p) => p.descricao.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)).slice(0, 12);
  }, [produtos, query]);

  const dropdown = open && mounted && pos
    ? createPortal(
        <div
          className="fixed z-[9999] bg-card border border-border rounded-xl shadow-lg overflow-hidden"
          style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: 220, overflowY: "auto" }}
        >
          {filtered.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground italic">Nenhum resultado.</p>
          ) : filtered.map((p) => (
            <button
              key={p.id}
              type="button"
              onMouseDown={() => {
                onSelect(rowKey, p);
                setQuery(p.descricao);
                setOpen(false);
              }}
              className="w-full text-left px-2 py-1.5 text-xs hover:bg-muted border-b border-gray-50 last:border-0"
            >
              <span className="font-mono text-muted-foreground mr-2">{p.codigo}</span>
              <span className="font-medium text-foreground">{p.descricao}</span>
            </button>
          ))}
        </div>,
        document.body
      )
    : null;

  useEffect(() => {
    if (!open) return;
    function handle(e: MouseEvent) {
      if (inputRef.current && !inputRef.current.closest("td")?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          openDrop();
          if (!e.target.value) onClear(rowKey);
        }}
        onFocus={openDrop}
        placeholder="Buscar produto..."
        className="w-full h-8 px-2 text-xs border border-border rounded-md bg-card focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      {dropdown}
    </>
  );
}

export default function NovoDocumentoEntradaPage() {
  const searchParams = useSearchParams();
  const { user } = useSession();

  // Documento fields
  const [tipoDocumento, setTipoDocumento] = useState<"NF" | "SN">("NF");
  const [numeroNF, setNumeroNF]           = useState("");
  const [serie, setSerie]                 = useState("1");
  const [dtEmissao, setDtEmissao]         = useState(() => new Date().toLocaleDateString("sv-SE")); // hoje (dia local/SP), não UTC
  const [ufOrigem, setUfOrigem]           = useState("");
  const [espDocumento, setEspDocumento]   = useState("SPED");

  const isSN = tipoDocumento === "SN";

  // Fornecedor
  const [fornecedores, setFornecedores]   = useState<Fornecedor[]>([]);
  const [fornecedorId, setFornecedorId]   = useState("");

  // Responsável
  const [usuarios, setUsuarios]           = useState<{ id: string; nome: string; email: string }[]>([]);
  const [usuarioResponsavelId, setUsuarioResponsavelId] = useState("");
  const [responsavel, setResponsavel]     = useState("");

  // Pedido vinculado — button in header
  const [vinculadoPedido, setVinculadoPedido] = useState<PedidoOption | null>(null);
  // Preço da entrada ≠ preço do pedido: pergunta ao usuário (ao sair do campo
  // e ao gravar). `precoConfirmado[_key]` = valor que ele confirmou manter.
  const [precoConfirmado, setPrecoConfirmado] = useState<Record<string, string>>({});
  const [precoPergunta, setPrecoPergunta] = useState<PrecoPergunta | null>(null);
  const [pcPopoverOpen, setPcPopoverOpen]     = useState(false);
  const [pedidoSearch, setPedidoSearch]       = useState("");
  const [pedidoOptions, setPedidoOptions]     = useState<PedidoOption[]>([]);
  const [pedidoLoading, setPedidoLoading]     = useState(false);
  const pcPopoverRef = useRef<HTMLDivElement>(null);

  // Anti-duplicidade — PCs compatíveis sugeridos quando o DE não está vinculado
  const [pcMatches, setPcMatches]             = useState<MatchResult[]>([]);
  const [pcMatchLoading, setPcMatchLoading]   = useState(false);
  const [avulsoConfirmed, setAvulsoConfirmed] = useState(false);
  const matchReqId = useRef(0);

  // Popup de escolha ao abrir a tela: vincular um PC ou marcar como avulso.
  // Pulado quando o PC já vem pela URL (?pedidoId=).
  const [choiceOpen, setChoiceOpen] = useState(() => !searchParams.get("pedidoId"));
  const [choiceStep, setChoiceStep] = useState<"choose" | "vincular">("choose");
  // PCs com itens expandidos na lista de vínculo
  const [expandedPcs, setExpandedPcs] = useState<Set<string>>(() => new Set());

  // Local de Estoque (Global vs Por Item)
  const [modoLocalEstoque, setModoLocalEstoque] = useState<"GLOBAL" | "POR_ITEM">("POR_ITEM");
  const [localEstoqueGlobalId, setLocalEstoqueGlobalId] = useState("");

  // TES e Centro de custo também têm modo Global/Por Item (só UI — aplica às linhas).
  const [modoTes, setModoTes] = useState<"GLOBAL" | "POR_ITEM">("POR_ITEM");
  const [tesGlobalId, setTesGlobalId] = useState("");
  const [modoCentro, setModoCentro] = useState<"GLOBAL" | "POR_ITEM">("POR_ITEM");
  // Natureza: GLOBAL usa o campo da aba Duplicatas (aplicado a todas as linhas);
  // POR_ITEM abre a coluna na tabela (default preenchido pela sugestão do TES).
  const [modoNatureza, setModoNatureza] = useState<"GLOBAL" | "POR_ITEM">("GLOBAL");
  const [centroGlobalId, setCentroGlobalId] = useState("");

  // Aba ativa do rodapé (padrão Protheus: Duplicatas em destaque)
  const [aba, setAba] = useState<"duplicatas" | "pagamento" | "totais" | "outros">("duplicatas");

  // Items
  const [itens, setItens]                       = useState<ItemRow[]>([emptyRow()]);
  const [produtos, setProdutos]                 = useState<Produto[]>([]);
  const [locaisEstoque, setLocaisEstoque]       = useState<LocalEstoque[]>([]);
  const [centrosCusto, setCentrosCusto]         = useState<{ id: string; codigo: string; nome: string; grupoCentroCusto?: { nome: string } | null }[]>([]);
  const [tesList, setTesList]                   = useState<{ id: string; codigo: string; nome: string; sentido: string; estocavel: boolean; almoxarifadoDefaultId: string | null; compoeCusto: boolean; permiteCapitalizar: boolean; centroCustoSugeridoId: string | null; naturezaSugeridaId?: string | null; ativo: boolean }[]>([]);
  const [prodSearchMap, setProdSearchMap]       = useState<Record<string, string>>({});
  // Unidades de compra por item (busca sob demanda quando o item entra na grade).
  const [unidadesMap, setUnidadesMap]           = useState<Record<string, UnidadeItemOpt[]>>({});

  // Totals
  const [frete, setFrete]       = useState("");
  const [seguro, setSeguro]     = useState("");
  const [despesas, setDespesas] = useState("");
  const [desconto, setDesconto] = useState("");

  // Financeiro (aba Duplicatas — mesmo padrão da tela de detalhe)
  const [condicaoPagamentoId, setCondicaoPagamentoId] = useState("");
  const [condicoes, setCondicoes] = useState<CondicaoFull[]>([]);
  const [formaPagamentoId, setFormaPagamentoId] = useState("");
  const [formasPagamento, setFormasPagamento] = useState<{ id: string; nome: string; tipo?: string; ativo?: boolean }[]>([]);
  const [naturezaFinanceiraId, setNaturezaFinanceiraId] = useState("");
  const [naturezas, setNaturezas] = useState<NaturezaOpt[]>([]);
  // Pagamento JÁ REALIZADO (entrada/sinal) — vira título quitado na conclusão.
  const [valorPagoAntecipado, setValorPagoAntecipado] = useState("");
  const [dataPagoAntecipado, setDataPagoAntecipado] = useState("");
  const [formaPagoAntecipadoId, setFormaPagoAntecipadoId] = useState("");
  const [contaPagoAntecipadoId, setContaPagoAntecipadoId] = useState("");
  const [contasBancarias, setContasBancarias] = useState<{ id: string; nome: string }[]>([]);
  // Grade manual de duplicatas (null = automática pela condição).
  const [parcelasCustom, setParcelasCustom] = useState<ParcelaCustomRow[] | null>(null);

  // ── Importação de XML da NF-e ──────────────────────────────────────────────
  const xmlInputRef = useRef<HTMLInputElement | null>(null);
  const [xmlImporting, setXmlImporting] = useState(false);
  const [xmlInfo, setXmlInfo] = useState<{
    numero: string;
    emitente: string;
    cnpj: string;
    fornecedorOk: boolean;
    matched: number;
    total: number;
  } | null>(null);

  // Form state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError]           = useState("");

  useTabTitle("Novo Doc. Entrada");
  const { closeCurrentTab } = useTabsContext();

  const { confirmCreated, dialog: createdDialog } = useCreateFlow({
    entity: "documento de entrada",
    onNew: () => { window.location.href = "/suprimentos/conferencias/novo"; },
    viewHref: (id) => `/suprimentos/conferencias/${id}`,
  });

  // Load fornecedores
  useEffect(() => {
    fetch("/api/suprimentos/fornecedores")
      .then((r) => r.json())
      .then((j) => setFornecedores(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
  }, []);

  // Load usuarios
  useEffect(() => {
    fetch("/api/usuarios")
      .then((r) => r.json())
      .then((j) => setUsuarios(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
  }, []);

  // Condições de pagamento + naturezas (aba Duplicatas)
  useEffect(() => {
    fetch("/api/suprimentos/condicoes-pagamento").then((r) => r.json())
      .then((j) => setCondicoes(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
    fetch("/api/financeiro/naturezas?tipo=SAIDA&ativo=1").then((r) => r.json())
      .then((j) => setNaturezas(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
    fetch("/api/suprimentos/formas-pagamento").then((r) => r.json())
      .then((j) => setFormasPagamento(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
    // Contas p/ o pagamento já realizado (sem transitórias de compensação).
    fetch("/api/financeiro/contas").then((r) => r.json())
      .then((j) => setContasBancarias((Array.isArray(j) ? j : (j.data ?? [])).filter((c: { compensacao?: boolean; ativo?: boolean }) => !c.compensacao && c.ativo !== false)))
      .catch(() => {});
  }, []);

  // Responsável default = usuário logado (quem dá a entrada); pode trocar manualmente.
  useEffect(() => {
    if (usuarioResponsavelId || responsavel || usuarios.length === 0 || !user) return;
    const me = usuarios.find((u) => u.id === user.id)
      ?? usuarios.find((u) => u.nome.toLowerCase() === user.nome.toLowerCase());
    if (me) { setUsuarioResponsavelId(me.id); setResponsavel(me.nome); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarios, user]);

  // Load produtos
  useEffect(() => {
    fetch("/api/suprimentos/produtos")
      .then((r) => r.json())
      .then((j) => setProdutos(j.data ?? []))
      .catch(() => {});
  }, []);

  // Carrega as unidades de compra de cada item presente na grade (sob demanda).
  // Mantém o cadastro de unidades alternativas (ex.: balde de 20 L) disponível
  // para o conferente escolher a unidade efetivamente recebida.
  useEffect(() => {
    const ids = Array.from(new Set(itens.map((r) => r.itemId).filter(Boolean)));
    const faltam = ids.filter((id) => !(id in unidadesMap));
    if (faltam.length === 0) return;
    faltam.forEach((id) => {
      const sigla = itens.find((r) => r.itemId === id)?.unidadeMedida ?? "";
      fetch(`/api/suprimentos/produtos/${id}/unidades`)
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: ItemUnidadeApi[]) => {
          setUnidadesMap((prev) => ({ ...prev, [id]: buildUnidadesDoItem(Array.isArray(rows) ? rows : [], sigla) }));
        })
        .catch(() => setUnidadesMap((prev) => ({ ...prev, [id]: [{ unidadeId: "", sigla, fator: 1, base: true }] })));
    });
  }, [itens, unidadesMap]);

  // Load locais-estoque
  useEffect(() => {
    fetch("/api/suprimentos/locais-estoque")
      .then((r) => r.json())
      .then((j) => setLocaisEstoque(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
    fetch("/api/empresa/centros-custo?ativo=true")
      .then((r) => r.json())
      .then((j) => setCentrosCusto(Array.isArray(j) ? j : (j.data ?? [])))
      .catch(() => {});
    fetch("/api/suprimentos/tipos-operacao")
      .then((r) => r.json())
      .then((j) => setTesList((Array.isArray(j) ? j : (j.data ?? [])).filter((t: { ativo?: boolean; sentido?: string }) => t.ativo !== false && t.sentido !== "SAIDA")))
      .catch(() => {});
  }, []);

  // Escolher o TES preenche as flags da linha (editáveis). NÃO decide destino.
  function applyTes(key: string, tesId: string) {
    const tes = tesList.find((t) => t.id === tesId);
    setItens((prev) => prev.map((r) => {
      if (r._key !== key) return r;
      const next = { ...r, tesId };
      if (tes) {
        next.compoeCusto = tes.compoeCusto;
        if (tes.estocavel && tes.almoxarifadoDefaultId && modoLocalEstoque === "POR_ITEM") next.localEstoqueId = tes.almoxarifadoDefaultId;
        if (tes.centroCustoSugeridoId) next.centroCustoId = tes.centroCustoSugeridoId;
        if (tes.naturezaSugeridaId && modoNatureza === "POR_ITEM") next.naturezaFinanceiraId = tes.naturezaSugeridaId;
      } else { next.compoeCusto = null; }
      return next;
    }));
  }

  // TES global — aplica o preset a TODAS as linhas.
  function applyTesGlobal(tesId: string) {
    setTesGlobalId(tesId);
    const tes = tesList.find((t) => t.id === tesId);
    setItens((prev) => prev.map((r) => {
      const next = { ...r, tesId };
      if (tes) {
        next.compoeCusto = tes.compoeCusto;
        if (tes.estocavel && tes.almoxarifadoDefaultId && modoLocalEstoque === "POR_ITEM") next.localEstoqueId = tes.almoxarifadoDefaultId;
        if (tes.centroCustoSugeridoId && modoCentro === "POR_ITEM") next.centroCustoId = tes.centroCustoSugeridoId;
        if (tes.naturezaSugeridaId && modoNatureza === "POR_ITEM") next.naturezaFinanceiraId = tes.naturezaSugeridaId;
      } else { next.compoeCusto = null; }
      return next;
    }));
  }
  function handleModoTesChange(novo: "GLOBAL" | "POR_ITEM") {
    setModoTes(novo);
    if (novo === "GLOBAL" && tesGlobalId) applyTesGlobal(tesGlobalId);
  }

  // Centro de custo global — aplica a todas as linhas.
  function applyCentroGlobal(ccId: string) {
    setCentroGlobalId(ccId);
    setItens((prev) => prev.map((r) => ({ ...r, centroCustoId: ccId })));
  }
  function handleModoCentroChange(novo: "GLOBAL" | "POR_ITEM") {
    setModoCentro(novo);
    if (novo === "GLOBAL" && centroGlobalId) applyCentroGlobal(centroGlobalId);
  }

  // Natureza global — o campo da aba Duplicatas aplica a TODAS as linhas.
  function applyNaturezaGlobal(natId: string) {
    setNaturezaFinanceiraId(natId);
    setItens((prev) => prev.map((r) => ({ ...r, naturezaFinanceiraId: natId })));
  }
  function handleModoNaturezaChange(novo: "GLOBAL" | "POR_ITEM") {
    setModoNatureza(novo);
    if (novo === "GLOBAL" && naturezaFinanceiraId) applyNaturezaGlobal(naturezaFinanceiraId);
    // POR_ITEM: preenche linhas vazias com a sugestão do TES de cada uma.
    if (novo === "POR_ITEM") {
      setItens((prev) => prev.map((r) => {
        if (r.naturezaFinanceiraId) return r;
        const sug = tesList.find((t) => t.id === r.tesId)?.naturezaSugeridaId;
        return sug ? { ...r, naturezaFinanceiraId: sug } : r;
      }));
    }
  }

  // Opções de natureza p/ a coluna por item (código + agrupadas por grupo).
  const GRUPO_NAT_LABEL: Record<string, string> = {
    RECEITA_OPERACIONAL: "Receitas operacionais", CUSTO_OPERACIONAL: "Custos operacionais",
    DESPESA_OPERACIONAL: "Despesas operacionais", INVESTIMENTO: "Atividades de investimento",
    FINANCIAMENTO: "Atividades de financiamento", MOVIMENTACAO_INTERNA: "Movimentações internas",
  };
  const naturezaOptions = [...naturezas]
    .sort((a, b) => (a.codigo ?? "9999").localeCompare(b.codigo ?? "9999") || a.nome.localeCompare(b.nome))
    .map((n) => ({ value: n.id, label: `${n.codigo ? `${n.codigo} ` : ""}${n.nome}`, group: GRUPO_NAT_LABEL[n.grupo] ?? n.grupo }));

  // Busca PCs para vincular. Sem termo → lista os PCs "em aberto" (sem DE);
  // com termo → filtra por número/fornecedor. Sempre semDE=1 (só dá para
  // vincular um PC que ainda não tem Documento de Entrada).
  const searchPedidos = useCallback(async (q: string) => {
    setPedidoLoading(true);
    try {
      const qs = q.trim()
        ? `search=${encodeURIComponent(q.trim())}&semDE=1&limit=10`
        : `semDE=1&limit=20`;
      const res = await fetch(`/api/suprimentos/pedidos-compra?${qs}`);
      const json = await res.json();
      setPedidoOptions(json.data ?? []);
    } catch {
      /* ignore */
    } finally {
      setPedidoLoading(false);
    }
  }, []);

  // O seletor de PC está ativo no popover do header OU no passo "vincular" do popup.
  const pcPickerOpen = pcPopoverOpen || (choiceOpen && choiceStep === "vincular");

  // Ao abrir o seletor, carrega os PCs em aberto na hora; ao digitar, debounce.
  useEffect(() => {
    if (!pcPickerOpen) return;
    const t = setTimeout(() => searchPedidos(pedidoSearch), pedidoSearch.trim() ? 300 : 0);
    return () => clearTimeout(t);
  }, [pcPickerOpen, pedidoSearch, searchPedidos]);

  // Ao fechar o seletor, recolhe os itens expandidos (estado é compartilhado
  // entre o popover do header e o popup de escolha).
  useEffect(() => {
    if (!pcPickerOpen) setExpandedPcs(new Set());
  }, [pcPickerOpen]);

  // Agrupa os PCs da lista de vínculo por fornecedor (ordem alfabética).
  const pedidoGroups = useMemo(() => {
    const map = new Map<string, { nome: string; pedidos: PedidoOption[] }>();
    for (const p of pedidoOptions) {
      const nome = p.fornecedor.nomeFantasia || p.fornecedor.razaoSocial || "Sem fornecedor";
      const key = p.fornecedor.id || nome;
      if (!map.has(key)) map.set(key, { nome, pedidos: [] });
      map.get(key)!.pedidos.push(p);
    }
    return Array.from(map.values()).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [pedidoOptions]);

  // Chave estável dos itens escolhidos (ids únicos, ordenados) para disparar a busca
  const itemIdsKey = useMemo(() => {
    const ids = Array.from(new Set(itens.map((r) => r.itemId).filter(Boolean)));
    ids.sort();
    return ids.join(",");
  }, [itens]);

  // Anti-duplicidade: busca PCs compatíveis (debounce) quando há fornecedor + itens
  // e nenhum PC já vinculado. Protege contra respostas fora de ordem com matchReqId.
  useEffect(() => {
    if (vinculadoPedido || !fornecedorId || !itemIdsKey) {
      setPcMatches([]);
      setPcMatchLoading(false);
      return;
    }
    const id = ++matchReqId.current;
    const ctrl = new AbortController();
    setPcMatchLoading(true);
    const t = setTimeout(() => {
      fetch(
        `/api/suprimentos/pedidos-compra/match?fornecedorId=${encodeURIComponent(fornecedorId)}&itemIds=${encodeURIComponent(itemIdsKey)}`,
        { signal: ctrl.signal }
      )
        .then((r) => r.json())
        .then((j) => {
          if (id !== matchReqId.current) return;
          setPcMatches(Array.isArray(j.matches) ? j.matches : []);
          setPcMatchLoading(false);
        })
        .catch(() => {
          if (id !== matchReqId.current) return;
          setPcMatchLoading(false);
        });
    }, 400);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [fornecedorId, vinculadoPedido, itemIdsKey]);

  // Auto-fill from pedidoId URL param
  useEffect(() => {
    const pedidoId = searchParams.get("pedidoId");
    if (!pedidoId) return;
    fetch(`/api/suprimentos/pedidos-compra/${pedidoId}`)
      .then((r) => r.json())
      .then((j) => {
        const pc = j.data;
        if (!pc) return;
        selectPedido({
          id: pc.id,
          numero: pc.numero,
          fornecedor: { id: pc.fornecedor.id, razaoSocial: pc.fornecedor.razaoSocial, nomeFantasia: pc.fornecedor.nomeFantasia },
          itens: pc.itens.map((i: { id: string; quantidade: unknown; unidadeId?: string | null; item: { id: string; codigo: string; descricao: string; unidadeMedida: string } }) => ({
            id: i.id,
            quantidade: i.quantidade,
            unidadeId: i.unidadeId ?? null,
            item: i.item,
          })),
        });
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close PC popover on outside click
  useEffect(() => {
    function handle(e: MouseEvent) {
      if (pcPopoverRef.current && !pcPopoverRef.current.contains(e.target as Node)) {
        setPcPopoverOpen(false);
      }
    }
    if (pcPopoverOpen) document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [pcPopoverOpen]);


  // Clear NF-specific fields when switching to SN
  useEffect(() => {
    if (isSN) {
      setNumeroNF("");
      setSerie("");
      setEspDocumento("");
    } else {
      setSerie("1");
      setEspDocumento("SPED");
    }
  }, [isSN]);

  function handleModoChange(novo: "GLOBAL" | "POR_ITEM") {
    setModoLocalEstoque(novo);
    if (novo === "GLOBAL") {
      // propagate current global local to all rows
      setItens((prev) => prev.map((r) => ({ ...r, localEstoqueId: localEstoqueGlobalId })));
    }
  }

  function handleGlobalLocalChange(localId: string) {
    setLocalEstoqueGlobalId(localId);
    setItens((prev) => prev.map((r) => ({ ...r, localEstoqueId: localId })));
  }

  function selectFornecedor(f: Fornecedor) {
    setFornecedorId(f.id);
  }

  // Fecha o popup de escolha e volta ao passo inicial.
  function closeChoice() {
    setChoiceOpen(false);
    setChoiceStep("choose");
    setPedidoSearch("");
    setExpandedPcs(new Set());
  }

  // Expande/recolhe os itens de um PC na lista de vínculo.
  function toggleExpand(id: string) {
    setExpandedPcs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectPedido(p: PedidoOption) {
    setVinculadoPedido(p);
    setPcPopoverOpen(false);
    setPedidoSearch("");
    setPedidoOptions([]);
    // Herda a condição de pagamento do pedido (o usuário pode trocar na aba Duplicatas)
    if (p.condicaoPagamentoId) setCondicaoPagamentoId(p.condicaoPagamentoId);
    // Auto-fill fornecedor from pedido
    selectFornecedor({
      id: p.fornecedor.id,
      razaoSocial: p.fornecedor.razaoSocial,
      nomeFantasia: p.fornecedor.nomeFantasia,
      cpfCnpj: null,
    });
    // Pull items from pedido; pre-fill local if global mode
    setItens(
      p.itens.map((pi) => ({
        _key: makeKey(),
        paiKey: "",
        itemId: pi.item.id,
        codigo: pi.item.codigo,
        descricao: pi.item.descricao,
        unidadeMedida: pi.item.unidadeMedida,
        unidadeId: pi.unidadeId ?? "",
        localEstoqueId: modoLocalEstoque === "GLOBAL" ? localEstoqueGlobalId : "",
        // Herda TES/centro do pedido quando disponível (senão o usuário preenche).
        centroCustoId: (pi as { centroCustoId?: string | null }).centroCustoId ?? "",
        tesId: (pi as { tesId?: string | null }).tesId ?? "",
        compoeCusto: (pi as { compoeCusto?: boolean | null }).compoeCusto ?? null,
        naturezaFinanceiraId: "",
        quantidadePedida: decimalToNumber(pi.quantidade).toString(),
        quantidadeRecebida: "0",
        vlrUnitario: "",
        desconto: "",
        vlrTotal: "",
        vlrIPI: "",
        vlrICMS: "",
        tipoEntrada: "",
        codFiscal: "",
      }))
    );
  }

  function clearPedido() {
    setVinculadoPedido(null);
    setPedidoSearch("");
    setPedidoOptions([]);
  }

  function updateItem(key: string, field: keyof ItemRow, value: string) {
    setItens((prev) =>
      prev.map((r) => (r._key === key ? { ...r, [field]: value } : r))
    );
  }

  function updateItemAndCalc(key: string, field: "vlrUnitario" | "quantidadeRecebida" | "desconto", value: string) {
    setItens((prev) =>
      prev.map((r) => {
        if (r._key !== key) return r;
        const updated = { ...r, [field]: value };
        const qtd  = parseFloat(field === "quantidadeRecebida" ? value : r.quantidadeRecebida) || 0;
        const unit = parseFloat(field === "vlrUnitario" ? value : r.vlrUnitario) || 0;
        const pct  = parseFloat(field === "desconto" ? value : r.desconto) || 0;
        if (qtd > 0 && unit > 0) {
          const bruto = qtd * unit;
          updated.vlrTotal = (bruto - (bruto * pct) / 100).toFixed(2);
        }
        return updated;
      })
    );
  }

  function selectProduto(key: string, p: Produto) {
    setItens((prev) =>
      prev.map((r) =>
        r._key === key
          ? { ...r, itemId: p.id, codigo: p.codigo, descricao: p.descricao, unidadeMedida: p.unidadeMedida, unidadeId: "" }
          : r
      )
    );
    setProdSearchMap((prev) => ({ ...prev, [key]: p.descricao }));
  }

  function addRow() {
    const row = emptyRow();
    if (modoLocalEstoque === "GLOBAL") row.localEstoqueId = localEstoqueGlobalId;
    if (modoTes === "GLOBAL" && tesGlobalId) {
      row.tesId = tesGlobalId;
      row.compoeCusto = tesList.find((t) => t.id === tesGlobalId)?.compoeCusto ?? null;
    }
    if (modoCentro === "GLOBAL" && centroGlobalId) row.centroCustoId = centroGlobalId;
    if (modoNatureza === "GLOBAL" && naturezaFinanceiraId) row.naturezaFinanceiraId = naturezaFinanceiraId;
    setItens((prev) => [...prev, row]);
  }

  function removeRow(key: string) {
    // Remover um PAI leva os componentes junto.
    setItens((prev) => prev.filter((r) => r._key !== key && r.paiKey !== key));
  }

  // "+ Componente": linha filha logo abaixo do pai (e dos irmãos). Decompõe o
  // preço do pai — não movimenta estoque nem entra no total.
  function addComponente(paiKey: string) {
    const row = emptyRow();
    row.paiKey = paiKey;
    setItens((prev) => {
      const idx = prev.findIndex((r) => r._key === paiKey);
      if (idx < 0) return [...prev, row];
      let j = idx + 1;
      while (j < prev.length && prev[j].paiKey === paiKey) j++;
      return [...prev.slice(0, j), row, ...prev.slice(j)];
    });
  }

  // ── Importar XML da NF-e: preenche cabeçalho, fornecedor, itens e duplicatas.
  // Itens sem match ficam com a busca de produto pré-preenchida com a descrição
  // da NF para o usuário vincular manualmente.
  function aplicarNfe(data: NfeImportData) {
    setTipoDocumento("NF");
    if (data.numero) setNumeroNF(data.numero);
    setSerie(data.serie || "1");
    if (data.emissao) setDtEmissao(data.emissao);
    if (data.emitente.uf && UF_LIST.includes(data.emitente.uf)) setUfOrigem(data.emitente.uf);
    if (data.fornecedor) setFornecedorId(data.fornecedor.id);

    setFrete(data.totais.vFrete > 0 ? data.totais.vFrete.toFixed(2) : "");
    setSeguro(data.totais.vSeg > 0 ? data.totais.vSeg.toFixed(2) : "");
    setDespesas(data.totais.vOutro > 0 ? data.totais.vOutro.toFixed(2) : "");
    setDesconto(data.totais.vDesc > 0 ? data.totais.vDesc.toFixed(2) : "");

    const rows = data.itens.map((det) => {
      const r = emptyRow();
      if (modoLocalEstoque === "GLOBAL") r.localEstoqueId = localEstoqueGlobalId;
      if (modoTes === "GLOBAL" && tesGlobalId) {
        r.tesId = tesGlobalId;
        r.compoeCusto = tesList.find((t) => t.id === tesGlobalId)?.compoeCusto ?? null;
      }
      if (modoCentro === "GLOBAL" && centroGlobalId) r.centroCustoId = centroGlobalId;
      if (modoNatureza === "GLOBAL" && naturezaFinanceiraId) r.naturezaFinanceiraId = naturezaFinanceiraId;
      if (det.match) {
        r.itemId = det.match.itemId;
        r.codigo = det.match.codigo;
        r.descricao = det.match.descricao;
        r.unidadeMedida = det.match.unidadeMedida;
      }
      r.quantidadePedida = String(det.qCom);
      r.quantidadeRecebida = String(det.qCom);
      r.vlrUnitario = det.vUnCom > 0 ? String(det.vUnCom) : "";
      // vDesc da NF é R$; a coluna de desconto do form é % sobre o bruto.
      if (det.vDesc > 0 && det.vProd > 0) r.desconto = ((det.vDesc / det.vProd) * 100).toFixed(4);
      r.vlrTotal = (det.vProd - det.vDesc).toFixed(2);
      if (det.vIPI > 0) r.vlrIPI = det.vIPI.toFixed(2);
      if (det.vICMS > 0) r.vlrICMS = det.vICMS.toFixed(2);
      if (det.cfop) r.codFiscal = det.cfop;
      return r;
    });
    setItens(rows);
    setProdSearchMap(
      Object.fromEntries(rows.map((r, i) => [r._key, r.descricao || data.itens[i].xProd]))
    );

    if (data.duplicatas.length > 0) {
      setParcelasCustom(
        data.duplicatas.map((d) => ({ valor: d.valor, dataVencimento: d.vencimento }))
      );
    }

    setXmlInfo({
      numero: data.numero,
      emitente: data.emitente.nome,
      cnpj: data.emitente.cnpj,
      fornecedorOk: !!data.fornecedor,
      matched: data.itens.filter((d) => d.match).length,
      total: data.itens.length,
    });
    closeChoice();
  }

  async function handleXmlFile(file: File) {
    setXmlImporting(true);
    setError("");
    try {
      const xml = await file.text();
      const res = await fetch("/api/suprimentos/conferencias/importar-xml", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xml }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Falha ao importar o XML.");
        return;
      }
      aplicarNfe(json.data as NfeImportData);
    } catch {
      setError("Falha ao ler o arquivo XML.");
    } finally {
      setXmlImporting(false);
      if (xmlInputRef.current) xmlInputRef.current.value = "";
    }
  }

  // Computed totals — componentes (filhos) fora: decompõem o preço do pai.
  const vlrMercadoria = itens.filter((r) => !r.paiKey).reduce((s, r) => s + (parseFloat(r.vlrTotal) || 0), 0);
  const freteNum    = parseFloat(frete)    || 0;
  const seguroNum   = parseFloat(seguro)   || 0;
  const despesasNum = parseFloat(despesas) || 0;
  const descontoNum = parseFloat(desconto) || 0;
  const vlrBruto    = vlrMercadoria + freteNum + seguroNum + despesasNum - descontoNum;

  // Prévia das duplicatas — mesmo motor da tela de detalhe (precedência do servidor).
  const duplicatasPreview = previewDuplicatasDE({
    itens: itens.map((r) => ({
      vlrTotal: parseFloat(r.vlrTotal) || 0,
      quantidadeRecebida: parseFloat(r.quantidadeRecebida) || 0,
      vlrUnitario: parseFloat(r.vlrUnitario) || 0,
      desconto: parseFloat(r.desconto) || 0,
      filho: !!r.paiKey,
    })),
    vrTotalNF: 0,
    freteDE: freteNum,
    descontoDE: descontoNum,
    pedido: vinculadoPedido
      ? {
          frete: decimalToNumber(vinculadoPedido.frete),
          seguro: decimalToNumber(vinculadoPedido.seguro),
          despesas: decimalToNumber(vinculadoPedido.despesas),
          vrDesconto: decimalToNumber(vinculadoPedido.vrDesconto),
          subtotalItens: vinculadoPedido.itens.reduce(
            (s, pi) => s + (pi.valorTotal != null
              ? decimalToNumber(pi.valorTotal)
              : decimalToNumber(pi.quantidade) * decimalToNumber(pi.precoUnitario)),
            0,
          ),
          valorTotal: decimalToNumber(vinculadoPedido.valorTotal),
          intragrupo: !!vinculadoPedido.intragrupo,
          condicaoPagamentoId: vinculadoPedido.condicaoPagamentoId ?? null,
          condicoesPagamento: vinculadoPedido.condicoesPagamento ?? null,
        }
      : null,
    temFornecedor: !!fornecedorId,
    condicaoIdDE: condicaoPagamentoId || null,
    condicoes,
    dtEmissao: dtEmissao || null,
    valorPagoAntecipado: parseFloat(valorPagoAntecipado) || 0,
    dataPagoAntecipado: dataPagoAntecipado || null,
    parcelasCustom,
  });
  const condicaoNomeAtual = condicoes.find((c) => c.id === condicaoPagamentoId)?.nome
    ?? duplicatasPreview.condicao?.nome ?? null;

  function divergenciaPreco(r: ItemRow): Omit<PrecoPergunta, "id"> | null {
    if (!vinculadoPedido || r.paiKey || !r.itemId) return null;
    const pi = vinculadoPedido.itens.find((p) => p.item.id === r.itemId && (p.unidadeId ?? "") === (r.unidadeId ?? ""));
    const pedido = pi ? decimalToNumber(pi.precoUnitario) : 0;
    const novo = parseFloat(r.vlrUnitario) || 0;
    if (!(pedido > 0) || !(novo > 0) || Math.abs(novo - pedido) <= 0.000001) return null;
    if (precoConfirmado[r._key] === r.vlrUnitario) return null;
    return { descricao: r.descricao, novo, pedido, quantidade: parseFloat(r.quantidadeRecebida) || 0 };
  }
  function perguntarPreco(key: string): boolean {
    const r = itens.find((x) => x._key === key);
    const d = r ? divergenciaPreco(r) : null;
    if (d) setPrecoPergunta({ id: key, ...d });
    return !!d;
  }

  async function handleSubmit() {
    setError("");
    const pendentePreco = itens.find((r) => divergenciaPreco(r));
    if (pendentePreco) {
      perguntarPreco(pendentePreco._key);
      setError("Há preço diferente do pedido sem confirmação — confirme ou volte ao preço do pedido.");
      return;
    }

    if (!fornecedorId) {
      setError("Selecione um fornecedor.");
      return;
    }

    if (!responsavel) {
      setError("Selecione o responsável pela conferência.");
      return;
    }

    // Componentes (filhos) só valem com o PAI válido; validações de local/TES/
    // centro não se aplicam a eles (não movimentam estoque nem custo).
    const preValidos = itens.filter((r) => r.itemId && parseFloat(r.quantidadePedida) > 0);
    const paisValidos = new Set(preValidos.filter((r) => !r.paiKey).map((r) => r._key));
    const validItens = preValidos.filter((r) => !r.paiKey || paisValidos.has(r.paiKey));
    const validPais = validItens.filter((r) => !r.paiKey);
    if (validPais.length === 0) {
      setError("Adicione pelo menos 1 item com produto e quantidade.");
      return;
    }

    if (modoLocalEstoque === "GLOBAL" && !localEstoqueGlobalId) {
      setError("Selecione o Local de Estoque.");
      return;
    }
    if (modoLocalEstoque === "POR_ITEM") {
      const itensSemLocal = validPais.filter((r) => !r.localEstoqueId);
      if (itensSemLocal.length > 0) {
        setError("Informe o Local de Estoque para todos os itens.");
        return;
      }
    }
    // TES e centro de custo são obrigatórios por item (componentes fora).
    if (validPais.some((r) => !r.tesId)) { setError("Selecione o TES em cada item."); return; }
    if (validPais.some((r) => !r.centroCustoId)) { setError("Informe o centro de custo em cada item."); return; }

    // Anti-duplicidade: se há PC compatível e o usuário não vinculou nem confirmou avulso
    if (!vinculadoPedido && !avulsoConfirmed && pcMatches.length > 0) {
      setError("Existe Pedido de Compra compatível. Vincule um PC ou confirme que este é um documento avulso.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        fornecedorId,
        responsavel: responsavel || null,
        pedidoId: vinculadoPedido?.id ?? null,
        confirmAvulso: avulsoConfirmed,
        modoLocalEstoque,
        localEstoqueId: modoLocalEstoque === "GLOBAL" ? (localEstoqueGlobalId || null) : null,
        tipoNota: tipoDocumento,
        numeroNF:    isSN ? null : (numeroNF || null),
        serie:       isSN ? null : (serie    || null),
        dtEmissao:   dtEmissao    || null,
        ufOrigem:    ufOrigem     || null,
        espDocumento: isSN ? null : (espDocumento || "SPED"),
        frete:    freteNum    > 0 ? freteNum    : null,
        tipoFrete: null,
        seguro:   seguroNum   > 0 ? seguroNum   : null,
        despesas: despesasNum > 0 ? despesasNum : null,
        desconto: descontoNum > 0 ? descontoNum : null,
        condicaoPagamentoId: condicaoPagamentoId || null,
        formaPagamentoId: formaPagamentoId || null,
        naturezaFinanceiraId: naturezaFinanceiraId || null,
        valorPagoAntecipado: parseFloat(valorPagoAntecipado) > 0 ? parseFloat(valorPagoAntecipado) : null,
        dataPagoAntecipado: parseFloat(valorPagoAntecipado) > 0 ? (dataPagoAntecipado || null) : null,
        formaPagoAntecipadoId: parseFloat(valorPagoAntecipado) > 0 ? (formaPagoAntecipadoId || null) : null,
        contaPagoAntecipadoId: parseFloat(valorPagoAntecipado) > 0 ? (contaPagoAntecipadoId || null) : null,
        parcelasCustom: parcelasCustom && parcelasCustom.length > 0 ? parcelasCustom : null,
        itens: validItens.map((r, idx) => ({
          itemId: r.itemId,
          // Componente: aponta o índice do PAI no próprio array (o POST resolve).
          paiIndex: r.paiKey ? validItens.findIndex((x) => x._key === r.paiKey) : undefined,
          quantidadePedida: parseFloat(r.quantidadePedida),
          quantidadeRecebida: parseFloat(r.quantidadeRecebida) || 0,
          unidadeId: r.unidadeId || null,
          vlrUnitario: parseFloat(r.vlrUnitario) || null,
          desconto: parseFloat(r.desconto) || null,
          vlrTotal: parseFloat(r.vlrTotal) || null,
          vlrIPI: parseFloat(r.vlrIPI) || null,
          vlrICMS: parseFloat(r.vlrICMS) || null,
          localEstoqueId: r.localEstoqueId || null,
          centroCustoId: r.centroCustoId || null,
          tesId: r.tesId || null,
          compoeCusto: r.compoeCusto,
          naturezaFinanceiraId: r.paiKey ? null : (r.naturezaFinanceiraId || null),
          tipoEntrada: r.tipoEntrada || null,
          codFiscal: r.codFiscal || null,
          itemNF: idx + 1,
        })),
      };

      const res  = await fetch("/api/suprimentos/conferencias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        // Servidor detectou PC compatível — mostra os candidatos no banner
        if (json.error === "PC_COMPATIVEL") {
          setPcMatches(Array.isArray(json.matches) ? json.matches : []);
          setAvulsoConfirmed(false);
          setError(json.message || "Existe Pedido de Compra compatível. Vincule um PC ou confirme que este é um documento avulso.");
          return;
        }
        setError(json.error || "Erro ao criar documento");
        return;
      }
      confirmCreated(json.data.id);
    } catch {
      setError("Erro de conexão");
    } finally {
      setSubmitting(false);
    }
  }

  const selectedFornecedor = fornecedores.find((f) => f.id === fornecedorId);

  return (
    <div>
      <PrecoPedidoDialog
        pergunta={precoPergunta}
        onFechar={() => setPrecoPergunta(null)}
        onVoltar={(p) => { updateItemAndCalc(p.id, "vlrUnitario", String(p.pedido)); setPrecoPergunta(null); }}
        onManter={(p) => {
          const v = itens.find((r) => r._key === p.id)?.vlrUnitario ?? "";
          setPrecoConfirmado((m) => ({ ...m, [p.id]: v }));
          setError("");
          setPrecoPergunta(null);
        }}
      />
      <PageHeader
        title="Novo Documento de Entrada"
        breadcrumbs={[
          { label: "Suprimentos" },
          { label: "Doc. de Entrada", href: "/suprimentos/conferencias" },
          { label: "Novo" },
        ]}
        action={
          <div className="flex items-center gap-2">
            {/* ── Importar XML da NF-e ─────────────────────────────────────── */}
            <input
              ref={xmlInputRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleXmlFile(f);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={xmlImporting}
              onClick={() => xmlInputRef.current?.click()}
              className="gap-1.5"
            >
              <FileUp className="w-3.5 h-3.5" />
              {xmlImporting ? "Importando…" : "Importar XML"}
            </Button>

          {/* ── Botão Vincular PC ─────────────────────────────────────────── */}
          <div className="relative" ref={pcPopoverRef}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPcPopoverOpen((v) => !v)}
              className={cn(
                "gap-1.5 transition-colors",
                vinculadoPedido
                  // Vinculado: azul sólido (vínculo ativo)
                  ? "border-blue-600 bg-blue-600 text-white hover:bg-blue-700 hover:text-white"
                  // Sem vínculo: azul claro (clicável, mas nada vinculado ainda)
                  : "border-blue-300 bg-info/10 text-info hover:bg-info/15 hover:text-info"
              )}
            >
              <Link2 className="w-3.5 h-3.5" />
              {vinculadoPedido ? vinculadoPedido.numero : "Vincular pedido"}
              {vinculadoPedido && (
                <span
                  role="button"
                  onPointerDown={(e) => { e.stopPropagation(); clearPedido(); }}
                  className="ml-0.5 opacity-70 hover:opacity-100"
                >
                  <X className="w-3 h-3" />
                </span>
              )}
            </Button>

            {pcPopoverOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-96 bg-card rounded-xl border border-border shadow-xl overflow-hidden">
                {/* Search */}
                <div className="p-3 border-b border-border">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    <input
                      autoFocus
                      type="text"
                      value={pedidoSearch}
                      onChange={(e) => setPedidoSearch(e.target.value)}
                      placeholder="Buscar compra ou fornecedor… (ou escolha abaixo)"
                      className="w-full pl-8 pr-3 h-8 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Lista agrupada por fornecedor (mesmo componente do popup de escolha) */}
                <PcLinkList
                  pedidoOptions={pedidoOptions}
                  pedidoGroups={pedidoGroups}
                  loading={pedidoLoading}
                  searchActive={!!pedidoSearch.trim()}
                  expandedPcs={expandedPcs}
                  onToggleExpand={toggleExpand}
                  onSelect={selectPedido}
                  maxHeightClass="max-h-72"
                />

                {/* Linked summary */}
                {vinculadoPedido && (
                  <div className="px-4 py-2.5 bg-info/10 border-t border-info/20 flex items-center justify-between">
                    <span className="text-xs font-medium text-info flex items-center gap-1">
                      <Link2 className="w-3 h-3" /> {vinculadoPedido.numero}
                    </span>
                    <Link
                      href={`/suprimentos/pedidos-compra/${vinculadoPedido.id}`}
                      target="_blank"
                      className="text-xs text-info hover:underline flex items-center gap-0.5"
                    >
                      Abrir <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
          </div>
        }
      />

      <EtapaLayout>
        {error && (
          <div className="bg-danger/10 border border-danger/30 text-danger px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        {/* ── Resumo da importação do XML ─────────────────────────────────── */}
        {xmlInfo && (
          <div className="bg-success/10 border border-success/30 rounded-lg px-4 py-3 text-sm space-y-1">
            <p className="text-success font-medium flex items-center gap-1.5">
              <FileUp className="w-4 h-4" />
              XML importado: NF {xmlInfo.numero} — {xmlInfo.emitente}
            </p>
            <p className="text-xs text-success">
              {xmlInfo.matched} de {xmlInfo.total} {xmlInfo.total === 1 ? "item vinculado" : "itens vinculados"} automaticamente ao cadastro.
              {xmlInfo.matched < xmlInfo.total &&
                " Vincule os itens restantes na coluna Produto (a descrição da nota já está na busca)."}
            </p>
            {!xmlInfo.fornecedorOk && (
              <p className="text-xs text-warning flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Nenhum fornecedor cadastrado com o CNPJ {xmlInfo.cnpj} — selecione ou cadastre o fornecedor manualmente.
              </p>
            )}
          </div>
        )}

        {/* ── Anti-duplicidade: PCs compatíveis ────────────────────────────── */}
        {!vinculadoPedido && !avulsoConfirmed && pcMatchLoading && pcMatches.length === 0 && (
          <div className="text-xs text-muted-foreground flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 border-2 border-border border-t-transparent rounded-full animate-spin" />
            Verificando Pedidos de Compra compatíveis…
          </div>
        )}

        {!vinculadoPedido && !avulsoConfirmed && pcMatches.length > 0 && (
          <div className="bg-warning/10 border border-warning/30 rounded-lg p-4 space-y-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
              <div className="text-sm text-warning">
                <p className="font-medium">
                  {pcMatches.length === 1
                    ? "Encontramos 1 Pedido de Compra compatível com este documento."
                    : `Encontramos ${pcMatches.length} Pedidos de Compra compatíveis com este documento.`}
                </p>
                <p className="text-xs text-warning mt-0.5">
                  Mesmo fornecedor e itens em comum. Vincule um deles para dar baixa automática na Solicitação e no Pedido, ou confirme que este é um documento avulso.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {pcMatches.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 bg-card border border-amber-100 rounded-lg px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-foreground text-sm">{m.numero}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-warning/15 text-warning">
                        {m.matchCount} de {m.totalItens} {m.totalItens === 1 ? "item" : "itens"} em comum
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.fornecedor.nomeFantasia || m.fornecedor.razaoSocial}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/suprimentos/pedidos-compra/${m.id}`}
                      target="_blank"
                      className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-0.5"
                    >
                      Abrir <ExternalLink className="w-3 h-3" />
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        selectPedido({
                          id: m.id,
                          numero: m.numero,
                          fornecedor: m.fornecedor,
                          itens: m.itens,
                        })
                      }
                      className="h-7 gap-1 bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      <Link2 className="w-3 h-3" /> Vincular
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setAvulsoConfirmed(true)}
                className="text-xs text-warning hover:text-amber-900 underline"
              >
                Não, este é um documento avulso
              </button>
            </div>
          </div>
        )}

        {!vinculadoPedido && avulsoConfirmed && (
          <div className="flex items-center justify-between bg-muted border border-border rounded-lg px-2 py-1.5 text-xs text-muted-foreground">
            <span>Documento avulso — sem vínculo com Pedido de Compra.</span>
            <button
              type="button"
              onClick={() => setAvulsoConfirmed(false)}
              className="text-muted-foreground hover:text-muted-foreground underline"
            >
              Revisar
            </button>
          </div>
        )}

        {/* ── Dados do Documento ───────────────────────────────────────────── */}
        <EtapaSecao titulo="Dados da nota">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-4">

            {/* Tipo de Documento */}
            <div className="space-y-1.5">
              <Label className={ROTULO}>Tipo de Documento</Label>
              <SelectMenu
                value={tipoDocumento}
                onChange={(v) => setTipoDocumento(v as "NF" | "SN")}
                triggerClassName="w-full h-9"
                options={[
                  { value: "NF", label: "NF — Nota Fiscal" },
                  { value: "SN", label: "CI — Controle Interno" },
                ]}
              />
            </div>

            {/* Número NF */}
            <div className="space-y-1.5">
              <Label className={cn(ROTULO, isSN && "text-muted-foreground/60")}>
                Número NF
                {isSN && <span className="ml-1 text-[10px] italic">(não obrigatório)</span>}
              </Label>
              <Input
                value={isSN ? "" : numeroNF}
                onChange={(e) => setNumeroNF(e.target.value)}
                placeholder={isSN ? "—" : "000000"}
                disabled={isSN}
                className={isSN ? "bg-muted text-muted-foreground/60 cursor-not-allowed" : ""}
              />
            </div>

            {/* Série */}
            <div className="space-y-1.5">
              <Label className={cn(ROTULO, isSN && "text-muted-foreground/60")}>
                Série
                {isSN && <span className="ml-1 text-[10px] italic">(não obrigatório)</span>}
              </Label>
              <Input
                value={isSN ? "" : serie}
                onChange={(e) => setSerie(e.target.value)}
                placeholder={isSN ? "—" : "1"}
                disabled={isSN}
                className={isSN ? "bg-muted text-muted-foreground/60 cursor-not-allowed" : ""}
              />
            </div>

            {/* DT Emissão */}
            <div className="space-y-1.5">
              <Label className={ROTULO}>DT Emissão</Label>
              <DatePicker
                value={dtEmissao}
                onChange={(v) => setDtEmissao(v)}
              />
            </div>

            {/* Espécie de Documento */}
            <div className="space-y-1.5">
              <Label className={cn(ROTULO, isSN && "text-muted-foreground/60")}>
                Espécie de Documento
                {isSN && <span className="ml-1 text-[10px] italic">(não obrigatório)</span>}
              </Label>
              <Input
                value={isSN ? "" : espDocumento}
                onChange={(e) => setEspDocumento(e.target.value)}
                placeholder={isSN ? "—" : "SPED"}
                disabled={isSN}
                className={isSN ? "bg-muted text-muted-foreground/60 cursor-not-allowed" : ""}
              />
            </div>

            {/* UF Origem */}
            <div className="space-y-1.5">
              <Label className={ROTULO}>UF Origem</Label>
              <ComboboxWithCreate
                value={ufOrigem}
                onChange={(v) => setUfOrigem(v)}
                placeholder="Selecione..."
                noneLabel="Selecione..."
                triggerClassName="h-9 rounded-md"
                options={UF_LIST.map((uf) => ({ value: uf, label: uf }))}
              />
            </div>

            {/* Loja (read-only) */}
            <div className="space-y-1.5">
              <Label className={ROTULO}>Loja</Label>
              <Input value="01" readOnly className="bg-muted" />
            </div>
          </div>
        </EtapaSecao>

        {/* ── Fornecedor ───────────────────────────────────────────────────── */}
        <EtapaSecao titulo="Fornecedor">
            <div className="grid grid-cols-1 md:grid-cols-5 gap-x-6 gap-y-4">
              <div className="space-y-1.5 md:col-span-2">
                <Label className={ROTULO}>
                  Fornecedor <span className="text-red-500">*</span>
                </Label>
                <ComboboxWithCreate
                  options={fornecedores.map((f) => ({
                    value: f.id,
                    label: f.nomeFantasia || f.razaoSocial,
                    code: f.cpfCnpj ?? undefined,
                  }))}
                  value={fornecedorId}
                  onChange={setFornecedorId}
                  allowNone={false}
                  placeholder="Selecionar fornecedor..."
                  createHref="/suprimentos/fornecedores/novo"
                  createLabel="fornecedor"
                />
              </div>

              <div className="space-y-1.5">
                <Label className={ROTULO}>CNPJ / CPF</Label>
                <Input
                  value={selectedFornecedor?.cpfCnpj ?? "—"}
                  readOnly
                  className="bg-muted font-mono text-xs"
                />
              </div>
            </div>
        </EtapaSecao>

        {/* ── Items Table ──────────────────────────────────────────────────── */}
        <EtapaSecao
          titulo="Itens"
          semPadding
          acoes={
            <Button type="button" size="sm" variant="outline" onClick={addRow}>
              <Plus className="w-3.5 h-3.5 mr-1.5" /> Adicionar Item
            </Button>
          }
        >
          <div className="px-5 py-3 border-b border-border">
            <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
              {/* TES — modo Global/Por Item */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">TES:</span>
                <ModoToggle value={modoTes} onChange={handleModoTesChange} editable />
                {modoTes === "GLOBAL" && (
                  <div className="w-64">
                    <ComboboxWithCreate
                      value={tesGlobalId}
                      onChange={applyTesGlobal}
                      noneLabel="— TES —"
                      menuMinWidth={420}
                      triggerClassName={cn("h-8 rounded-md text-xs", !tesGlobalId && "border-red-300")}
                      options={tesList.map((t) => ({ value: t.id, label: `${t.codigo} ${t.nome}` }))}
                    />
                  </div>
                )}
              </div>

              {/* Centro de custo — modo Global/Por Item */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Centro:</span>
                <ModoToggle value={modoCentro} onChange={handleModoCentroChange} editable />
                {modoCentro === "GLOBAL" && (
                  <div className="w-64">
                    <ComboboxWithCreate
                      value={centroGlobalId}
                      onChange={applyCentroGlobal}
                      noneLabel="—"
                      menuMinWidth={420}
                      triggerClassName={cn("h-8 rounded-md text-xs", !centroGlobalId && "border-red-300")}
                      options={[...centrosCusto].sort((a, b) => (a.grupoCentroCusto?.nome ?? "ZZZ").localeCompare(b.grupoCentroCusto?.nome ?? "ZZZ") || a.codigo.localeCompare(b.codigo, undefined, { numeric: true })).map((cc) => ({ value: cc.id, label: `${cc.codigo} - ${cc.nome}`, group: cc.grupoCentroCusto?.nome ?? "Sem grupo" }))}
                    />
                  </div>
                )}
              </div>

              {/* Natureza financeira — modo Global/Por Item (default do TES) */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Natureza:</span>
                <ModoToggle value={modoNatureza} onChange={handleModoNaturezaChange} editable />
                {modoNatureza === "GLOBAL" && (
                  <div className="w-64">
                    <ComboboxWithCreate
                      value={naturezaFinanceiraId}
                      onChange={applyNaturezaGlobal}
                      noneLabel="— Natureza —"
                      menuMinWidth={420}
                      triggerClassName="h-8 rounded-md text-xs"
                      options={naturezaOptions}
                    />
                  </div>
                )}
              </div>

              {/* Local de Estoque — modo Global/Por Item */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Local:</span>
                <ModoToggle value={modoLocalEstoque} onChange={handleModoChange} editable />
                {modoLocalEstoque === "GLOBAL" && (
                  <div className="w-64">
                    <ComboboxWithCreate
                      value={localEstoqueGlobalId}
                      onChange={handleGlobalLocalChange}
                      placeholder="Selecionar local..."
                      noneLabel="Selecionar local"
                      menuMinWidth={360}
                      triggerClassName={cn("h-8 rounded-md text-xs", !localEstoqueGlobalId && "border-red-300")}
                      options={locaisEstoque.map((l) => ({ value: l.id, label: l.nome }))}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted border-b border-border">
                  <tr>
                    <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs w-8">#NF</th>
                    <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs w-24">Produto</th>
                    <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs min-w-[180px]">Descrição</th>
                    {modoLocalEstoque === "POR_ITEM" && (
                      <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs min-w-[130px]">
                        Local Estoque <span className="text-red-500">*</span>
                      </th>
                    )}
                    {modoTes === "POR_ITEM" && (
                      <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs min-w-[150px]" title="TES: preset de comportamento. Não decide destino.">TES <span className="text-red-500">*</span></th>
                    )}
                    {modoCentro === "POR_ITEM" && (
                      <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs min-w-[140px]" title="Centro de custo (herança/orçamento). Não classifica destino de custo.">Centro de custo <span className="text-red-500">*</span></th>
                    )}
                    {modoNatureza === "POR_ITEM" && (
                      <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs min-w-[150px]" title="Natureza financeira da linha (classificação gerencial do título — rateio automático). Default: sugestão do TES.">Natureza</th>
                    )}
                    <th className="text-left px-2 py-2 font-medium text-muted-foreground text-xs w-14">U.M.</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-24">Qtd. Pedida</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-24">Qtd. Recebida</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-24">Vlr. Unit.</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-20">% Desc.</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-24">Vlr. Total</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-24">Vlr. IPI</th>
                    <th className="text-right px-2 py-2 font-medium text-muted-foreground text-xs w-24">Vlr. ICMS</th>
                    <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs w-20">Status</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {itens.map((row, idx) => {
                    const prodSearch = prodSearchMap[row._key] ?? row.descricao ?? "";
                    const qtdPedida   = parseFloat(row.quantidadePedida) || 0;
                    const qtdRecebida = parseFloat(row.quantidadeRecebida) || 0;
                    const itemStatus  = getItemStatus(qtdPedida, qtdRecebida);
                    // Unidades de compra do item e a unidade escolhida (default = base).
                    const unidadesItem = row.itemId ? unidadesMap[row.itemId] : undefined;
                    const unidadeSel   = unidadesItem?.find((u) => u.unidadeId === row.unidadeId) ?? unidadesItem?.[0];
                    const baseSigla    = unidadesItem?.find((u) => u.base)?.sigla ?? row.unidadeMedida;
                    const fatorSel     = unidadeSel?.fator ?? 1;
                    const vlrUnitNum   = parseFloat(row.vlrUnitario) || 0;

                    const ehFilho = !!row.paiKey;
                    return (
                      <tr key={row._key} className={cn("hover:bg-muted", ehFilho && "bg-muted/40")}>
                        <td className="px-2 py-1.5 text-xs text-muted-foreground">{ehFilho ? "↳" : idx + 1}</td>

                        {/* Produto — código */}
                        <td className="px-2 py-1.5 font-mono text-xs text-muted-foreground">
                          {row.codigo || "—"}
                          {ehFilho && (
                            <span className="ml-1 inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground" title="Componente: decompõe o preço do item pai — não movimenta estoque nem financeiro">
                              comp.
                            </span>
                          )}
                        </td>

                        {/* Descrição — search cell */}
                        <td className="px-2 py-1.5">
                          <ProdSearchCell
                            rowKey={row._key}
                            value={prodSearch}
                            produtos={produtos}
                            onSelect={selectProduto}
                            onClear={(key) => {
                              updateItem(key, "itemId", "");
                              updateItem(key, "codigo", "");
                              updateItem(key, "descricao", "");
                              setProdSearchMap((prev) => ({ ...prev, [key]: "" }));
                            }}
                          />
                        </td>

                        {/* Local Estoque — only in Por Item mode */}
                        {modoLocalEstoque === "POR_ITEM" && (
                          <td className="px-2 py-1.5">
                            {ehFilho ? (
                              <span className="text-xs text-muted-foreground/40">—</span>
                            ) : (
                            <ComboboxWithCreate
                              value={row.localEstoqueId}
                              onChange={(v) => updateItem(row._key, "localEstoqueId", v)}
                              noneLabel="—"
                              menuMinWidth={360}
                              triggerClassName={cn("h-7 rounded text-xs min-w-[11rem]", !row.localEstoqueId && "border-red-400 bg-danger/10 text-danger")}
                              options={locaisEstoque.map((l) => ({ value: l.id, label: l.nome }))}
                            />
                            )}
                          </td>
                        )}

                        {/* TES — preset de comportamento; preenche as flags da linha */}
                        {modoTes === "POR_ITEM" && (
                          <td className="px-2 py-1.5">
                            {ehFilho ? (
                              <span className="text-xs text-muted-foreground/40">—</span>
                            ) : (
                            <ComboboxWithCreate
                              value={row.tesId}
                              onChange={(v) => applyTes(row._key, v)}
                              noneLabel="— TES —"
                              menuMinWidth={420}
                              triggerClassName={cn("h-7 rounded text-xs min-w-[11rem]", !row.tesId && "border-red-400 bg-danger/10 text-danger")}
                              options={tesList.map((t) => ({ value: t.id, label: `${t.codigo} ${t.nome}` }))}
                            />
                            )}
                          </td>
                        )}

                        {/* Centro de custo — obrigatório; não classifica destino */}
                        {modoCentro === "POR_ITEM" && (
                          <td className="px-2 py-1.5">
                            {ehFilho ? (
                              <span className="text-xs text-muted-foreground/40">—</span>
                            ) : (
                            <ComboboxWithCreate
                              value={row.centroCustoId}
                              onChange={(v) => updateItem(row._key, "centroCustoId", v)}
                              noneLabel="—"
                              menuMinWidth={420}
                              triggerClassName={cn("h-7 rounded text-xs min-w-[12rem]", !row.centroCustoId && "border-red-400 bg-danger/10 text-danger")}
                              options={[...centrosCusto].sort((a, b) => (a.grupoCentroCusto?.nome ?? "ZZZ").localeCompare(b.grupoCentroCusto?.nome ?? "ZZZ") || a.codigo.localeCompare(b.codigo, undefined, { numeric: true })).map((cc) => ({ value: cc.id, label: `${cc.codigo} - ${cc.nome}`, group: cc.grupoCentroCusto?.nome ?? "Sem grupo" }))}
                            />
                            )}
                          </td>
                        )}

                        {/* Natureza da linha — classificação gerencial (rateio do CP) */}
                        {modoNatureza === "POR_ITEM" && (
                          <td className="px-2 py-1.5">
                            {ehFilho ? (
                              <span className="text-xs text-muted-foreground/40">—</span>
                            ) : (
                            <ComboboxWithCreate
                              value={row.naturezaFinanceiraId}
                              onChange={(v) => updateItem(row._key, "naturezaFinanceiraId", v)}
                              noneLabel="—"
                              menuMinWidth={420}
                              triggerClassName="h-7 rounded text-xs min-w-[12rem]"
                              options={naturezaOptions}
                            />
                            )}
                          </td>
                        )}

                        {/* U.M. — unidade de compra (base ou alternativa). A conversão
                            p/ a unidade de estoque é feita na conclusão da conferência. */}
                        <td className="px-2 py-1.5">
                          {unidadesItem && unidadesItem.length > 1 ? (
                            <div className="flex flex-col gap-0.5">
                              <SelectMenu
                                value={row.unidadeId}
                                options={unidadesItem.map((u) => ({
                                  value: u.unidadeId,
                                  label: u.base ? u.sigla : `${u.sigla} (×${u.fator})`,
                                }))}
                                onChange={(v) => updateItem(row._key, "unidadeId", v)}
                                triggerClassName={cn("h-7 text-xs", !unidadeSel?.base && "border-info text-info font-medium")}
                              />
                              {!unidadeSel?.base && qtdRecebida > 0 && (
                                <span className="text-[10px] text-muted-foreground leading-tight">
                                  = {(qtdRecebida * fatorSel).toLocaleString("pt-BR")} {baseSigla}
                                  {vlrUnitNum > 0 && ` · ${formatBRL(vlrUnitNum / fatorSel)}/${baseSigla}`}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">{row.unidadeMedida || "—"}</span>
                          )}
                        </td>

                        {/* Qtd. Pedida */}
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            step="0.001"
                            min="0"
                            value={row.quantidadePedida}
                            onChange={(e) => updateItem(row._key, "quantidadePedida", e.target.value)}
                            className="w-20 ml-auto text-right h-7 text-xs"
                          />
                        </td>

                        {/* Qtd. Recebida */}
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            step="0.001"
                            min="0"
                            value={row.quantidadeRecebida}
                            onChange={(e) => updateItemAndCalc(row._key, "quantidadeRecebida", e.target.value)}
                            className="w-20 ml-auto text-right h-7 text-xs"
                          />
                        </td>

                        {/* Vlr. Unit */}
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.vlrUnitario}
                            onChange={(e) => updateItemAndCalc(row._key, "vlrUnitario", e.target.value)}
                            onBlur={() => perguntarPreco(row._key)}
                            className="w-24 ml-auto text-right h-7 text-xs"
                          />
                        </td>

                        {/* % Desc. */}
                        <td className="px-2 py-1.5">
                          <div className="relative w-20 ml-auto">
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              max="100"
                              value={row.desconto}
                              onChange={(e) => updateItemAndCalc(row._key, "desconto", e.target.value)}
                              className="w-20 text-right h-7 text-xs pr-5"
                            />
                            <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">%</span>
                          </div>
                        </td>

                        {/* Vlr. Total */}
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.vlrTotal}
                            onChange={(e) => updateItem(row._key, "vlrTotal", e.target.value)}
                            className="w-24 ml-auto text-right h-7 text-xs"
                          />
                        </td>

                        {/* Vlr. IPI */}
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.vlrIPI}
                            onChange={(e) => updateItem(row._key, "vlrIPI", e.target.value)}
                            className="w-24 ml-auto text-right h-7 text-xs"
                          />
                        </td>

                        {/* Vlr. ICMS */}
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.vlrICMS}
                            onChange={(e) => updateItem(row._key, "vlrICMS", e.target.value)}
                            className="w-24 ml-auto text-right h-7 text-xs"
                          />
                        </td>

                        {/* Status */}
                        <td className="px-2 py-1.5 text-center">
                          {ehFilho ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">Comp.</span>
                          ) : (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${itemStatus.cls}`}>
                              {itemStatus.label}
                            </span>
                          )}
                        </td>

                        {/* Ações: + componente (pais) / remover */}
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1.5">
                            {!ehFilho && row.itemId && (
                              <button
                                type="button"
                                onClick={() => addComponente(row._key)}
                                className="text-info hover:text-info/80 transition-colors text-sm font-medium"
                                title="Adicionar componente (decompõe o preço deste item — não movimenta estoque)"
                              >⊕</button>
                            )}
                            {itens.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeRow(row._key)}
                                className="text-muted-foreground hover:text-red-500 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
        </EtapaSecao>

        {/* ── Abas (rodapé estilo Protheus): Duplicatas | Totais | Local | Outros ── */}
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="flex items-center gap-1 border-b border-border bg-muted px-2 flex-wrap">
            {([
              { id: "duplicatas", label: "Duplicatas" },
              { id: "pagamento", label: "Pagamento" },
              { id: "totais", label: "Totais" },
              { id: "outros", label: "Outros" },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAba(t.id)}
                className={cn(
                  "relative px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors -mb-px border-b-2",
                  aba === t.id
                    ? "border-info text-info"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
              </button>
            ))}
            <div className="ml-auto pr-3 py-2.5 text-sm text-muted-foreground whitespace-nowrap">
              Vlr. Bruto: <b className="text-foreground">{formatBRL(vlrBruto)}</b>
            </div>
          </div>

          <div className="p-3">
            {/* ── Aba Duplicatas — mesmo padrão da tela de detalhe ─────────── */}
            {aba === "duplicatas" && (
              <DuplicatasTab
                titulosReais={[]}
                preview={duplicatasPreview}
                condicaoNome={condicaoNomeAtual}
                fornecedorNome={selectedFornecedor?.nomeFantasia || selectedFornecedor?.razaoSocial || null}
                parcelasCustom={parcelasCustom}
                onParcelasCustomChange={setParcelasCustom}
                headerControls={
                  <>
                    <div className="space-y-1">
                      <span className="flex items-center gap-1.5">
                        <Label className={ROTULO}>Condição de Pagamento</Label>
                        <InfoHint>A condição estrutura o <b>prazo</b> do negócio (à vista, parcelado, sem vencimento).</InfoHint>
                      </span>
                      <ComboboxWithCreate
                        value={condicaoPagamentoId}
                        onChange={(v) => setCondicaoPagamentoId(v)}
                        noneLabel={vinculadoPedido ? "— Herdar do pedido / à vista —" : "— À vista —"}
                        triggerClassName="h-9 rounded-md"
                        options={condicoes.map((c) => ({ value: c.id, label: c.nome }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="flex items-center gap-1.5">
                        <Label className={ROTULO}>Forma de Pagamento (prevista)</Label>
                        <InfoHint>A forma é o <b>meio de quitação</b> (PIX, dinheiro, permuta…) — <b>permuta</b> substitui dinheiro por bens/serviços, total ou parcialmente.</InfoHint>
                      </span>
                      <ComboboxWithCreate
                        value={formaPagamentoId}
                        onChange={setFormaPagamentoId}
                        noneLabel="— Definir na baixa —"
                        triggerClassName="h-9 rounded-md"
                        options={formasPagamento.filter((f) => f.ativo !== false).map((f) => ({ value: f.id, label: f.nome }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="flex items-center gap-1.5">
                        <Label className={ROTULO}>Natureza Financeira (prevista)</Label>
                        <InfoHint>
                          Em compras de <b>estoque</b>, a natureza é só classificação gerencial (default do título; pode ser rateada na baixa) — a contabilização da entrada vem do <b>estoque/local</b>.
                        </InfoHint>
                      </span>
                      {modoNatureza === "POR_ITEM" ? (
                        <Input value="Definida por item (coluna Natureza nos itens)" readOnly className="bg-muted h-9 text-xs" />
                      ) : (
                        <NaturezaCombobox
                          value={naturezaFinanceiraId}
                          onChange={applyNaturezaGlobal}
                          naturezas={naturezas}
                          placeholder="— Selecionar natureza —"
                        />
                      )}
                    </div>
                  </>
                }
              />
            )}

            {/* ── Aba Pagamento (já realizado — entrada/sinal da fatura) ──── */}
            {aba === "pagamento" && (
              <div className="max-w-2xl space-y-3">
                <span className="flex items-center gap-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pagamento já realizado</Label>
                  <InfoHint>Na conclusão vira um título <b>quitado</b> (baixado nessa data, saindo da conta) e as parcelas da condição incidem só sobre o <b>restante</b> — a aba Duplicatas reflete na hora.</InfoHint>
                </span>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div className="space-y-1">
                    <Label className={ROTULO}>Valor pago</Label>
                    <Input type="number" step="0.01" min="0" value={valorPagoAntecipado}
                      onChange={(e) => setValorPagoAntecipado(e.target.value)}
                      placeholder="0,00" className="h-9 text-right" />
                  </div>
                  <div className="space-y-1">
                    <Label className={ROTULO}>Data do pagamento</Label>
                    <DatePicker value={dataPagoAntecipado} onChange={setDataPagoAntecipado} triggerClassName="h-9" />
                  </div>
                  <div className="space-y-1">
                    <Label className={ROTULO}>Forma</Label>
                    <ComboboxWithCreate
                      value={formaPagoAntecipadoId}
                      onChange={setFormaPagoAntecipadoId}
                      noneLabel="—"
                      triggerClassName="h-9 rounded-md"
                      menuMinWidth={340}
                      options={formasPagamento.filter((f) => f.ativo !== false && f.tipo !== "PERMUTA").map((f) => ({ value: f.id, label: f.nome }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className={ROTULO}>Conta de saída</Label>
                    <ComboboxWithCreate
                      value={contaPagoAntecipadoId}
                      onChange={setContaPagoAntecipadoId}
                      noneLabel="—"
                      triggerClassName={cn("h-9 rounded-md", parseFloat(valorPagoAntecipado) > 0 && !contaPagoAntecipadoId && "border-red-400 bg-danger/10")}
                      menuMinWidth={340}
                      options={contasBancarias.map((c) => ({ value: c.id, label: c.nome }))}
                    />
                  </div>
                </div>
                {/* Resumo — mesma conta da prévia das Duplicatas */}
                <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs grid grid-cols-3 gap-2">
                  <div><span className="block text-[10px] uppercase tracking-wide text-muted-foreground/70">A pagar</span><span className="text-foreground font-medium">{formatBRL(duplicatasPreview.valor)}</span></div>
                  <div><span className="block text-[10px] uppercase tracking-wide text-muted-foreground/70">Já pago</span><span className="text-success font-medium">{formatBRL(duplicatasPreview.entradaPaga?.valor ?? 0)}</span></div>
                  <div><span className="block text-[10px] uppercase tracking-wide text-muted-foreground/70">Restante a parcelar</span><span className="text-foreground font-medium">{formatBRL(duplicatasPreview.restante)}</span></div>
                </div>
              </div>
            )}

            {/* ── Aba Totais ──────────────────────────────────────────────── */}
            {aba === "totais" && (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                <div className="space-y-1.5">
                  <Label className={ROTULO}>Vlr. Mercadoria</Label>
                  <Input value={formatBRL(vlrMercadoria)} readOnly className="bg-muted text-right font-medium" />
                </div>
                <div className="space-y-1.5">
                  <Label className={ROTULO}>Frete</Label>
                  <Input type="number" step="0.01" min="0" value={frete} onChange={(e) => setFrete(e.target.value)} placeholder="0,00" className="text-right" />
                </div>
                <div className="space-y-1.5">
                  <Label className={ROTULO}>Seguro</Label>
                  <Input type="number" step="0.01" min="0" value={seguro} onChange={(e) => setSeguro(e.target.value)} placeholder="0,00" className="text-right" />
                </div>
                <div className="space-y-1.5">
                  <Label className={ROTULO}>Despesas</Label>
                  <Input type="number" step="0.01" min="0" value={despesas} onChange={(e) => setDespesas(e.target.value)} placeholder="0,00" className="text-right" />
                </div>
                <div className="space-y-1.5">
                  <Label className={ROTULO}>Desconto</Label>
                  <Input type="number" step="0.01" min="0" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder="0,00" className="text-right" />
                </div>
                <div className="space-y-1.5">
                  <Label className={ROTULO}>Vlr. Bruto</Label>
                  <Input value={formatBRL(vlrBruto)} readOnly className="bg-info/10 text-right font-bold text-blue-900 border-info/30" />
                </div>
              </div>
            )}

            {/* ── Aba Outros ──────────────────────────────────────────────── */}
            {aba === "outros" && (
              <div className="space-y-1.5 max-w-xs">
                <Label className={ROTULO}>
                  Responsável pela Conferência <span className="text-red-500">*</span>
                </Label>
                <ComboboxWithCreate
                  value={usuarioResponsavelId}
                  onChange={(v) => {
                    setUsuarioResponsavelId(v);
                    setResponsavel(usuarios.find((u) => u.id === v)?.nome ?? "");
                  }}
                  placeholder="— Selecionar usuário —"
                  noneLabel="Selecionar usuário"
                  triggerClassName={cn("h-9 rounded-md", !usuarioResponsavelId && "border-red-300")}
                  options={usuarios.map((u) => ({ value: u.id, label: u.nome }))}
                />
              </div>
            )}
          </div>
        </div>

        {/* ── Actions ──────────────────────────────────────────────────────── */}
        <EtapaRodapeAcoes>
          <Button variant="outline" asChild>
            <Link href="/suprimentos/conferencias">Cancelar</Link>
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Incluindo..." : "Incluir"}
          </Button>
        </EtapaRodapeAcoes>
      </EtapaLayout>

      {/* ── Popup de escolha (vincular PC ou avulso) ──────────────────────── */}
      {choiceOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <h2 className="text-base font-semibold text-foreground">
                {choiceStep === "choose"
                  ? "Como deseja criar este documento?"
                  : "Vincular a um Pedido de Compra"}
              </h2>
              {/* Sem escape "silencioso": no passo de escolha o X fecha o
                  diálogo E a página (aba), pois ficar no formulário sem optar é
                  justamente o que queremos impedir; no passo de vínculo o X
                  apenas retorna à escolha. Assim o usuário é obrigado a optar
                  (vincular ou avulso) — ou fechar a página de vez. */}
              {choiceStep === "choose" ? (
                <button
                  type="button"
                  onClick={closeCurrentTab}
                  className="text-muted-foreground hover:text-muted-foreground"
                  aria-label="Fechar página"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setChoiceStep("choose"); setPedidoSearch(""); }}
                  className="text-muted-foreground hover:text-muted-foreground"
                  aria-label="Voltar"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {choiceStep === "choose" ? (
              <div className="p-5 space-y-3">
                <p className="text-sm text-muted-foreground">
                  Para evitar registros duplicados, informe se esta entrada vem de um Pedido de Compra.
                </p>

                {/* Vincular */}
                <button
                  type="button"
                  onClick={() => setChoiceStep("vincular")}
                  className="w-full flex items-start gap-3 p-4 rounded-xl border border-info/30 bg-info/10 hover:bg-info/15 text-left transition-colors"
                >
                  <Link2 className="w-5 h-5 text-info mt-0.5 shrink-0" />
                  <span>
                    <span className="block text-sm font-semibold text-info">
                      Vincular a um Pedido de Compra
                    </span>
                    <span className="block text-xs text-info mt-0.5">
                      Puxa fornecedor e itens do PC e dá baixa automática na Solicitação e no Pedido ao concluir.
                    </span>
                  </span>
                </button>

                {/* Avulso */}
                <button
                  type="button"
                  onClick={() => { setAvulsoConfirmed(true); closeChoice(); }}
                  className="w-full flex items-start gap-3 p-4 rounded-xl border border-border bg-card hover:bg-muted text-left transition-colors"
                >
                  <FileText className="w-5 h-5 text-muted-foreground mt-0.5 shrink-0" />
                  <span>
                    <span className="block text-sm font-semibold text-foreground">
                      Não, é um documento avulso
                    </span>
                    <span className="block text-xs text-muted-foreground mt-0.5">
                      Entrada sem Pedido de Compra. Você preenche fornecedor e itens manualmente.
                    </span>
                  </span>
                </button>
              </div>
            ) : (
              <div>
                {/* Search */}
                <div className="p-4 border-b border-border">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    <input
                      autoFocus
                      type="text"
                      value={pedidoSearch}
                      onChange={(e) => setPedidoSearch(e.target.value)}
                      placeholder="Buscar compra ou fornecedor… (ou escolha abaixo)"
                      className="w-full pl-8 pr-3 h-9 text-sm border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Lista agrupada por fornecedor (componente compartilhado) */}
                <PcLinkList
                  pedidoOptions={pedidoOptions}
                  pedidoGroups={pedidoGroups}
                  loading={pedidoLoading}
                  searchActive={!!pedidoSearch.trim()}
                  expandedPcs={expandedPcs}
                  onToggleExpand={toggleExpand}
                  onSelect={(p) => { selectPedido(p); closeChoice(); }}
                  maxHeightClass="max-h-72"
                />

                {/* Footer */}
                <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted">
                  <button
                    type="button"
                    onClick={() => { setChoiceStep("choose"); setPedidoSearch(""); }}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    ← Voltar
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAvulsoConfirmed(true); closeChoice(); }}
                    className="text-xs text-muted-foreground hover:text-foreground underline"
                  >
                    É um documento avulso
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {createdDialog}
    </div>
  );
}

// ── Lista de PCs para vincular (compartilhada) ───────────────────────────────
// Mesma UI usada no popover do botão "Vincular PC" e no popup de escolha:
// agrupada por fornecedor, com nº/itens/valor e expandir para ver os itens.
function PcLinkList({
  pedidoOptions,
  pedidoGroups,
  loading,
  searchActive,
  expandedPcs,
  onToggleExpand,
  onSelect,
  maxHeightClass = "max-h-72",
}: {
  pedidoOptions: PedidoOption[];
  pedidoGroups: { nome: string; pedidos: PedidoOption[] }[];
  loading: boolean;
  searchActive: boolean;
  expandedPcs: Set<string>;
  onToggleExpand: (id: string) => void;
  onSelect: (p: PedidoOption) => void;
  maxHeightClass?: string;
}) {
  return (
    <div className={cn(maxHeightClass, "overflow-y-auto")}>
      {loading && pedidoOptions.length === 0 ? (
        <p className="px-4 py-4 text-xs text-muted-foreground italic text-center">Carregando…</p>
      ) : pedidoOptions.length === 0 ? (
        <p className="px-4 py-4 text-xs text-muted-foreground italic text-center">
          {searchActive ? "Nenhum resultado." : "Nenhum Pedido de Compra em aberto para vincular."}
        </p>
      ) : pedidoGroups.map((g) => (
        <div key={g.nome}>
          <div className="px-4 py-1.5 bg-muted border-b border-border">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              {g.nome}
            </span>
          </div>
          {g.pedidos.map((p) => {
            const expanded = expandedPcs.has(p.id);
            return (
              <div key={p.id} className="border-b border-gray-50 last:border-0">
                <div className="flex items-stretch">
                  <button
                    type="button"
                    onClick={() => onSelect(p)}
                    className="flex-1 flex items-center justify-between px-4 py-2.5 text-sm hover:bg-info/10 text-left transition-colors"
                  >
                    <span className="flex flex-col items-start">
                      <span className="font-mono font-semibold text-foreground">{p.numero}</span>
                    </span>
                    <span className="flex items-center gap-2 text-xs">
                      <span className="text-muted-foreground">
                        {p.itens.length} {p.itens.length === 1 ? "item" : "itens"}
                      </span>
                      <span className="font-semibold text-foreground">
                        {p.valorTotal != null ? formatBRL(decimalToNumber(p.valorTotal)) : "—"}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onToggleExpand(p.id); }}
                    className="px-3 text-muted-foreground hover:text-muted-foreground hover:bg-muted"
                    aria-label={expanded ? "Ocultar itens" : "Ver itens"}
                  >
                    <ChevronRight className={cn("w-4 h-4 transition-transform", expanded && "rotate-90")} />
                  </button>
                </div>
                {expanded && (
                  <ul className="px-4 pb-2.5 pt-0.5 bg-muted/60 space-y-1">
                    {p.itens.map((it) => (
                      <li key={it.id} className="flex items-baseline gap-2 text-xs text-muted-foreground">
                        <span className="font-mono text-muted-foreground shrink-0 w-24 text-right">
                          {decimalToNumber(it.quantidade)} {it.item.unidadeMedida}
                        </span>
                        <span className="font-mono text-muted-foreground shrink-0">{it.item.codigo}</span>
                        <span className="truncate">{it.item.descricao}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
