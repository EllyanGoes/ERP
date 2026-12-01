"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePersistedFilters } from "@/lib/use-persisted-filters";
import PageHeader from "@/components/shared/PageHeader";
import CompletarFornecedoresNfe from "@/components/suprimentos/CompletarFornecedoresNfe";
import FilterDropdown, { FilterOption } from "@/components/shared/FilterDropdown";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Plus, Search, X, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useColumnOrder } from "@/lib/use-column-order";
import { useColumnVisibility } from "@/lib/use-column-visibility";
import ColumnConfigurator, { ColDef } from "@/components/shared/ColumnConfigurator";

type Fornecedor = {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  cpfCnpj: string | null;
  cidade: string | null;
  estado: string | null;
  ativo: boolean;
  _count: { produtos: number; pedidosCompra: number };
};

type AtivoFilter = "todos" | "ativos" | "inativos";

// ── Column definitions ────────────────────────────────────────────────────────
// (defined outside component to avoid re-creation on every render)
// search is captured via closure inside render — we use a module-level ref trick
// Instead we keep a module-level variable updated before render
let _search = "";

const COLS: ColDef<Fornecedor>[] = [
  {
    id: "razaoSocial",
    label: "Razão Social",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 font-medium text-foreground",
    render: (f) => _search ? <Highlight text={f.razaoSocial} query={_search} /> : f.razaoSocial,
  },
  {
    id: "nomeFantasia",
    label: "Nome Fantasia",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-muted-foreground",
    render: (f) =>
      f.nomeFantasia
        ? _search ? <Highlight text={f.nomeFantasia} query={_search} /> : f.nomeFantasia
        : "—",
  },
  {
    id: "cpfCnpj",
    label: "CPF/CNPJ",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-muted-foreground font-mono text-xs",
    render: (f) =>
      f.cpfCnpj
        ? _search ? <Highlight text={f.cpfCnpj} query={_search} /> : f.cpfCnpj
        : "—",
  },
  {
    id: "cidadeUf",
    label: "Cidade/UF",
    thClass: "text-left px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-muted-foreground",
    render: (f) =>
      f.cidade && f.estado
        ? `${f.cidade}/${f.estado}`
        : f.cidade || f.estado || "—",
  },
  {
    id: "produtos",
    label: "Produtos",
    thClass: "text-center px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-center text-muted-foreground text-sm",
    render: (f) => f._count.produtos,
  },
  {
    id: "status",
    label: "Status",
    thClass: "text-center px-4 py-3 font-medium text-muted-foreground",
    tdClass: "px-4 py-3 text-center",
    render: (f) => (
      <span className={cn(
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium",
        f.ativo ? "bg-success/15 text-success" : "bg-danger/15 text-danger"
      )}>
        {f.ativo ? "Ativo" : "Inativo"}
      </span>
    ),
  },
];

const ATIVO_OPTIONS: FilterOption[] = [
  { key: "todos",    label: "Todos",    color: "bg-muted text-muted-foreground" },
  { key: "ativos",   label: "Ativos",   color: "bg-success/15 text-success" },
  { key: "inativos", label: "Inativos", color: "bg-danger/15 text-danger" },
];

