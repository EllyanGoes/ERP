"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, Search, X } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { cn, formatBRL, formatDate } from "@/lib/utils";

// Pedidos de venda no app: os mais recentes, com busca (número, orçamento,
// cliente, minuta) e filtro de situação. Fonte: GET /api/pedidos-venda (a mesma
// listagem do desktop). Toque abre /m/pedidos/<id>.

type Pedido = {
  id: string; numero: string; status: string; dataEmissao: string; valorTotal: string | number;
  cliente: { razaoSocial: string; nomeFantasia: string | null } | null;
};
const FILTROS = [
  { id: "", label: "Todos", statuses: "" },
  { id: "abertos", label: "Em andamento", statuses: "CONFIRMADO,EM_AGENDAMENTO" },
  { id: "orc", label: "Orçamentos", statuses: "ORCAMENTO" },
  { id: "concl", label: "Concluídos", statuses: "CONCLUIDO" },
];
const STATUS: Record<string, { label: string; cls: string }> = {
  ORCAMENTO: { label: "Orçamento", cls: "bg-muted text-muted-foreground" },
  CONFIRMADO: { label: "Confirmado", cls: "bg-info/10 text-info" },
  EM_AGENDAMENTO: { label: "Em agendamento", cls: "bg-info/10 text-info" },
  CONCLUIDO: { label: "Concluído", cls: "bg-success/10 text-success" },
  CANCELADO: { label: "Cancelado", cls: "bg-danger/10 text-danger" },
};

export default function PedidosMobile() {
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState("");
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState("");
  const req = useRef(0);

  useEffect(() => {
    const id = ++req.current;
    const ctrl = new AbortController();
    setErro("");
    const t = setTimeout(async () => {
      try {
        const f = FILTROS.find((x) => x.id === filtro)!;
        const sp = new URLSearchParams({ q: q.trim(), limit: "40", sort: "dataEmissao_desc" });
        if (f.statuses) sp.set("statuses", f.statuses);
        const r = await fetch(`/api/pedidos-venda?${sp}`, { signal: ctrl.signal });
        const j = await r.json().catch(() => ({}));
        if (id !== req.current) return;
        if (!r.ok) { setErro(r.status === 403 ? "Você não tem acesso ao comercial." : j.error || "Não foi possível carregar."); setLista([]); return; }
        setLista(j.data);
      } catch (e) {
        if (id === req.current && !(e instanceof DOMException && e.name === "AbortError")) { setErro("Sem conexão."); setLista([]); }
      }
    }, q ? 300 : 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, filtro]);

  return (
    <>
      <MobileHeader title="Pedidos de venda" />
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 space-y-2 border-b border-border bg-muted/90 p-3 backdrop-blur">
        <div className="flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-3">
          <Search className="h-5 w-5 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            enterKeyHint="search"
            placeholder="Número, cliente ou minuta"
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
          />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="Limpar" className="flex h-9 w-9 items-center justify-center rounded-full active:bg-muted">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="-mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none]">
          {FILTROS.map((f) => (
            <button key={f.id} type="button" onClick={() => setFiltro(f.id)}
              className={cn("h-9 shrink-0 rounded-full border px-3 text-sm font-medium", filtro === f.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
        {erro && <p className="mb-3 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {lista === null ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : lista.length === 0 && !erro ? (
          <p className="py-12 text-center text-sm text-muted-foreground">Nenhum pedido encontrado.</p>
        ) : (
          <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            {lista.map((p) => {
              const s = STATUS[p.status];
              return (
                <li key={p.id} className="border-b border-border last:border-b-0">
                  <Link href={`/m/pedidos/${p.id}`} className="flex min-h-[64px] items-center gap-3 px-4 py-2.5 active:bg-muted">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 text-sm font-medium">
                        {p.numero}
                        {s && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", s.cls)}>{s.label}</span>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{p.cliente?.nomeFantasia || p.cliente?.razaoSocial} · {formatDate(p.dataEmissao)}</p>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{formatBRL(Number(p.valorTotal))}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
