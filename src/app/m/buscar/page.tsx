"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ClipboardList, FolderKanban, Loader2, Package, Search, ShoppingCart, ThumbsUp, Truck, Users, X, type LucideIcon } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { ROUTES, type RouteEntry } from "@/lib/route-registry";
import { allModules, itemVisivel, type NavItem } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import { podeAcessarInvestimentos } from "@/lib/investimentos-acesso";

// Buscar (app mobile): o mesmo buscador do ⌘K do desktop — telas do
// route-registry + registros de /api/search —, em tela cheia e filtrado pelos
// módulos a que o usuário tem acesso.

type Registro = {
  tipo: "produto" | "cliente" | "fornecedor" | "pedido-venda" | "pedido-compra" | "projeto";
  id: string; titulo: string; subtitulo?: string; codigo?: string; href: string;
};
const TIPO: Record<Registro["tipo"], { label: string; icon: LucideIcon }> = {
  "produto": { label: "Produto", icon: Package },
  "cliente": { label: "Cliente", icon: Users },
  "fornecedor": { label: "Fornecedor", icon: Truck },
  "pedido-venda": { label: "Pedido de venda", icon: ShoppingCart },
  "pedido-compra": { label: "Pedido de compra", icon: ClipboardList },
  "projeto": { label: "Projeto", icon: FolderKanban },
};

/** Telas que já existem no app — abrem aqui em vez da versão completa. */
const NO_APP: Record<string, string> = {
  "/aprovacoes": "/m/aprovacoes", "/inicio": "/m", "/": "/m",
  "/pcm": "/m/pcm", "/pcm/os": "/m/pcm/os", "/pcm/solicitacoes": "/m/pcm/ss",
  "/fluxo-caixa": "/m/financeiro", "/comercial/relatorios/faturamento": "/m/faturamento",
  "/suprimentos/estoque": "/m/estoque", "/pedidos-venda": "/m/pedidos", "/comercial/agenda-entregas": "/m/entregas",
};

/** Registros que têm tela de consulta no app (os demais abrem a versão completa). */
function hrefNoApp(r: Registro): string | null {
  if (r.tipo === "produto") return `/m/produtos/${r.id}`;
  if (r.tipo === "cliente") return `/m/clientes/${r.id}`;
  if (r.tipo === "pedido-venda") return `/m/pedidos/${r.id}`;
  return null;
}

// href → módulo dono (p/ filtrar pela permissão)
const MODULO_DA_ROTA = new Map<string, string>();
const ITEM_DA_ROTA = new Map<string, NavItem>();
for (const m of allModules) for (const s of m.sections) for (const i of s.items) { MODULO_DA_ROTA.set(i.href, m.id); ITEM_DA_ROTA.set(i.href, i); }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
function pontuar(r: RouteEntry, q: string): number {
  if (norm(r.label).startsWith(q)) return 4;
  if (norm(r.label).includes(q)) return 3;
  if (norm(r.group).includes(q) || norm(r.section).includes(q)) return 2;
  if (norm(r.keywords ?? "").includes(q)) return 1;
  return 0;
}

