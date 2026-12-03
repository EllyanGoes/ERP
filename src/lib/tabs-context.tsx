"use client";

import {
  createContext, useContext, useState, useEffect, useCallback, useRef,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { findRoute } from "@/lib/route-registry";
import type { LucideIcon } from "lucide-react";
import { useEmbutidoNaCompra } from "@/lib/compra-embutida";

// ── Route title map ──────────────────────────────────────────────────────────
const ROUTE_TITLES: Record<string, string> = {
  "/inicio": "Início",
  "/dashboard": "Dashboard",
  "/clientes": "Clientes",
  "/clientes/novo": "Novo Cliente",
  "/pedidos-venda": "Pedidos de Venda",
  "/pedidos-venda/novo": "Novo Pedido",
  "/comercial/minutas": "Minutas",
  "/comercial/minutas/nova": "Nova Minuta",
  "/comercial/motoristas": "Motoristas",
  "/itens": "Itens",
  "/itens/novo": "Novo Item",
  "/financeiro/contas": "Contas",
  "/financeiro/bancos": "Bancos",
  "/contabilidade/plano-contas": "Plano de Contas Contábil",
  "/financeiro/recorrencias": "Recorrências",
  "/financeiro/agenda": "Agenda Financeira",
  "/financeiro/conciliacao": "Conciliação (OFX)",
  "/contas-receber": "Contas a Receber",
  "/contas-receber/nova": "Nova Conta a Receber",
  "/contas-pagar": "Contas a Pagar",
  "/contas-pagar/nova": "Nova Conta a Pagar",
  "/fluxo-caixa": "Fluxo de Caixa",
  "/suprimentos/fornecedores": "Fornecedores",
  "/suprimentos/fornecedores/novo": "Novo Fornecedor",
  "/suprimentos/produtos": "Produtos",
  "/suprimentos/produtos/novo": "Novo Produto",
  "/suprimentos/estoque": "Posição de Estoque",
  "/suprimentos/locais-estoque": "Locais de Estoque",
  "/suprimentos/locais-estoque/novo": "Novo Local",
  "/suprimentos/movimentacoes": "Movimentações",
  "/compras/necessidades": "Solicitações de Compras",
  "/compras/necessidades/nova": "Nova Solicitação",
  "/empresa/filiais": "Filiais",
  "/empresa/centros-custo": "Centros de Custo",
  "/suprimentos/cotacoes": "Cotações",
  "/suprimentos/cotacoes/nova": "Nova Cotação",
  "/suprimentos/pedidos-compra": "Pedidos de Compra",
  "/suprimentos/pedidos-compra/novo": "Novo Pedido de Compra",
  "/suprimentos/conferencias": "Documentos de Entrada",
  "/suprimentos/conferencias/novo": "Novo Documento de Entrada",
  "/suprimentos/tipos-produto": "Tipos de Produto",
  "/suprimentos/unidades": "Unidades de Medida",
  "/suprimentos/relatorios/movimentacoes": "Entradas e Saídas",
  "/suprimentos/relatorios/curva-abc":     "Curva ABC",
  "/suprimentos/relatorios/imd":           "IMD — Demandas",
  "/compras/relatorios/spend":             "SPEND",
  "/compras/relatorios/sla":               "SLA",
  "/compras/relatorios/otd":               "OTD",
  "/suprimentos/condicoes-pagamento": "Cond. de Pagamento",
  "/suprimentos/formas-pagamento": "Formas de Pagamento",
};

// Um segmento que é claramente um id (cuid/uuid/numérico/hash longo), não um
// nome de rota — nunca deve virar título de aba.
function isIdLike(s: string): boolean {
  return (
    /^c[a-z0-9]{16,}$/i.test(s) ||                      // cuid / cuid2
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i.test(s) || // uuid
    /^\d+$/.test(s) ||                                  // id numérico
    (/^[a-z0-9_-]+$/i.test(s) && s.length >= 16)        // hash genérico
  );
}

function titleize(seg: string): string {
  return seg.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function guessTitle(href: string): string {
  // 1º o nome oficial da tela (menu + ⌘K): é o que o usuário vê no menu e não
  // desatualiza quando a tela muda de nome (ex.: "Fluxo de Compras").
  const exata = findRoute(href);
  if (exata && exata.href === href) return exata.label;
  // Telas fora do menu (Nova …, Novo …) e nomes próprios.
  if (ROUTE_TITLES[href]) return ROUTE_TITLES[href];
  // Página da compra: o número está no próprio endereço.
  const compra = href.match(/^\/compras\/compra\/([^/]+)$/);
  if (compra) return `Compra ${decodeURIComponent(compra[1])}`;

  // Pattern matches for dynamic routes
  const patterns: Array<[RegExp, string]> = [
    [/^\/clientes\/[^/]+\/editar$/, "Editar Cliente"],
    [/^\/clientes\/[^/]+$/, "Cliente"],
    [/^\/pedidos-venda\/[^/]+$/, "Pedido de Venda"],
    [/^\/itens\/[^/]+\/editar$/, "Editar Item"],
    [/^\/suprimentos\/produtos\/[^/]+$/, "Produto"],
    [/^\/suprimentos\/fornecedores\/[^/]+$/, "Fornecedor"],
    [/^\/compras\/necessidades\/[^/]+$/, "Solicitação"],
    [/^\/comercial\/minutas\/[^/]+$/, "Minuta"],
    [/^\/suprimentos\/cotacoes\/[^/]+$/, "Cotação"],
    [/^\/suprimentos\/pedidos-compra\/[^/]+$/, "Pedido de Compra"],
    [/^\/suprimentos\/conferencias\/[^/]+$/, "Documento de Entrada"],
    [/^\/suprimentos\/locais-estoque\/[^/]+$/, "Local de Estoque"],
    [/^\/contas-receber\/[^/]+$/, "Conta a Receber"],
    [/^\/contas-pagar\/[^/]+$/, "Conta a Pagar"],
    [/^\/marketing\/inteligencia-comercial\/[^/]+$/, "Concorrente"],
    [/^\/empresa\/colaboradores\/[^/]+$/, "Colaborador"],
    [/^\/pcp\/ordens\/[^/]+$/, "Ordem de Produção"],
    [/^\/rh\/folhas\/[^/]+$/, "Folha"],
  ];
  for (const [regex, title] of patterns) {
    if (regex.test(href)) return title;
  }
  // Fallback: tela pai do menu (com acento e nome oficial), senão o segmento
  // do endereço. NUNCA mostra um id — se o último segmento é id-like (ou
  // "editar" após um id), usa o segmento do recurso (o pai) titleizado.
  if (exata) return exata.label;
  const segs = href.split("/").filter(Boolean);
  let last = segs.pop() ?? "Página";
  if (last === "editar" || last === "novo" || last === "nova") {
    const pai = segs.pop() ?? "";
    last = isIdLike(pai) ? (segs.pop() ?? last) : (pai || last);
  } else if (isIdLike(last)) {
    last = segs.pop() ?? last;
  }
  return titleize(last);
}

// ── Types ────────────────────────────────────────────────────────────────────
export type Tab = {
  id: string;
  href: string;
  title: string;
  icon?: LucideIcon;
  section?: string;
};

type TabsContextType = {
  tabs: Tab[];
  activeHref: string;
  setTabTitle: (title: string) => void;
  closeTab: (id: string) => void;
  closeCurrentTab: () => void;
  replaceCurrentTab: (href: string) => void;
  closeOthers: () => void;
  reorderTabs: (fromId: string, toId: string, side: "before" | "after") => void;
};

// ── Context ──────────────────────────────────────────────────────────────────
const TabsContext = createContext<TabsContextType>({
  tabs: [],
  activeHref: "/",
  setTabTitle: () => {},
  closeTab: () => {},
  closeCurrentTab: () => {},
  replaceCurrentTab: () => {},
  closeOthers: () => {},
  reorderTabs: () => {},
});

export function useTabsContext() {
  return useContext(TabsContext);
}

// ── Hook — pages call this to set their dynamic title ────────────────────────
export function useTabTitle(title: string | null | undefined) {
  const { setTabTitle } = useTabsContext();
  // Tela de etapa dentro da página da compra não troca o título da aba.
  const embutido = useEmbutidoNaCompra();
  useEffect(() => {
    if (title && !embutido) setTabTitle(title);
  }, [title, setTabTitle, embutido]);
}

const TABS_STORAGE_KEY = "erp:open-tabs";

type PersistedTab = { id: string; href: string; title: string; section?: string };

function saveTabs(tabs: Tab[]) {
  try {
    const data: PersistedTab[] = tabs.map(({ id, href, title, section }) => ({ id, href, title, section }));
    localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(data));
  } catch { /* quota exceeded or SSR */ }
}

function loadTabs(): Tab[] {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return [];
    const data: PersistedTab[] = JSON.parse(raw);
    // Strip any query params that might have been saved by a previous broken version
    return data
      .map((t) => ({ ...t, href: t.href.split("?")[0] }))
      .filter((t) => t.href && t.href.startsWith("/"))
      // Telas fixas pegam o nome atual do menu; abas de REGISTRO (fornecedor,
      // compra, processo… — último trecho com id/número) mantêm o título salvo,
      // senão voltavam como "Fornecedor" até a página recarregar o nome.
      .map((t) => ({ ...t, title: abaDeRegistro(t.href) && t.title ? t.title : guessTitle(t.href), icon: findRoute(t.href)?.icon }));
  } catch {
    // Clear corrupted data
    try { localStorage.removeItem(TABS_STORAGE_KEY); } catch { /* ignore */ }
    return [];
  }
}