export default function FornecedoresPage() {
  const router = useRouter();
  const [items, setItems]       = useState<Fornecedor[]>([]);
  const [loading, setLoading]   = useState(true);
  const debounceRef             = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Filters — persisted per user
  const [f, setF] = usePersistedFilters("fornecedores", {
    search: "",
    ativo:  "todos" as AtivoFilter,
  });
  const { search, ativo } = f;
  const setSearch = (v: string)      => setF({ search: v });
  const setAtivo  = (v: AtivoFilter) => setF({ ativo: v });

  const load = useCallback(async (q: string, at: AtivoFilter) => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (at !== "todos") params.set("ativo", at === "ativos" ? "true" : "false");
    const res  = await fetch(`/api/suprimentos/fornecedores?${params}`);
    const json = await res.json();
    setItems(Array.isArray(json) ? json : (json.data ?? []));
    setLoading(false);
  }, []);

  // Initial load
  // Volta para a tela com a busca/filtro que estavam (persistidos por usuário).
  useEffect(() => { load(search, ativo); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced search
  function handleSearch(val: string) {
    setSearch(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => load(val, ativo), 300);
  }

  // Immediate filter change
  function handleAtivo(val: string) {
    const at = val as AtivoFilter;
    setAtivo(at);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    load(search, at);
  }

  const hasFilters  = search || ativo !== "todos";
  const totalAtivos = items.filter((f) => f.ativo).length;

  // Column order
  _search = search;
  const [colOrder, setColOrder] = useColumnOrder("fornecedores", COLS.map((c) => c.id));
  const [colVis, setColVis, showAllCols] = useColumnVisibility("fornecedores", COLS.map((c) => c.id));
  const orderedCols = colOrder.map((id) => COLS.find((c) => c.id === id)).filter((c): c is ColDef<Fornecedor> => c !== undefined && colVis[c.id] !== false);

  return (
    <div>
      <PageHeader
        title="Fornecedores"
        breadcrumbs={[{ label: "Suprimentos" }, { label: "Fornecedores" }]}
        action={
          <div className="flex gap-2">
            <CompletarFornecedoresNfe onConcluido={() => load(search, ativo)} />
            <Button asChild>
              <Link href="/suprimentos/fornecedores/novo">
                <Plus className="w-4 h-4 mr-2" />
                Novo Fornecedor
              </Link>
            </Button>
          </div>
        }
      />

      <div className="px-8 pb-8 space-y-5">
        {/* Summary */}
        <div className="grid grid-cols-2 gap-4 max-w-xs">
          <div className="rounded-xl p-4 bg-info/10 text-info">
            <p className="text-sm font-medium opacity-75">Total</p>
            <p className="text-3xl font-bold mt-1">{items.length}</p>
          </div>
          <div className="rounded-xl p-4 bg-success/10 text-success">
            <p className="text-sm font-medium opacity-75">Ativos</p>
            <p className="text-3xl font-bold mt-1">{totalAtivos}</p>
          </div>
        </div>

        {/* Search + filter bar */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Buscar por nome, fantasia ou CNPJ..."
              className="w-full pl-9 pr-8 py-2 text-sm border border-border rounded-lg bg-card focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            {search && (
              <button
                onClick={() => handleSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-muted-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Status dropdown filter */}
          <FilterDropdown
            label="Status"
            options={ATIVO_OPTIONS}
            value={ativo}
            onChange={handleAtivo}
            allKey="todos"
            placeholder="Selecione o status..."
          />

          {/* Clear all filters */}
          {hasFilters && (
            <button
              onClick={() => { handleSearch(""); handleAtivo("todos"); }}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-muted-foreground transition-colors"
            >
              <X className="w-3 h-3" />
              Limpar filtros
            </button>
          )}

          <ColumnConfigurator columns={COLS} order={colOrder} onOrderChange={setColOrder} visibility={colVis} onVisibilityChange={setColVis} onShowAll={showAllCols} />
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground border border-dashed border-border rounded-xl">
            <p className="font-medium">
              {hasFilters
                ? "Nenhum fornecedor encontrado com esses filtros"
                : "Nenhum fornecedor cadastrado"}
            </p>
            {hasFilters && (
              <button
                onClick={() => { handleSearch(""); handleAtivo("todos"); }}
                className="mt-2 text-sm text-blue-500 hover:underline"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted border-b border-border">
                <tr>
                  {orderedCols.map((col) => (
                    <th key={col.id} className={col.thClass}>{col.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((f) => (
                  <tr
                    key={f.id}
                    className="hover:bg-info/10 transition-colors cursor-pointer"
                    onClick={() => router.push(`/suprimentos/fornecedores/${f.id}`)}
                  >
                    {orderedCols.map((col) => (
                      <td key={col.id} className={col.tdClass}>{col.render(f)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Result count */}
            <div className="px-4 py-2.5 border-t border-border bg-muted text-xs text-muted-foreground">
              {items.length} {items.length === 1 ? "fornecedor" : "fornecedores"} encontrado{items.length === 1 ? "" : "s"}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Highlight matching text
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-warning/15 text-yellow-900 rounded-sm px-0.5">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}
