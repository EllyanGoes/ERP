"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, Loader2, Search, X } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { cn } from "@/lib/utils";

// Posição de estoque no app: busca por código/descrição/código de barras,
// filtro "abaixo do mínimo" e por local. Toque abre o produto (saldo por local
// e movimentações). Fonte: GET /api/m/estoque.

type Linha = { id: string; codigo: string; descricao: string; un: string; saldo: number; minimo: number | null; locais: number; baixo: boolean };
type Local = { id: string; nome: string };
const fmt = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(n);

export default function EstoqueMobile() {
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<"todos" | "baixo">("todos");
  const [local, setLocal] = useState("");
  const [locais, setLocais] = useState<Local[]>([]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useState("");
  const req = useRef(0);

  useEffect(() => {
    const id = ++req.current;
    const ctrl = new AbortController();
    setErro("");
    const t = setTimeout(async () => {
      try {
        const sp = new URLSearchParams({ q: q.trim(), filtro, local });
        const r = await fetch(`/api/m/estoque?${sp}`, { signal: ctrl.signal });
        const j = await r.json().catch(() => ({}));
        if (id !== req.current) return;
        if (!r.ok) { setErro(r.status === 403 ? "Você não tem acesso ao estoque." : j.error || "Não foi possível carregar."); setLinhas([]); return; }
        setLinhas(j.data); setTotal(j.total); setLocais(j.locais ?? []);
      } catch (e) {
        if (id === req.current && !(e instanceof DOMException && e.name === "AbortError")) { setErro("Sem conexão."); setLinhas([]); }
      }
    }, q ? 300 : 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, filtro, local]);

  const carregando = linhas === null;

  return (
    <>
      <MobileHeader title="Estoque" subtitle="Posição atual" />
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 space-y-2 border-b border-border bg-muted/90 p-3 backdrop-blur">
        <div className="flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-3">
          <Search className="h-5 w-5 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            enterKeyHint="search"
            placeholder="Produto, código ou código de barras"
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
          />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="Limpar" className="flex h-9 w-9 items-center justify-center rounded-full active:bg-muted">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {(["todos", "baixo"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFiltro(f)}
              className={cn("h-9 rounded-full border px-3 text-sm font-medium", filtro === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
              {f === "todos" ? "Todos" : "Abaixo do mínimo"}
            </button>
          ))}
          {locais.length > 1 && (
            <select value={local} onChange={(e) => setLocal(e.target.value)} aria-label="Local"
              className="h-9 min-w-0 flex-1 rounded-full border border-border bg-card px-3 text-sm">
              <option value="">Local: todos</option>
              {locais.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          )}
        </div>
      </div>

      <div className="p-4">
        {erro && <p className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {carregando ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : linhas.length === 0 && !erro ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {filtro === "baixo" ? "Nenhum produto abaixo do mínimo." : q ? "Nada encontrado." : "Nenhum produto com saldo."}
          </p>
        ) : (
          <>
            <ul className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              {linhas.map((l) => (
                <li key={l.id} className="border-b border-border last:border-b-0">
                  <Link href={`/m/produtos/${l.id}`} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 active:bg-muted">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.descricao}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {l.codigo}{l.locais > 1 ? ` · ${l.locais} locais` : ""}{l.minimo ? ` · mín. ${fmt(l.minimo)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 text-right">
                      {l.baixo && <AlertTriangle className="h-4 w-4 text-amber-600" aria-label="Abaixo do mínimo" />}
                      <span className={cn("text-sm font-semibold tabular-nums", l.saldo < 0 && "text-danger", l.saldo === 0 && "text-muted-foreground")}>
                        {fmt(l.saldo)} <span className="text-xs font-normal text-muted-foreground">{l.un}</span>
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
            {total > linhas.length && (
              <p className="pt-3 text-center text-xs text-muted-foreground">Mostrando {linhas.length} de {total}. Refine a busca.</p>
            )}
          </>
        )}
      </div>
    </>
  );
}