export default function BuscarMobile() {
  const { user, canAccess } = useSession();
  const [q, setQ] = useState("");
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [buscando, setBuscando] = useState(false);
  const req = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const rotasPermitidas = useMemo(
    () => ROUTES.filter((r) => {
      const mod = MODULO_DA_ROTA.get(r.href);
      if (!mod) return true;
      const item = ITEM_DA_ROTA.get(r.href);
      if (item && !itemVisivel(item, user)) return false;
      if (mod === "investimentos" && !podeAcessarInvestimentos(user?.email)) return false;
      return mod === "configuracoes" || canAccess(mod);
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user],
  );

  const telas = useMemo(() => {
    const termo = norm(q.trim());
    if (!termo) return [];
    return rotasPermitidas
      .map((r) => ({ r, s: pontuar(r, termo) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 12)
      .map((x) => x.r);
  }, [q, rotasPermitidas]);

  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 2) { setRegistros([]); setBuscando(false); return; }
    const id = ++req.current;
    const ctrl = new AbortController();
    setBuscando(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(termo)}`, { signal: ctrl.signal });
        const j = await res.json();
        if (id === req.current) { setRegistros(Array.isArray(j.results) ? j.results : []); setBuscando(false); }
      } catch {
        if (id === req.current) setBuscando(false);
      }
    }, 280);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  return (
    <>
      <MobileHeader title="Buscar" />
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 border-b border-border bg-muted/90 p-3 backdrop-blur">
        <div className="flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-3">
          <Search className="h-5 w-5 text-muted-foreground" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            enterKeyHint="search"
            placeholder="Telas, produtos, clientes, pedidos…"
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
          />
          {buscando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="Limpar" className="flex h-9 w-9 items-center justify-center rounded-full active:bg-muted">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-5 p-4">
        {!q.trim() && (
          <div className="space-y-2">
            <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Atalhos</p>
            <Link href="/m/aprovacoes" className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-border bg-card px-4 active:bg-muted">
              <ThumbsUp className="h-5 w-5 text-amber-600" /> Minhas aprovações
            </Link>
            {["almoxarifado", "comercial", "compras", "pcp"].some(canAccess) && (
              <Link href="/m/estoque" className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-border bg-card px-4 active:bg-muted">
                <Package className="h-5 w-5 text-info" /> Posição de estoque
              </Link>
            )}
            {canAccess("comercial") && (
              <Link href="/m/entregas" className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-border bg-card px-4 active:bg-muted">
                <Truck className="h-5 w-5 text-orange-600" /> Entregas do dia
              </Link>
            )}
            {canAccess("comercial") && (
              <Link href="/m/pedidos" className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-border bg-card px-4 active:bg-muted">
                <ShoppingCart className="h-5 w-5 text-success" /> Pedidos de venda
              </Link>
            )}
          </div>
        )}

        {registros.length > 0 && (
          <Grupo titulo="Registros">
            {registros.map((r) => {
              const meta = TIPO[r.tipo];
              const Icon = meta?.icon ?? Search;
              const noApp = hrefNoApp(r);
              const conteudo = (
                <>
                  <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.codigo ? `${r.codigo} · ` : ""}{r.titulo}</p>
                    <p className="truncate text-xs text-muted-foreground">{meta?.label}{r.subtitulo ? ` · ${r.subtitulo}` : ""}{noApp ? "" : " · versão completa"}</p>
                  </div>
                </>
              );
              return noApp ? (
                <Link key={`${r.tipo}-${r.id}`} href={noApp} className="flex min-h-[56px] items-center gap-3 px-4 py-2 active:bg-muted">{conteudo}</Link>
              ) : (
                <a key={`${r.tipo}-${r.id}`} href={r.href} className="flex min-h-[56px] items-center gap-3 px-4 py-2 active:bg-muted">{conteudo}</a>
              );
            })}
          </Grupo>
        )}

        {telas.length > 0 && (
          <Grupo titulo="Telas">
            {telas.map((r) => {
              const Icon = r.icon;
              const noApp = NO_APP[r.href];
              const conteudo = (
                <>
                  <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.label}</p>
                    <p className="truncate text-xs text-muted-foreground">{r.group} · {r.section}{noApp ? "" : " · versão completa"}</p>
                  </div>
                </>
              );
              return noApp ? (
                <Link key={r.href} href={noApp} className="flex min-h-[56px] items-center gap-3 px-4 py-2 active:bg-muted">{conteudo}</Link>
              ) : (
                <a key={r.href} href={r.href} className="flex min-h-[56px] items-center gap-3 px-4 py-2 active:bg-muted">{conteudo}</a>
              );
            })}
          </Grupo>
        )}

        {q.trim().length >= 2 && !buscando && telas.length === 0 && registros.length === 0 && (
          <p className="py-12 text-center text-muted-foreground">Nada encontrado para “{q.trim()}”.</p>
        )}
      </div>
    </>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</p>
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm">{children}</div>
    </section>
  );
}
