"use client";

import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import EscClose from "@/components/shared/EscClose";
import NovoPedidoButton from "@/components/pedidos-venda/NovoPedidoButton";
import StatusBadge from "@/components/shared/StatusBadge";
import StatusDimBadges from "@/components/pedidos-venda/StatusDimBadges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import DateRangePicker from "@/components/shared/DateRangePicker";
import { formatBRL, formatDate, decimalToNumber, cn } from "@/lib/utils";
import { useColumnOrder } from "@/lib/use-column-order";
import { useColumnVisibility } from "@/lib/use-column-visibility";
import ColumnConfigurator, { ColDef } from "@/components/shared/ColumnConfigurator";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import {
  Search, X, LayoutList, Kanban, Loader2,
  ChevronDown as ChevronDownIcon, CalendarDays, Download, Check,
  ShoppingCart, AlertTriangle, Trash2, Shuffle, Truck,
  ArrowUp, ArrowDown, ArrowUpDown, CircleDot, FileX,
  ChevronLeft, ChevronRight, MoreHorizontal, Plus,
} from "lucide-react";
import EmpresaTag from "@/components/shared/EmpresaTag";
import { useFilterBar, FilterBarToggle, FilterBarChips, CHIP_TRIGGER, type FiltroChip } from "@/components/shared/FilterBar";

// ── Types ─────────────────────────────────────────────────────────────────────
type PedidoRow = {
  empresaId?: string;
  id: string;
  numero: string;
  numeroOrcamento: string | null;
  status: string;
  statusEntrega?: string | null;
  statusFinanceiro?: string | null;
  dataEmissao: string;
  dataEntrega: string | null;
  valorTotal: unknown;
  condicaoPagamento: string | null;
  cliente: { id: string; razaoSocial: string; nomeFantasia: string | null };
  vendedor?: { id: string; nome: string } | null;
  minutas?: { numeroFisico: string | null }[];
  estoqueOrigemEmpresaId?: string | null;
  estoqueOrigemEmpresa?: { id: string; razaoSocial: string; nomeFantasia: string | null } | null;
  pedidoVendaOrigemId?: string | null;
  pedidoVendaOrigem?: { id: string; numero: string; empresa: { id: string; razaoSocial: string; nomeFantasia: string | null } | null } | null;
  _count?: { minutas: number };
};

type ItemPendente = {
  codigo: string; descricao: string; unidade: string;
  pedida: number; entregue: number; pendente: number;
};

// ── Constants ─────────────────────────────────────────────────────────────────
const FILTER_KEY = "erp:pedidos-venda:filters:v2";

const STATUS_COLS: { key: string; label: string; color: string; bg: string; border: string; dot: string }[] = [
  { key: "ORCAMENTO",   label: "Orçamento",   color: "text-muted-foreground",    bg: "bg-muted",    border: "border-border",   dot: "bg-gray-400"   },
  { key: "CONFIRMADO",  label: "Confirmado",  color: "text-info",    bg: "bg-info/10",    border: "border-info/30",   dot: "bg-blue-500"   },
  { key: "EM_AGENDAMENTO", label: "Em Agendamento", color: "text-violet-700 dark:text-violet-300", bg: "bg-violet-50 dark:bg-violet-500/15", border: "border-violet-200 dark:border-violet-500/30", dot: "bg-violet-500" },
  { key: "CONCLUIDO",   label: "Concluído",   color: "text-success", bg: "bg-success/10", border: "border-success/30",dot: "bg-emerald-600"},
  { key: "CANCELADO",   label: "Cancelado",   color: "text-red-500",     bg: "bg-danger/10",     border: "border-danger/30",    dot: "bg-red-400"    },
];

const STATUS_OPTIONS = STATUS_COLS.map((s) => ({ value: s.key, label: s.label }));

// Ordenação por CLIQUE no cabeçalho (Número/Emissão/Total): o 1º clique aplica
// a direção padrão do campo, o 2º inverte; a seta no th indica a direção. O
// sortKey continua persistido junto dos filtros (localStorage por usuário).
const SORTABLE: Record<string, { asc: string; desc: string; padrao: "asc" | "desc" }> = {
  numero:      { asc: "numero_asc",      desc: "numero_desc",      padrao: "asc" },
  dataEmissao: { asc: "dataEmissao_asc", desc: "dataEmissao_desc", padrao: "desc" },
  valorTotal:  { asc: "total_asc",       desc: "total_desc",       padrao: "desc" },
};

// ── Filter types ──────────────────────────────────────────────────────────────
type FilterOp = "is" | "is_not";
type Filters = {
  search:    string;
  statuses:  string[];
  statusOp:  FilterOp;
  sortKey:   string;
  view:      "list" | "kanban";
  dateFrom:  string;
  dateTo:    string;
  groupBy:   "none" | "date" | "status";
  semOrcamento: boolean;
  aOrdem:    boolean;
};

function loadFilters(): Filters {
  const base: Filters = { search: "", statuses: [], statusOp: "is_not", sortKey: "dataEmissao_desc", view: "list", dateFrom: "", dateTo: "", groupBy: "none", semOrcamento: false, aOrdem: false };
  if (typeof window === "undefined") return base;
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (raw) {
      const f = JSON.parse(raw) as Partial<Filters> & { groupByDate?: boolean };
      return {
        search:   f.search   ?? "",
        statuses: Array.isArray(f.statuses) ? f.statuses : [],
        statusOp: f.statusOp === "is" ? "is" : "is_not",
        sortKey:  f.sortKey  ?? "dataEmissao_desc",
        view:     f.view === "kanban" ? "kanban" : "list",
        dateFrom: f.dateFrom ?? "",
        dateTo:   f.dateTo   ?? "",
        groupBy:  f.groupBy === "date" || f.groupBy === "status" ? f.groupBy : (f.groupByDate === true ? "date" : "none"),
        semOrcamento: f.semOrcamento === true,
        aOrdem:   f.aOrdem === true,
      };
    }
  } catch {}
  return base;
}

function saveFilters(f: Filters) {
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch {}
}

