"use client";

// ─────────────────────────────────────────────────────────────────────────────
// Popup de registro (dez/2026, pedido do dono): clicar num link que levaria a
// OUTRA aba de registro (fornecedor, pedido, título, OP…) abre antes um popup
// com a própria tela; dali o usuário escolhe "Abrir em aba" ou só fecha. Assim
// o sistema não acumula abas.
//
// • Links (<a>/<Link>): interceptados aqui, globalmente — nenhuma tela precisa
//   mudar. Critério = `abaDeRegistro` (último trecho do endereço é id/número).
//   Para um link navegar direto, marque-o (ou um ancestral) com
//   `data-sem-popup`. Ctrl/⌘/Shift/clique do meio seguem o navegador.
// • Navegação por código (`router.push` no clique da linha etc.): também é
//   global — o provider troca o roteador do contexto do Next (AppRouterContext)
//   por um que desvia para o popup o push de registro feito DURANTE um clique
//   do usuário (window.event). Push depois de salvar (assíncrono) navega
//   normal. `useAbrirRegistro()` força o popup fora de um clique.
// • Registro já aberto em aba: vai para a aba (não abre popup).
// • Conteúdo: a compra usa o CompraPopup nativo; o resto abre a própria tela
//   num iframe em modo popup (`?popup=1` → middleware → layout sem menu/abas).
// ─────────────────────────────────────────────────────────────────────────────
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { usePathname, useRouter } from "next/navigation";
import { ExternalLink, Loader2, X } from "lucide-react";
import ModalPortal from "@/components/shared/ModalPortal";
import EscClose from "@/components/shared/EscClose";
import CompraPopup from "@/components/compras/CompraPopup";
import { abaDeRegistro, guessTitle, MSG_FECHAR_POPUP, useTabsContext } from "@/lib/tabs-context";

export const PARAM_POPUP = "popup";

type Ctx = { abrir: (href: string) => void; popup: boolean };
const RegistroPopupContext = createContext<Ctx | null>(null);

/**
 * Abre um registro: em popup quando o destino é tela de registro (e estamos na
 * janela principal); senão navega normalmente. Use no lugar de router.push em
 * cliques que levam a um registro.
 */
export function useAbrirRegistro(): (href: string) => void {
  const ctx = useContext(RegistroPopupContext);
  const router = useRouter();
  return useCallback((href: string) => {
    if (ctx) ctx.abrir(href);
    else router.push(href);
  }, [ctx, router]);
}

/** Destino interno de registro que deve abrir em popup (e não em aba nova). */
function destinoDoPopup(href: string, atual: string | null, abertas: Set<string>): URL | null {
  let url: URL;
  try { url = new URL(href, window.location.href); } catch { return null; }
  if (url.origin !== window.location.origin) return null;
  if (url.pathname.startsWith("/api/") || url.pathname === atual) return null;
  if (!abaDeRegistro(url.pathname)) return null;
  if (abertas.has(url.pathname)) return null; // já tem aba: só troca para ela
  return url;
}

/** O push está acontecendo dentro de um clique simples do usuário (fora de áreas `data-sem-popup`)? */
function dentroDeCliqueSimples(): boolean {
  const ev = typeof window !== "undefined" ? (window.event as Event | undefined) : undefined;
  if (!ev || ev.type !== "click") return false;
  const m = ev as MouseEvent;
  if (m.metaKey || m.ctrlKey || m.shiftKey || m.altKey || m.button !== 0) return false;
  const alvo = ev.target as Element | null;
  return !alvo?.closest?.("[data-sem-popup]");
}