/** Aba de um registro específico (último trecho parece id/número): /fornecedores/cmxyz…, /compras/compra/PC-0430, /processos/123. */
export function abaDeRegistro(href: string): boolean {
  const ult = href.split("/").filter(Boolean).pop() ?? "";
  return /^c[a-z0-9]{18,}$/.test(ult) || /\d/.test(ult);
}

// ── Provider ─────────────────────────────────────────────────────────────────
/** Mensagem que a tela aberta num popup (iframe) manda para fechá-lo. */
export const MSG_FECHAR_POPUP = "erp-popup-fechar";

/**
 * `popup`: a tela roda dentro do popup de registro (iframe, ver
 * lib/registro-popup). Não cria/grava abas (o localStorage é o mesmo da janela
 * principal) e "fechar a aba atual" fecha o popup.
 */
export function TabsProvider({ children, popup = false }: { children: React.ReactNode; popup?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [tabs, setTabs] = useState<Tab[]>([]);
  const idCounterRef = useRef(0);
  const initializedRef = useRef(false);
  // Href da aba ativa ANTES da navegação atual — para abrir a nova aba ao lado
  // dela (à direita), como no navegador, em vez de jogar pro fim.
  const prevActiveHrefRef = useRef<string | null>(null);
  // Título dinâmico pedido pela página (useTabTitle) por href. O efeito da
  // página roda ANTES do efeito do provider que cria a aba (filho antes do pai):
  // sem guardar aqui, o título se perdia quando o registro carregava rápido e a
  // aba ficava com o nome genérico até outra mudança.
  const titulosRef = useRef(new Map<string, string>());

  // Restore tabs from localStorage on first mount (client only)
  useEffect(() => {
    if (popup || initializedRef.current) return;
    initializedRef.current = true;
    const restored = loadTabs();
    if (restored.length > 0) {
      // Ensure idCounter is beyond any restored ids to avoid collisions
      const maxN = restored.reduce((max, t) => {
        const n = parseInt(t.id.replace("tab-", ""), 10);
        return isNaN(n) ? max : Math.max(max, n);
      }, 0);
      idCounterRef.current = maxN;
      setTabs(restored);
    }
  }, []);

  // Persist tabs whenever they change
  useEffect(() => {
    if (popup) return;
    if (tabs.length > 0) {
      saveTabs(tabs);
    } else if (initializedRef.current) {
      try { localStorage.removeItem(TABS_STORAGE_KEY); } catch { /* ignore */ }
    }
  }, [tabs]);

  // Add or activate tab on route change
  useEffect(() => {
    if (popup || !pathname) return;
    const prevActiveHref = prevActiveHrefRef.current;
    setTabs((prev) => {
      const existing = prev.find((t) => t.href === pathname);
      if (existing) return prev; // already open, just switch
      const id = `tab-${++idCounterRef.current}`;
      const routeEntry = findRoute(pathname);
      const newTab: Tab = {
        id,
        href: pathname,
        title: titulosRef.current.get(pathname) ?? guessTitle(pathname),
        icon: routeEntry?.icon,
        section: routeEntry?.section,
      };
      // Insere a nova aba logo à direita da aba que estava ativa (padrão de
      // navegador); se não houver referência, mantém no fim.
      const at = prevActiveHref ? prev.findIndex((t) => t.href === prevActiveHref) : -1;
      if (at === -1) return [...prev, newTab];
      return [...prev.slice(0, at + 1), newTab, ...prev.slice(at + 1)];
    });
    prevActiveHrefRef.current = pathname;
  }, [pathname]);

  const setTabTitle = useCallback((title: string) => {
    if (pathname) titulosRef.current.set(pathname, title);
    setTabs((prev) =>
      prev.map((t) => (t.href === pathname ? { ...t, title } : t))
    );
  }, [pathname]);

  const closeTab = useCallback((id: string) => {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      if (idx === -1) return prev;
      const closing = prev[idx];
      const next = prev.filter((t) => t.id !== id);
      // If closing the active tab, navigate to an adjacent one
      if (closing.href === pathname && next.length > 0) {
        const target = next[Math.min(idx, next.length - 1)];
        router.push(target.href);
      }
      return next;
    });
  }, [pathname, router]);

  const closeCurrentTab = useCallback(() => {
    if (popup) { window.parent.postMessage({ tipo: MSG_FECHAR_POPUP }, window.location.origin); return; }
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.href === pathname);
      if (idx === -1) return prev;
      const next = prev.filter((_, i) => i !== idx);
      if (next.length > 0) {
        const target = next[Math.min(idx, next.length - 1)];
        router.push(target.href);
      }
      return next;
    });
  }, [pathname, router, popup]);

  // Replace the current tab's destination in place (used after creating a record:
  // navigate to the new record without leaving the "Novo …" tab behind).
  const replaceCurrentTab = useCallback((href: string) => {
    const dest = href.split("?")[0];
    if (dest === pathname) return;
    if (popup) { router.push(href); return; }
    setTabs((prev) => {
      const existingDest = prev.find((t) => t.href === dest);
      // If the destination is already open elsewhere, just drop the current tab.
      if (existingDest) return prev.filter((t) => t.href !== pathname);
      const idx = prev.findIndex((t) => t.href === pathname);
      if (idx === -1) return prev;
      const routeEntry = findRoute(dest);
      const next = [...prev];
      next[idx] = {
        ...prev[idx],
        href: dest,
        title: guessTitle(dest),
        icon: routeEntry?.icon,
        section: routeEntry?.section,
      };
      return next;
    });
    router.push(dest);
  }, [pathname, router, popup]);

  const closeOthers = useCallback(() => {
    setTabs((prev) => prev.filter((t) => t.href === pathname));
  }, [pathname]);

  // Cmd+R (Mac) / Ctrl+R (Windows) → close all other tabs, keep current.
  // Usa a FASE DE CAPTURA para rodar antes de qualquer outro handler e antes do
  // navegador: no Windows o Ctrl+R é o "recarregar página" nativo, então o
  // preventDefault precisa acontecer o mais cedo possível para vencer essa ação.
  // - key.toLowerCase(): cobre Caps Lock / Shift (que mandam "R").
  // - !e.altKey: ignora o AltGr (no Windows AltGr = Ctrl+Alt) p/ não disparar à toa.
  useEffect(() => {
    if (popup) return;
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        setTabs((prev) => prev.filter((t) => t.href === pathname));
      }
    }
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [pathname, popup]);

  const reorderTabs = useCallback((fromId: string, toId: string, side: "before" | "after") => {
    setTabs((prev) => {
      const fromIdx = prev.findIndex((t) => t.id === fromId);
      const toIdx   = prev.findIndex((t) => t.id === toId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      const newToIdx = next.findIndex((t) => t.id === toId);
      next.splice(side === "before" ? newToIdx : newToIdx + 1, 0, moved);
      return next;
    });
  }, []);

  return (
    <TabsContext.Provider value={{ tabs, activeHref: pathname, setTabTitle, closeTab, closeCurrentTab, replaceCurrentTab, closeOthers, reorderTabs }}>
      {children}
    </TabsContext.Provider>
  );
}