// ── Column definitions ────────────────────────────────────────────────────────
const COLS: ColDef<PedidoRow>[] = [
  {
    id: "numero",
    label: "Número",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 font-mono text-xs font-semibold text-foreground",
    render: (p) => p.numero,
  },
  {
    id: "cliente",
    label: "Cliente",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 max-w-[220px]",
    render: (p) => (
      <div>
        <div className="font-medium text-foreground text-sm">{p.cliente.razaoSocial}</div>
        {p.cliente.nomeFantasia && (
          <div className="text-xs text-muted-foreground">{p.cliente.nomeFantasia}</div>
        )}
        {p.vendedor && (
          <div className="text-[11px] text-muted-foreground">Vendedor: {p.vendedor.nome}</div>
        )}
      </div>
    ),
  },
  {
    id: "numeroOrcamento",
    label: "Nº Orçamento",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-muted-foreground text-sm",
    render: (p) => p.numeroOrcamento || <span className="text-muted-foreground/60">—</span>,
  },
  {
    id: "status",
    label: "Status",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3",
    render: (p) => (
      <div className="flex flex-col items-start gap-1">
        <StatusBadge status={p.status} />
        <StatusDimBadges entrega={p.statusEntrega} financeiro={p.statusFinanceiro} />
      </div>
    ),
  },
  {
    id: "tipoVenda",
    label: "Tipo",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3",
    render: (p) => p.estoqueOrigemEmpresaId ? (
      <span className="inline-flex flex-col items-start gap-0.5">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-100 dark:bg-violet-500/25 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30">
          <Shuffle className="w-3 h-3" /> À ordem
        </span>
        {p.estoqueOrigemEmpresa && (
          <span className="text-[11px] text-muted-foreground">
            de {p.estoqueOrigemEmpresa.nomeFantasia || p.estoqueOrigemEmpresa.razaoSocial}
          </span>
        )}
      </span>
    ) : p.pedidoVendaOrigemId ? (
      <span className="inline-flex flex-col items-start gap-0.5">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-100 dark:bg-violet-500/25 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30">
          <Truck className="w-3 h-3" /> Entrega à ordem
        </span>
        {p.pedidoVendaOrigem?.empresa && (
          <span className="text-[11px] text-muted-foreground">
            de {p.pedidoVendaOrigem.empresa.nomeFantasia || p.pedidoVendaOrigem.empresa.razaoSocial}
          </span>
        )}
      </span>
    ) : (
      <span className="text-xs text-muted-foreground/60">Normal</span>
    ),
  },
  {
    id: "dataEmissao",
    label: "Emissão",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-muted-foreground text-sm",
    render: (p) => formatDate(p.dataEmissao),
  },
  {
    id: "dataEntrega",
    label: "Conclusão",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground hidden lg:table-cell",
    tdClass: "px-4 py-3 text-muted-foreground text-sm hidden lg:table-cell",
    render: (p) => p.dataEntrega ? formatDate(p.dataEntrega) : "—",
  },
  {
    id: "condicaoPagamento",
    label: "Cond. Pagamento",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground hidden xl:table-cell",
    tdClass: "px-4 py-3 text-muted-foreground text-sm hidden xl:table-cell",
    render: (p) => p.condicaoPagamento ?? <span className="text-muted-foreground/60">—</span>,
  },
  {
    id: "minutas",
    label: "Minutas",
    thClass: "text-center px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-center",
    render: (p) => {
      const n = p._count?.minutas ?? 0;
      if (n === 0) return <span className="text-muted-foreground/60 text-xs">—</span>;
      return (
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-info/15 text-info text-xs font-semibold">
          {n}
        </span>
      );
    },
  },
  {
    id: "valorTotal",
    label: "Total",
    thClass: "text-right px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-right font-semibold text-foreground",
    render: (p) => formatBRL(decimalToNumber(p.valorTotal)),
  },
];