export function RegistroPopupProvider({ children, popup = false }: { children: React.ReactNode; popup?: boolean }) {
  const router = useRouter(); // o roteador REAL (este provider está acima do proxy)
  const pathname = usePathname();
  const { tabs } = useTabsContext();
  const [alvo, setAlvo] = useState<URL | null>(null);
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const abertasRef = useRef(new Set<string>());
  abertasRef.current = new Set(tabs.map((t) => t.href));

  const abrir = useCallback((href: string) => {
    // Dentro do popup (iframe) a navegação segue no próprio popup.
    const destino = popup ? null : destinoDoPopup(href, pathRef.current, abertasRef.current);
    if (destino) setAlvo(destino);
    else router.push(href);
  }, [popup, router]);

  // Roteador entregue às telas: push de registro num clique → popup.
  const roteador = useMemo<AppRouterInstance>(() => {
    if (popup) return router;
    return {
      ...router,
      push: (href, opts) => {
        const destino = dentroDeCliqueSimples() ? destinoDoPopup(href, pathRef.current, abertasRef.current) : null;
        if (destino) setAlvo(destino);
        else router.push(href, opts);
      },
    };
  }, [popup, router]);

  // Interceptador global de links de registro (só na janela principal).
  useEffect(() => {
    if (popup) return;
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.closest("[data-sem-popup]")) return;
      if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const destino = destinoDoPopup(a.getAttribute("href") ?? "", pathRef.current, abertasRef.current);
      if (!destino) return;
      // Captura: roda antes do onClick do <Link>, que navegaria (nova aba).
      e.preventDefault();
      e.stopPropagation();
      setAlvo(destino);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [popup]);

  // Dentro do popup: Esc sem nenhum modal aberto na tela fecha o popup.
  useEffect(() => {
    if (!popup) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="listbox"], [role="menu"]')) return;
      window.parent.postMessage({ tipo: MSG_FECHAR_POPUP }, window.location.origin);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popup]);

  return (
    <RegistroPopupContext.Provider value={{ abrir, popup }}>
      <AppRouterContext.Provider value={roteador}>
        {children}
        {alvo && <RegistroPopup alvo={alvo} onClose={() => setAlvo(null)} />}
      </AppRouterContext.Provider>
    </RegistroPopupContext.Provider>
  );
}

function RegistroPopup({ alvo, onClose }: { alvo: URL; onClose: () => void }) {
  const compra = alvo.pathname.match(/^\/compras\/compra\/([^/]+)$/);
  if (compra) {
    const q = alvo.searchParams;
    return (
      <CompraPopup
        alvo={{ numero: decodeURIComponent(compra[1]), empresa: q.get("empresa"), aba: q.get("aba"), doc: q.get("doc") }}
        onClose={onClose}
      />
    );
  }
  return <RegistroIframePopup alvo={alvo} onClose={onClose} />;
}

function RegistroIframePopup({ alvo, onClose }: { alvo: URL; onClose: () => void }) {
  const router = useRouter();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [carregando, setCarregando] = useState(true);
  const [titulo, setTitulo] = useState(() => guessTitle(alvo.pathname));

  const src = (() => {
    const u = new URL(alvo.toString());
    u.searchParams.set(PARAM_POPUP, "1");
    return u.pathname + u.search + u.hash;
  })();

  // A tela dentro do popup pede para fechar (Esc, "fechar aba", excluir…).
  useEffect(() => {
    function onMsg(e: MessageEvent) {
      if (e.origin === window.location.origin && e.data?.tipo === MSG_FECHAR_POPUP) onClose();
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [onClose]);

  /** Endereço atual da tela no popup (o usuário pode ter navegado dentro dele). */
  function enderecoAtual(): string {
    try {
      const loc = iframeRef.current?.contentWindow?.location;
      if (loc && loc.origin === window.location.origin) {
        const u = new URL(loc.href);
        u.searchParams.delete(PARAM_POPUP);
        return u.pathname + u.search + u.hash;
      }
    } catch { /* cross-origin: cai no alvo original */ }
    return alvo.pathname + alvo.search + alvo.hash;
  }

  function aoCarregar() {
    setCarregando(false);
    try {
      const p = iframeRef.current?.contentWindow?.location.pathname;
      if (p) setTitulo(guessTitle(p));
    } catch { /* ignore */ }
  }

  function abrirEmAba() {
    const href = enderecoAtual();
    onClose();
    router.push(href);
  }

  return (
    <ModalPortal>
      {/* Acima do Dialog (9601): o registro pode ser aberto de dentro de um popup, ex. OS na ficha do ativo. */}
      <div
        className="fixed inset-0 z-[9700] flex items-center justify-center bg-black/40 p-[2.5vh]"
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <EscClose onClose={onClose} />
        <div
          role="dialog"
          aria-label={titulo}
          className="relative flex w-[min(1280px,95vw)] h-[95vh] flex-col overflow-hidden rounded-xl bg-background shadow-2xl ring-1 ring-foreground/10"
        >
          <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{titulo}</h2>
            <button
              type="button"
              data-sem-popup
              onClick={abrirEmAba}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Abrir em aba
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Fechar (Esc)"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            {carregando && (
              <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            )}
            <iframe ref={iframeRef} src={src} title={titulo} onLoad={aoCarregar} className="h-full w-full border-0" />
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