// ── StatusFilterChip ──────────────────────────────────────────────────────────
function StatusFilterChip({
  selected, op, onChange, onOpChange, onClear,
}: {
  selected: string[];
  op: FilterOp;
  onChange: (v: string[]) => void;
  onOpChange: (op: FilterOp) => void;
  onClear: () => void;
}) {
  const [open, setOpen]           = useState(false);
  const [showOpMenu, setShowOpMenu] = useState(false);
  const [mounted, setMounted]     = useState(false);
  const btnRef  = useRef<HTMLDivElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);
  const opRef   = useRef<HTMLButtonElement>(null);
  const [pos, setPos]     = useState<{ top: number; left: number; width: number } | null>(null);
  const [opPos, setOpPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    function handle(e: MouseEvent) {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || dropRef.current?.contains(t)) return;
      setOpen(false); setShowOpMenu(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  }

  const active  = selected.length > 0;
  const opLabel = op === "is" ? "é" : "não é";

  return (
    <div ref={btnRef} className="relative inline-flex items-center">
      <div className={cn(
        "inline-flex items-center h-8 rounded-full border text-sm font-medium transition-colors cursor-pointer select-none",
        active
          ? "border-blue-400 bg-info/10 text-info"
          : "border-border bg-card text-muted-foreground hover:border-border hover:text-foreground"
      )}>
        <button
          type="button"
          onClick={() => {
            const r = btnRef.current?.getBoundingClientRect();
            if (r) setPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 240) });
            setOpen((p) => !p); setShowOpMenu(false);
          }}
          className="pl-3 pr-1 h-full flex items-center gap-1.5 rounded-l-full"
        >
          <span className={cn("text-xs font-semibold", active ? "text-blue-500" : "text-muted-foreground")}>Status</span>
          {active && (
            <>
              <button
                ref={opRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = opRef.current?.getBoundingClientRect();
                  if (r) setOpPos({ top: r.bottom + 4, left: r.left });
                  setShowOpMenu((p) => !p); setOpen(false);
                }}
                className="px-1 py-0.5 rounded hover:bg-info/15 text-info text-xs font-medium"
              >
                {opLabel}
              </button>
              <span className="text-blue-500 text-xs">
                {selected.length === 1
                  ? STATUS_OPTIONS.find((o) => o.value === selected[0])?.label
                  : `${selected.length} selecionados`}
              </span>
            </>
          )}
          <ChevronDownIcon className={cn("w-3 h-3 ml-0.5 transition-transform", open && "rotate-180", active ? "text-blue-400" : "text-muted-foreground")} />
        </button>
        {active && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClear(); setOpen(false); }}
            className="pr-2 pl-0.5 h-full flex items-center rounded-r-full hover:text-blue-900"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {mounted && showOpMenu && opPos && createPortal(
        <div style={{ position: "fixed", top: opPos.top, left: opPos.left, zIndex: 9999 }}
          className="bg-card border border-border rounded-xl shadow-lg py-1 min-w-[100px]">
          {(["is", "is_not"] as FilterOp[]).map((o) => (
            <button key={o} type="button" onClick={() => { onOpChange(o); setShowOpMenu(false); }}
              className={cn("w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2", op === o && "text-info font-medium")}>
              {op === o && <Check className="w-3.5 h-3.5 shrink-0" />}
              {o === "is" ? "É" : "Não é"}
            </button>
          ))}
        </div>,
        document.body
      )}

      {mounted && open && pos && createPortal(
        <div ref={dropRef} style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width, zIndex: 9999 }}
          className="bg-card border border-border rounded-xl shadow-xl overflow-hidden">
          <div className="flex border-b border-border">
            {(["is", "is_not"] as FilterOp[]).map((o) => (
              <button key={o} type="button" onClick={() => onOpChange(o)}
                className={cn("flex-1 py-2 text-xs font-semibold transition-colors", op === o ? "bg-info/10 text-info" : "text-muted-foreground hover:bg-muted")}>
                {o === "is" ? "É" : "Não é"}
              </button>
            ))}
          </div>
          <div className="py-1">
            {STATUS_OPTIONS.map((opt) => {
              const checked = selected.includes(opt.value);
              return (
                <button key={opt.value} type="button" onClick={() => toggle(opt.value)}
                  className={cn("w-full flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted transition-colors text-left", checked && "bg-info/10")}>
                  <span className={cn("w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors", checked ? "bg-blue-600 border-blue-600" : "border-border")}>
                    {checked && <Check className="w-3 h-3 text-white" />}
                  </span>
                  <StatusBadge status={opt.value} />
                </button>
              );
            })}
          </div>
          {selected.length > 0 && (
            <div className="border-t border-border px-3 py-2">
              <button type="button" onClick={() => { onClear(); setOpen(false); }}
                className="text-xs text-muted-foreground hover:text-muted-foreground transition-colors">
                Limpar seleção
              </button>
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

// ── Kanban (mesmo padrão do Fluxo de Compras) ─────────────────────────────────
// Cor da etiqueta de cada coluna (hex: o fundo usa a mesma cor com alfa 1f).
const KANBAN_COR: Record<string, string> = { ORCAMENTO: "#9ca3af", CONFIRMADO: "#3b82f6", EM_AGENDAMENTO: "#8b5cf6", CONCLUIDO: "#22c55e" };
const KANBAN_DONO: Record<string, string> = { ORCAMENTO: "Vendedor (fechar com o cliente)", CONFIRMADO: "Logística (agendar a entrega)", EM_AGENDAMENTO: "Expedição (entregar)", CONCLUIDO: "" };
const DIAS_ALERTA_PEDIDO = 7;
const diasDesdePedido = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const hojeIso = () => new Date().toISOString().slice(0, 10);
const pedidoAtrasado = (p: PedidoRow) => !!p.dataEntrega && p.status !== "CONCLUIDO" && p.dataEntrega.slice(0, 10) < hojeIso();
const medianaPedido = (d: number[]) => { if (!d.length) return 0; const o = [...d].sort((x, y) => x - y); const m = Math.floor(o.length / 2); return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2); };
// Situação usada no filtro da coluna (entrega × financeiro).
const SITUACAO_PEDIDO: Record<string, { label: string; cor: string }> = {
  ATRASADO: { label: "Entrega atrasada", cor: "bg-red-500" },
  PENDENTE: { label: "Entrega pendente", cor: "bg-gray-400" },
  PARCIAL: { label: "Entrega parcial", cor: "bg-amber-500" },
  ENTREGUE: { label: "Entregue", cor: "bg-emerald-500" },
};
const situacaoPedido = (p: PedidoRow) => pedidoAtrasado(p) ? "ATRASADO" : (p.statusEntrega ?? "PENDENTE");

function KanbanCard({
  p, onClick, onDragStart, onDragEnd, isDragging,
}: {
  p: PedidoRow;
  onClick: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  isDragging: boolean;
}) {
  const concluido = p.status === "CONCLUIDO";
  const dias = diasDesdePedido(p.dataEmissao);
  const atrasado = pedidoAtrasado(p);
  const tempo = `Emitido há ${dias} d${p.dataEntrega ? ` · Entrega ${formatDate(p.dataEntrega)}` : ""}`;
  const aOrdem = !!p.estoqueOrigemEmpresaId;
  const entregaOrdem = !aOrdem && !!p.pedidoVendaOrigemId;
  const parcial = p.statusEntrega === "PARCIAL";
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter") onClick(); }}
      className={cn(
        "bg-card rounded-lg border border-border px-3 py-2.5 shadow-sm cursor-pointer transition-colors hover:border-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isDragging && "opacity-40",
      )}
    >
      {(aOrdem || entregaOrdem || parcial || (p.statusFinanceiro && p.statusFinanceiro !== "NAO_FATURADO")) && (
        <div className="flex flex-wrap gap-1 mb-1.5">
          {aOrdem && <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-px text-[10px] font-semibold bg-violet-500/15 text-violet-600 dark:text-violet-300"><Shuffle className="w-2.5 h-2.5" /> À ordem</span>}
          {entregaOrdem && <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-px text-[10px] font-semibold bg-violet-500/15 text-violet-600 dark:text-violet-300"><Truck className="w-2.5 h-2.5" /> Entrega à ordem</span>}
          {parcial && <span className="rounded px-1.5 py-px text-[10px] font-semibold bg-warning/15 text-warning">Entrega parcial</span>}
          {p.statusFinanceiro === "A_RECEBER" && <span className="rounded px-1.5 py-px text-[10px] font-medium bg-info/15 text-info">A receber</span>}
          {p.statusFinanceiro === "PARCIAL" && <span className="rounded px-1.5 py-px text-[10px] font-medium bg-warning/15 text-warning">Recebido parcial</span>}
          {p.statusFinanceiro === "RECEBIDO" && <span className="rounded px-1.5 py-px text-[10px] font-medium bg-success/15 text-success">Recebido</span>}
        </div>
      )}
      <div className="flex items-start gap-1.5">
        {concluido && <Check className="w-4 h-4 mt-0.5 shrink-0 text-success" />}
        <p className={cn("text-sm leading-snug flex-1 line-clamp-2", concluido ? "text-muted-foreground" : "text-foreground")} title={p.cliente.razaoSocial}>
          {p.cliente.nomeFantasia || p.cliente.razaoSocial}
        </p>
      </div>
      {p.condicaoPagamento && <p className="mt-0.5 text-xs text-muted-foreground truncate" title={p.condicaoPagamento}>{p.condicaoPagamento}</p>}
      <div className="flex items-center gap-2 mt-2 text-[11px] text-muted-foreground">
        <span className="font-mono">{p.numero}</span>
        <EmpresaTag empresaId={p.empresaId} />
        {concluido ? (
          p.dataEntrega && <span title={tempo}>{formatDate(p.dataEntrega)}</span>
        ) : atrasado ? (
          <span className="flex items-center gap-0.5 font-semibold text-danger" title={tempo}><CalendarDays className="w-3 h-3" />{formatDate(p.dataEntrega!)}</span>
        ) : p.dataEntrega ? (
          <span className="flex items-center gap-0.5" title={tempo}><CalendarDays className="w-3 h-3" />{formatDate(p.dataEntrega)}</span>
        ) : (
          <span className={cn(dias >= DIAS_ALERTA_PEDIDO && "text-warning")} title={tempo}>{dias === 0 ? "hoje" : `${dias} d`}</span>
        )}
        <span className="ml-auto font-semibold text-foreground">{formatBRL(decimalToNumber(p.valorTotal))}</span>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function PedidosVendaPage() {
  useTabTitle("Pedidos de Venda");
  const router = useRouter();
  const { user } = useSession();
  const isAdmin = user?.perfil === "ADMIN";

  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [delTarget, setDelTarget] = useState<PedidoRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<Filters>(loadFilters);

  // Paginação server-side: a tela pede só a página visível (filtros e ordenação
  // rodam no banco) — pedidos antigos nunca mais "somem" por teto de carga.
  const [pagina, setPagina] = useState(1);
  const [linhas, setLinhas] = usePersistedState<number>("comercial:pedidos-venda:linhas", 50);
  const [total, setTotal] = useState(0);
  // Totais do conjunto FILTRADO inteiro (grupos por data/status)
  const [resumo, setResumo] = useState<{ porStatus: { status: string; count: number; total: number }[]; porDia: { dia: string; count: number; total: number }[] } | null>(null);
  // Busca com debounce (não consulta o banco a cada tecla)
  const [buscaDebounced, setBuscaDebounced] = useState(() => loadFilters().search.trim());
  useEffect(() => {
    const t = setTimeout(() => setBuscaDebounced(filters.search.trim()), 300);
    return () => clearTimeout(t);
  }, [filters.search]);

  // Barra de filtros padrão (shared/FilterBar): funil na toolbar + linha de chips.
  const filterBar = useFilterBar("comercial:pedidos-venda:filtros", ["status"]);

  // ── Drag-and-drop state ───────────────────────────────────────────────────
  const [draggingId, setDraggingId]     = useState<string | null>(null);
  const [dragOverCol, setDragOverCol]   = useState<string | null>(null);
  const [blockModal, setBlockModal]     = useState<{ msg: string; pendentes: ItemPendente[] } | null>(null);
  const [menuColuna, setMenuColuna]     = useState<string | null>(null);
  const [filtroSituacao, setFiltroSituacao] = usePersistedState<Record<string, string | undefined>>("comercial:pedidos-venda:kanban-situacao", {});

  // Column order + visibility
  const [colOrder, setColOrder]          = useColumnOrder("pedidos-venda", COLS.map((c) => c.id));
  const [colVis, setColVis, showAllCols] = useColumnVisibility("pedidos-venda", COLS.map((c) => c.id));
  const orderedCols = colOrder
    .map((id) => COLS.find((c) => c.id === id))
    .filter((c): c is ColDef<PedidoRow> => c !== undefined && colVis[c.id] !== false);

  function updateFilters(partial: Partial<Filters>) {
    setFilters((prev) => {
      const next = { ...prev, ...partial };
      saveFilters(next);
      return next;
    });
    setPagina(1); // filtro novo recomeça da primeira página
  }

  // Clique no cabeçalho: aplica a direção padrão do campo; clicando de novo, inverte.
  function clicarOrdenacao(colId: string) {
    const s = SORTABLE[colId];
    if (!s) return;
    const proximo = filters.sortKey === s.asc ? s.desc
      : filters.sortKey === s.desc ? s.asc
      : s[s.padrao];
    updateFilters({ sortKey: proximo });
  }

  // Query string dos filtros atuais (compartilhada entre listagem e PDF).
  const buildParams = useCallback((page: number, limit: number) => {
    const p = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (buscaDebounced) p.set("q", buscaDebounced);
    if (filters.statuses.length > 0) { p.set("statuses", filters.statuses.join(",")); p.set("statusOp", filters.statusOp); }
    if (filters.dateFrom) p.set("dataDe", filters.dateFrom);
    if (filters.dateTo) p.set("dataAte", filters.dateTo);
    if (filters.semOrcamento) p.set("semOrcamento", "1");
    if (filters.aOrdem) p.set("aOrdem", "1");
    if (filters.sortKey) p.set("sort", filters.sortKey);
    return p;
  }, [buscaDebounced, filters.statuses, filters.statusOp, filters.dateFrom, filters.dateTo, filters.semOrcamento, filters.aOrdem, filters.sortKey]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Lista: só a página visível. Kanban: precisa do conjunto todo (pipeline
      // ativo) — teto de 1000, que o kanban não comporta visualmente mesmo.
      const kanban = filters.view === "kanban";
      const p = buildParams(kanban ? 1 : pagina, kanban ? 1000 : linhas);
      if (filters.groupBy !== "none") p.set("resumo", "1");
      const res = await fetch(`/api/pedidos-venda?${p.toString()}`);
      const json = await res.json();
      setPedidos(json.data ?? []);
      setTotal(json.total ?? 0);
      setResumo(json.resumo ?? null);
    } finally {
      setLoading(false);
    }
  }, [buildParams, pagina, linhas, filters.view, filters.groupBy]);

  useEffect(() => { load(); }, [load]);

  // ── Exclusão definitiva (somente ADMIN) ───────────────────────────────────
  async function confirmDelete() {
    if (!delTarget) return;
    setDeleting(true);
    setDelError(null);
    try {
      const res = await fetch(`/api/pedidos-venda/${delTarget.id}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setDelError(json.error ?? "Não foi possível excluir o pedido.");
        return;
      }
      setPedidos((prev) => prev.filter((p) => p.id !== delTarget.id));
      setDelTarget(null);
    } catch {
      setDelError("Erro de conexão ao excluir o pedido.");
    } finally {
      setDeleting(false);
    }
  }

  // Filtro e ordenação agora rodam no SERVIDOR — a página já chega pronta.
  const filtered = pedidos;

  // ── Kanban grouped ────────────────────────────────────────────────────────
  const kanbanGroups = useMemo(
    () => STATUS_COLS
      .filter((col) => col.key !== "CANCELADO") // Cancelado não aparece no kanban
      .map((col) => ({ ...col, items: filtered.filter((p) => p.status === col.key) }))
      .filter((col) => {
        if (filters.statuses.length === 0) return true;
        if (filters.statusOp === "is")     return  filters.statuses.includes(col.key);
        if (filters.statusOp === "is_not") return !filters.statuses.includes(col.key);
        return true;
      }),
    [filtered, filters.statuses, filters.statusOp]
  );

  // ── Agrupado (visão lista) — por data de emissão ou por status ────────────
  // Os ITENS são os da página atual; contagem e total do cabeçalho vêm do
  // resumo do servidor (conjunto filtrado inteiro, não só a página).
  const listGroups = useMemo(() => {
    if (filters.groupBy === "none") return [];
    const groups: { key: string; label: string; items: PedidoRow[]; count: number; total: number }[] = [];
    const index = new Map<string, number>();
    const push = (key: string, label: string, p: PedidoRow) => {
      let gi = index.get(key);
      if (gi === undefined) {
        gi = groups.length;
        index.set(key, gi);
        groups.push({ key, label, items: [], count: 0, total: 0 });
      }
      groups[gi].items.push(p);
      groups[gi].count += 1;
      groups[gi].total += decimalToNumber(p.valorTotal);
    };

    if (filters.groupBy === "status") {
      for (const p of filtered) {
        const col = STATUS_COLS.find((c) => c.key === p.status);
        push(p.status || "sem-status", col?.label ?? (p.status || "Sem status"), p);
      }
      const ordem = new Map(STATUS_COLS.map((c, i) => [c.key, i]));
      groups.sort((a, b) => (ordem.get(a.key) ?? 99) - (ordem.get(b.key) ?? 99));
      for (const g of groups) {
        const r = resumo?.porStatus.find((s) => s.status === g.key);
        if (r) { g.count = r.count; g.total = r.total; }
      }
    } else {
      for (const p of filtered) {
        const key = p.dataEmissao ? p.dataEmissao.slice(0, 10) : "sem-data";
        push(key, p.dataEmissao ? formatDate(p.dataEmissao) : "Sem data", p);
      }
      // Acumulado local (fallback sem resumo do servidor): orçamento/cancelado
      // não contam — mesmo critério do resumo server-side.
      for (const g of groups) { g.count = 0; g.total = 0; }
      for (const p of filtered) {
        if (p.status === "ORCAMENTO" || p.status === "CANCELADO") continue;
        const key = p.dataEmissao ? p.dataEmissao.slice(0, 10) : "sem-data";
        const g = groups.find((x) => x.key === key);
        if (g) { g.count += 1; g.total += decimalToNumber(p.valorTotal); }
      }
      // Mais recente para o mais antigo; "sem data" por último.
      groups.sort((a, b) =>
        a.key === "sem-data" ? 1 : b.key === "sem-data" ? -1 : b.key.localeCompare(a.key)
      );
      for (const g of groups) {
        const r = resumo?.porDia.find((d) => d.dia === g.key);
        if (r) { g.count = r.count; g.total = r.total; }
      }
    }
    return groups;
  }, [filtered, filters.groupBy, resumo]);

  // Chips da barra de filtros padrão (shared/FilterBar): o funil da toolbar
  // mostra/esconde a linha; filtro ativo mantém o funil azul mesmo escondido.
  const chipsFiltro: FiltroChip[] = [
    {
      key: "status", label: "Status",
      icon: <CircleDot className="w-4 h-4 text-muted-foreground" />,
      ativo: filters.statuses.length > 0,
      limpar: () => updateFilters({ statuses: [], statusOp: "is" }),
      render: () => (
        <StatusFilterChip
          selected={filters.statuses}
          op={filters.statusOp}
          onChange={(v) => updateFilters({ statuses: v })}
          onOpChange={(v) => updateFilters({ statusOp: v })}
          onClear={() => updateFilters({ statuses: [], statusOp: "is" })}
        />
      ),
    },
    {
      key: "periodo", label: "Período (emissão)",
      icon: <CalendarDays className="w-4 h-4 text-muted-foreground" />,
      ativo: Boolean(filters.dateFrom || filters.dateTo),
      limpar: () => updateFilters({ dateFrom: "", dateTo: "" }),
      render: () => (
        <DateRangePicker
          value={{ from: filters.dateFrom, to: filters.dateTo }}
          onChange={(r) => updateFilters({ dateFrom: r.from, dateTo: r.to })}
          placeholder="Período (emissão)"
          triggerClassName={CHIP_TRIGGER}
        />
      ),
    },
    {
      key: "semOrcamento", label: "Sem orçamento",
      icon: <FileX className="w-4 h-4 text-muted-foreground" />,
      ativo: filters.semOrcamento,
      limpar: () => updateFilters({ semOrcamento: false }),
      render: () => (
        <button
          type="button"
          onClick={() => updateFilters({ semOrcamento: !filters.semOrcamento })}
          className={cn(
            CHIP_TRIGGER,
            "inline-flex items-center gap-1.5 border font-medium transition-colors whitespace-nowrap",
            filters.semOrcamento
              ? "border-amber-300 bg-warning/10 text-warning"
              : "border-border bg-card text-muted-foreground hover:bg-muted"
          )}
          title="Mostrar só pedidos sem Nº de Orçamento"
        >
          Sem orçamento
        </button>
      ),
    },
    {
      key: "aOrdem", label: "À ordem",
      icon: <Shuffle className="w-4 h-4 text-muted-foreground" />,
      ativo: filters.aOrdem,
      limpar: () => updateFilters({ aOrdem: false }),
      render: () => (
        <button
          type="button"
          onClick={() => updateFilters({ aOrdem: !filters.aOrdem })}
          className={cn(
            CHIP_TRIGGER,
            "inline-flex items-center gap-1.5 border font-medium transition-colors whitespace-nowrap",
            filters.aOrdem
              ? "border-violet-300 bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300"
              : "border-border bg-card text-muted-foreground hover:bg-muted"
          )}
          title="Mostrar só pedidos de venda à ordem (a venda na origem e a entrega na matriz)"
        >
          <Shuffle className="w-3.5 h-3.5" />
          À ordem
        </button>
      ),
    },
  ];

  // ── Drag-and-drop handlers ────────────────────────────────────────────────
  async function moveCard(pedidoId: string, newStatus: string) {
    // Optimistic update
    setPedidos((prev) => prev.map((p) => p.id === pedidoId ? { ...p, status: newStatus } : p));
    try {
      const res = await fetch(`/api/pedidos-venda/${pedidoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        // Desfaz o movimento otimista (recarrega do servidor) e avisa o usuário.
        await load();
        setBlockModal({
          msg: json.error ?? "Não foi possível mover o pedido para este status.",
          pendentes: Array.isArray(json.pendentes) ? json.pendentes : [],
        });
      }
    } catch {
      // revert on failure
      await load();
    }
  }

  function handleDragStart(e: React.DragEvent, pedidoId: string) {
    setDraggingId(pedidoId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("pedidoId", pedidoId);
  }

  function handleDragEnd() {
    setDraggingId(null);
    setDragOverCol(null);
  }

  function handleDragOver(e: React.DragEvent, colKey: string) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverCol(colKey);
  }

  function handleDrop(e: React.DragEvent, colKey: string) {
    e.preventDefault();
    const pedidoId = e.dataTransfer.getData("pedidoId");
    const pedido = pedidos.find((p) => p.id === pedidoId);
    if (pedidoId && pedido && pedido.status !== colKey) {
      moveCard(pedidoId, colKey);
    }
    setDraggingId(null);
    setDragOverCol(null);
  }

  // ── PDF export ────────────────────────────────────────────────────────────
  // Com paginação server-side, a tela só tem a página visível — o PDF busca o
  // conjunto FILTRADO completo na hora de exportar.
  async function fetchTodosFiltrados(): Promise<PedidoRow[]> {
    const todos: PedidoRow[] = [];
    for (let page = 1; page <= 40; page++) { // teto de sanidade: 20 mil pedidos
      const res = await fetch(`/api/pedidos-venda?${buildParams(page, 500).toString()}`);
      const json = await res.json();
      todos.push(...(json.data ?? []));
      if (todos.length >= (json.total ?? 0) || (json.data ?? []).length === 0) break;
    }
    return todos;
  }

  async function downloadPDF() {
    const { default: jsPDF }      = await import("jspdf");
    const { default: autoTable }  = await import("jspdf-autotable");
    const lista = await fetchTodosFiltrados();

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("Pedidos de Venda", 14, 16);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(120);
    const filterLabel = filters.statuses.length === 0
      ? "Todos os status"
      : filters.statuses.map((s) => STATUS_COLS.find((c) => c.key === s)?.label ?? s).join(", ");
    doc.text(`Filtro: ${filterLabel}${filters.search ? `  |  Busca: "${filters.search}"` : ""}`, 14, 22);
    doc.text(`Gerado em: ${new Date().toLocaleString("pt-BR")}  |  ${filtered.length} pedido(s)`, 14, 27);
    doc.setTextColor(0);

    const STATUS_LABEL: Record<string, string> = {
      ORCAMENTO:   "Orçamento",
      CONFIRMADO:  "Confirmado",
      EM_AGENDAMENTO: "Em Agendamento",
      CONCLUIDO:   "Concluído",
      CANCELADO:   "Cancelado",
    };

    autoTable(doc, {
      startY: 32,
      head: [["Número", "Cliente", "Status", "Emissão", "Conclusão", "Cond. Pagamento", "Total"]],
      body: lista.map((p) => [
        p.numero,
        p.cliente.nomeFantasia || p.cliente.razaoSocial,
        STATUS_LABEL[p.status] ?? p.status,
        formatDate(p.dataEmissao),
        p.dataEntrega ? formatDate(p.dataEntrega) : "—",
        p.condicaoPagamento ?? "—",
        formatBRL(decimalToNumber(p.valorTotal)),
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [59, 130, 246], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 26, fontStyle: "bold" },
        1: { cellWidth: 55 },
        2: { cellWidth: 26 },
        3: { cellWidth: 24 },
        4: { cellWidth: 24 },
        5: { cellWidth: 40 },
        6: { cellWidth: 26, halign: "right" },
      },
      margin: { left: 14, right: 14 },
    });

    const totalGeral = lista.reduce((s, p) => s + decimalToNumber(p.valorTotal), 0);
    const finalY = (doc as InstanceType<typeof jsPDF> & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text(`Total geral: ${formatBRL(totalGeral)}`, doc.internal.pageSize.width - 14, finalY, { align: "right" });

    doc.save(`pedidos-venda-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title="Pedidos de Venda"
        breadcrumbs={[{ label: "Faturamento" }, { label: "Pedidos de Venda" }]}
        action={
          <NovoPedidoButton onCreated={load} />
        }
      />

      {/* ── Toolbar (estilo Notion): busca + contagem à esquerda; funil +
          controles de vista/ação à direita. Os FILTROS viram chips numa linha
          própria, revelada pelo funil ou por filtro ativo. ────────────────── */}
      <div className="px-8 pb-4 space-y-2">
      <div className="flex items-center gap-3 flex-wrap">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            className="pl-9 h-9 text-sm"
            placeholder="Número, orçamento, físico, cliente..."
            value={filters.search}
            onChange={(e) => updateFilters({ search: e.target.value })}
          />
          {filters.search && (
            <button
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-muted-foreground"
              onClick={() => updateFilters({ search: "" })}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Results count (total do conjunto filtrado, não da página) */}
        <span className="text-xs text-muted-foreground">
          {loading ? "…" : `${total} pedido${total !== 1 ? "s" : ""}`}
        </span>

        {/* Funil: mostra/esconde a linha de chips (filtros seguem ativos). */}
        <FilterBarToggle bar={filterBar} chips={chipsFiltro} className="ml-auto" />

        {/* Agrupar por — list only */}
        {filters.view === "list" && (
          <select
            value={filters.groupBy}
            onChange={(e) => updateFilters({ groupBy: e.target.value as Filters["groupBy"] })}
            className={cn(
              "h-8 px-2.5 pr-7 text-xs border rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400",
              filters.groupBy !== "none"
                ? "border-blue-300 bg-info/10 text-info"
                : "border-border bg-card text-muted-foreground"
            )}
            title="Agrupar pedidos"
          >
            <option value="none">Sem agrupar</option>
            <option value="date">Agrupar por data</option>
            <option value="status">Agrupar por status</option>
          </select>
        )}

        {/* Column configurator */}
        {filters.view === "list" && (
          <ColumnConfigurator
            columns={COLS}
            order={colOrder}
            onOrderChange={setColOrder}
            visibility={colVis}
            onVisibilityChange={setColVis}
            onShowAll={showAllCols}
          />
        )}

        {/* PDF download */}
        <button
          onClick={downloadPDF}
          disabled={loading || total === 0}
          className="flex items-center gap-1.5 h-9 px-3 text-sm border border-border rounded-lg bg-card hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-foreground"
          title="Baixar PDF dos pedidos filtrados"
        >
          <Download className="w-3.5 h-3.5" />
          PDF
        </button>

        {/* View toggle */}
        <div className="flex items-center gap-1 border border-border rounded-lg p-0.5 bg-card">
          <button
            className={cn("flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors",
              filters.view === "list" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
            onClick={() => updateFilters({ view: "list" })}
          >
            <LayoutList className="w-3.5 h-3.5" />
            Lista
          </button>
          <button
            className={cn("flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors",
              filters.view === "kanban" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
            onClick={() => updateFilters({ view: "kanban" })}
          >
            <Kanban className="w-3.5 h-3.5" />
            Kanban
          </button>
        </div>
      </div>
      {/* Linha de CHIPS de filtro (padrão do sistema — shared/FilterBar). */}
      <FilterBarChips bar={filterBar} chips={chipsFiltro} />
      </div>

      {/* ── Content ───────────────────────────────────────────────────────── */}
      {loading ? (
        <div className="flex items-center justify-center py-24 text-muted-foreground gap-2">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm">Carregando pedidos…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-2">
          <ShoppingCart className="w-8 h-8 text-muted-foreground/60" />
          <p className="text-sm font-medium">Nenhum pedido encontrado</p>
          <p className="text-xs">Tente ajustar os filtros ou crie um novo pedido.</p>
        </div>
      ) : filters.view === "list" ? (
        // ── List view ──────────────────────────────────────────────────────
        <div className="px-8 pb-8">
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted border-b border-border">
                <tr>
                  {orderedCols.map((col) => {
                    const s = SORTABLE[col.id];
                    if (!s) return <th key={col.id} className={col.thClass}>{col.label}</th>;
                    const dir = filters.sortKey === s.asc ? "asc" : filters.sortKey === s.desc ? "desc" : null;
                    return (
                      <th key={col.id} className={col.thClass}>
                        <button
                          type="button"
                          onClick={() => clicarOrdenacao(col.id)}
                          className={cn(
                            "group inline-flex items-center gap-1 transition-colors hover:text-foreground",
                            dir && "text-foreground"
                          )}
                          title={dir === "asc" ? "Ordenar decrescente" : dir === "desc" ? "Ordenar crescente" : "Ordenar"}
                        >
                          {col.label}
                          {dir === "asc" ? (
                            <ArrowUp className="w-3.5 h-3.5" />
                          ) : dir === "desc" ? (
                            <ArrowDown className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpDown className="w-3.5 h-3.5 opacity-0 group-hover:opacity-60 transition-opacity" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                  {isAdmin && <th className="px-4 py-3 w-12" aria-label="Ações" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filters.groupBy !== "none"
                  ? listGroups.map((g) => (
                      <Fragment key={g.key}>
                        <tr className="bg-muted/80">
                          <td colSpan={orderedCols.length + (isAdmin ? 1 : 0)} className="px-4 py-2 border-y border-border">
                            <div className="flex items-center justify-between">
                              <span className="flex items-center gap-1.5 font-semibold text-foreground text-sm">
                                {filters.groupBy === "status" ? (
                                  <span className={cn("w-2 h-2 rounded-full shrink-0", STATUS_COLS.find((c) => c.key === g.key)?.dot ?? "bg-muted")} />
                                ) : (
                                  <CalendarDays className="w-3.5 h-3.5 text-muted-foreground" />
                                )}
                                {g.label}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {g.count} pedido{g.count !== 1 ? "s" : ""} · {formatBRL(g.total)}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {g.items.map((p) => (
                          <tr
                            key={p.id}
                            className="hover:bg-muted cursor-pointer transition-colors"
                            onClick={() => router.push(`/pedidos-venda/${p.id}`)}
                          >
                            {orderedCols.map((col) => (
                              <td key={col.id} className={col.tdClass}>{col.render(p)}</td>
                            ))}
                            {isAdmin && (
                              <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setDelError(null); setDelTarget(p); }}
                                  className="text-muted-foreground/60 hover:text-danger transition-colors p-1 rounded hover:bg-danger/10"
                                  title="Excluir pedido"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </Fragment>
                    ))
                  : filtered.map((p) => (
                      <tr
                        key={p.id}
                        className="hover:bg-muted cursor-pointer transition-colors"
                        onClick={() => router.push(`/pedidos-venda/${p.id}`)}
                      >
                        {orderedCols.map((col) => (
                          <td key={col.id} className={col.tdClass}>{col.render(p)}</td>
                        ))}
                        {isAdmin && (
                          <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setDelError(null); setDelTarget(p); }}
                              className="text-muted-foreground/60 hover:text-danger transition-colors p-1 rounded hover:bg-danger/10"
                              title="Excluir pedido"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>

          {/* ── Paginação (server-side) ─────────────────────────────────── */}
          <div className="flex items-center gap-3 flex-wrap mt-3 text-xs text-muted-foreground">
            <label className="flex items-center gap-1.5">
              Linhas por página
              <select
                value={linhas}
                onChange={(e) => { setLinhas(parseInt(e.target.value)); setPagina(1); }}
                className="h-7 px-1.5 border border-border rounded-md bg-card text-foreground focus:outline-none"
              >
                {[20, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <span className="ml-auto">
              Página {pagina} de {Math.max(1, Math.ceil(total / linhas))} · {total} pedido{total !== 1 ? "s" : ""}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPagina((p) => Math.max(1, p - 1))}
                disabled={pagina <= 1 || loading}
                className="p-1.5 border border-border rounded-md bg-card text-foreground disabled:opacity-40 hover:bg-muted"
                title="Página anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setPagina((p) => (p * linhas < total ? p + 1 : p))}
                disabled={pagina * linhas >= total || loading}
                className="p-1.5 border border-border rounded-md bg-card text-foreground disabled:opacity-40 hover:bg-muted"
                title="Próxima página"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        // ── Kanban view (padrão do Fluxo de Compras: listas de 272px, 12px entre elas) ──
        <div className="px-8 pb-4">
          <div className="flex items-start gap-3 overflow-x-auto pb-1 h-[calc(100vh-190px)] min-h-[420px]">
            {kanbanGroups.map((col) => {
              const isOver = dragOverCol === col.key;
              const draggingPedido = draggingId ? pedidos.find((p) => p.id === draggingId) : null;
              const canDrop = !!draggingPedido && draggingPedido.status !== col.key;
              const porSit = new Map<string, number>();
              for (const p of col.items) { const k = situacaoPedido(p); porSit.set(k, (porSit.get(k) ?? 0) + 1); }
              const sitAtiva = filtroSituacao[col.key] && porSit.has(filtroSituacao[col.key]!) ? filtroSituacao[col.key]! : null;
              const cartoes = sitAtiva ? col.items.filter((p) => situacaoPedido(p) === sitAtiva) : col.items;
              const ehConcluido = col.key === "CONCLUIDO";
              const atrasados = cartoes.filter(pedidoAtrasado).length;
              const valor = cartoes.reduce((s2, p) => s2 + decimalToNumber(p.valorTotal), 0);
              const idades = cartoes.map((p) => diasDesdePedido(p.dataEmissao));
              const cor = KANBAN_COR[col.key] ?? "#9ca3af";
              return (
                <div
                  key={col.key}
                  onDragOver={(e) => handleDragOver(e, col.key)}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOverCol(null); }}
                  onDrop={(e) => handleDrop(e, col.key)}
                  className={cn(
                    "flex-1 min-w-[272px] max-w-[380px] bg-muted/60 rounded-xl border flex flex-col max-h-full transition-colors",
                    isOver && canDrop ? "border-primary ring-1 ring-primary" : "border-border",
                  )}
                >
                  <div className="relative flex items-center gap-2 px-3 py-2.5 shrink-0">
                    <span className="font-semibold text-sm truncate rounded-md px-1.5 py-0.5 -my-0.5" style={{ backgroundColor: `${cor}1f`, color: cor }}>{col.label}</span>
                    {ehConcluido && <Check className="w-3.5 h-3.5 text-success" />}
                    <span className="text-xs text-muted-foreground">{cartoes.length}</span>
                    {atrasados > 0 && (
                      <span className="flex items-center gap-1 text-[11px] text-danger whitespace-nowrap" title={`${atrasados} com entrega vencida`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-danger" />{atrasados}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setMenuColuna(menuColuna === col.key ? null : col.key)}
                      className={cn("ml-auto p-1 rounded-md hover:text-foreground hover:bg-muted", sitAtiva ? "text-primary" : "text-muted-foreground")}
                      title="Resumo e filtro da coluna"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {menuColuna === col.key && (
                      <>
                        <div className="fixed inset-0 z-40" onMouseDown={() => setMenuColuna(null)} />
                        <div className="absolute right-2 top-full mt-1 z-50 w-64 bg-card border border-border rounded-xl shadow-xl text-sm overflow-hidden">
                          <div className="px-3 pt-2.5 pb-2 space-y-0.5 text-xs text-muted-foreground border-b border-border/60">
                            {KANBAN_DONO[col.key] && <p>Próxima ação: <span className="text-foreground">{KANBAN_DONO[col.key]}</span></p>}
                            {valor > 0 && <p>Valor: <span className="text-foreground font-medium">{formatBRL(valor)}</span></p>}
                            {!ehConcluido && cartoes.length > 0 && <p>Mediana desde a emissão: <span className="text-foreground">{medianaPedido(idades)} d</span></p>}
                            {!ehConcluido && idades.filter((d) => d > 30).length > 0 && <p className="text-warning font-semibold">{idades.filter((d) => d > 30).length} há mais de 30 dias</p>}
                          </div>
                          {porSit.size > 0 && (
                            <>
                              <div className="px-3 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground">Filtrar por situação</div>
                              <div className="pb-1.5">
                                <button type="button" onClick={() => { setFiltroSituacao((f) => ({ ...f, [col.key]: undefined })); setMenuColuna(null); }}
                                  className={cn("w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-muted", !sitAtiva && "font-semibold")}>
                                  <span className="w-2 h-2 shrink-0" /><span className="flex-1 truncate">Todos</span>
                                  <span className="text-xs text-muted-foreground">{col.items.length}</span>{!sitAtiva && <Check className="w-3.5 h-3.5 text-primary" />}
                                </button>
                                {Array.from(porSit.entries()).map(([sit, qtd]) => {
                                  const ativo = sitAtiva === sit;
                                  return (
                                    <button key={sit} type="button" onClick={() => { setFiltroSituacao((f) => ({ ...f, [col.key]: ativo ? undefined : sit })); setMenuColuna(null); }}
                                      className={cn("w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-muted", ativo && "font-semibold")}>
                                      <span className={cn("w-2 h-2 rounded-full shrink-0", SITUACAO_PEDIDO[sit]?.cor ?? "bg-gray-400")} />
                                      <span className="flex-1 truncate">{SITUACAO_PEDIDO[sit]?.label ?? sit}</span>
                                      <span className="text-xs text-muted-foreground">{qtd}</span>{ativo && <Check className="w-3.5 h-3.5 text-primary" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="px-2 pb-2 space-y-2 overflow-y-auto flex-1 min-h-[6px]">
                    {cartoes.length === 0 && (filters.search || sitAtiva) ? (
                      <p className="text-xs text-muted-foreground/70 text-center py-4 px-3">Nada encontrado com os filtros atuais</p>
                    ) : (
                      cartoes.map((p) => (
                        <KanbanCard
                          key={p.id}
                          p={p}
                          isDragging={draggingId === p.id}
                          onClick={() => { if (!draggingId) router.push(`/pedidos-venda/${p.id}`); }}
                          onDragStart={(e) => handleDragStart(e, p.id)}
                          onDragEnd={handleDragEnd}
                        />
                      ))
                    )}
                  </div>

                  {col.key === "ORCAMENTO" && (
                    <div className="px-2 pb-2 shrink-0">
                      <button type="button" onClick={() => router.push("/pedidos-venda/novo")}
                        className="w-full flex items-center gap-1.5 px-2 py-1.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors">
                        <Plus className="w-4 h-4" /> Adicionar um cartão
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {blockModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setBlockModal(null)}
        >
          <EscClose onClose={() => setBlockModal(null)} />
          <div
            className="bg-card rounded-2xl border border-border shadow-2xl p-6 max-w-md w-full space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-warning/15 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-warning" />
              </div>
              <div>
                <h3 className="font-bold text-foreground">Não é possível concluir o pedido</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{blockModal.msg}</p>
              </div>
            </div>
            {blockModal.pendentes.length > 0 && (
              <div className="rounded-lg border border-border overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted text-xs text-muted-foreground uppercase tracking-wide">
                      <th className="text-left px-3 py-2 font-semibold">Item</th>
                      <th className="text-right px-3 py-2 font-semibold">Falta entregar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {blockModal.pendentes.map((p) => (
                      <tr key={p.codigo}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-foreground">{p.descricao}</div>
                          <div className="text-xs text-muted-foreground">{p.codigo}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-warning">
                          {p.pendente.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}{" "}
                          <span className="text-muted-foreground text-xs font-normal">{p.unidade}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end pt-1">
              <Button onClick={() => setBlockModal(null)} className="font-semibold">Entendi</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmação de exclusão (ADMIN) ─────────────────────────────────── */}
      {delTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => { if (!deleting) setDelTarget(null); }}
        >
          <EscClose onClose={() => { if (!deleting) setDelTarget(null); }} />
          <div
            className="bg-card rounded-2xl border border-border shadow-2xl p-6 max-w-md w-full space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-danger/15 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-danger" />
              </div>
              <div>
                <h3 className="font-bold text-foreground">Excluir o pedido {delTarget.numero}?</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {delTarget.cliente.nomeFantasia || delTarget.cliente.razaoSocial} · {formatBRL(decimalToNumber(delTarget.valorTotal))}
                </p>
                <p className="text-sm text-muted-foreground mt-2">
                  Esta ação é <span className="font-semibold text-foreground">permanente</span> e exclui o pedido{" "}
                  <span className="font-medium text-foreground">em cadeia</span>: remove também as minutas, estorna os
                  movimentos de estoque (o saldo volta) e apaga as contas a receber e lançamentos vinculados.
                  {delTarget.estoqueOrigemEmpresaId && (
                    <> Como é uma <span className="font-medium text-foreground">venda à ordem</span>, remove ainda o
                    pedido de entrega e o financeiro intragrupo na empresa de origem
                    {delTarget.estoqueOrigemEmpresa && (
                      <> ({delTarget.estoqueOrigemEmpresa.nomeFantasia || delTarget.estoqueOrigemEmpresa.razaoSocial})</>
                    )}.</>
                  )}{" "}
                  Para apenas arquivar, mude o status para <span className="font-medium">Cancelado</span>.
                </p>
              </div>
            </div>
            {delError && (
              <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">
                {delError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setDelTarget(null)} disabled={deleting}>
                Cancelar
              </Button>
              <Button variant="destructive" onClick={confirmDelete} disabled={deleting} className="font-semibold">
                {deleting ? <><Loader2 className="w-4 h-4 animate-spin" /> Excluindo…</> : "Excluir"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
