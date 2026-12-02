"use client";

// ── FiltroPeriodo — PADRÃO do sistema para filtro de período (dez/2026) ──────
// Decisão do dono: filtro de período NUNCA ocupa dois campos de data lado a
// lado na barra. Na barra fica UM botão compacto ("Vencimento: 01/11 – 30/11/2026")
// e o "de … até" fica DENTRO do popover: atalhos (Hoje, Este mês, …), campos
// De/Até digitáveis (DD/MM/AAAA) e um calendário de intervalo.
//
//   <FiltroPeriodo rotulo="Vencimento" de={de} ate={ate} onChange={(de, ate) => { setDe(de); setAte(ate); }} />
//
// • Valores em ISO "YYYY-MM-DD" ("" = sem limite) — de/até INCLUSIVOS, mesma
//   semântica dos antigos pares de DatePicker (persistência fica na tela).
// • Atalho aplica e fecha na hora; datas manuais aplicam no "Aplicar", Enter
//   ou ao clicar fora. ESC descarta o rascunho e fecha só o popover (não o modal pai).
// • `obrigatorio`: período sempre fechado (sem "×"/Limpar/"Todo o período").
// • Na barra de chips (FilterBar) passe triggerClassName={CHIP_TRIGGER}.
// Campos de data de FORMULÁRIO (vigência, prazo, afastamento…) continuam com
// DatePicker — este componente é só para filtros de consulta.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";

// ── helpers de data (sempre string ISO, sem fuso) ────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function formatBR(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
}

/** "DD/MM/AAAA" → ISO ("" se inválido, inclusive 31/02). */
function parseBR(s: string): string {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return "";
  const [, d, mo, y] = m;
  const dt = new Date(Number(y), Number(mo) - 1, Number(d));
  if (dt.getFullYear() !== Number(y) || dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d)) return "";
  return `${y}-${mo}-${d}`;
}

function autoFmt(raw: string): string {
  const dg = raw.replace(/\D/g, "").slice(0, 8);
  if (dg.length <= 2) return dg;
  if (dg.length <= 4) return `${dg.slice(0, 2)}/${dg.slice(2)}`;
  return `${dg.slice(0, 2)}/${dg.slice(2, 4)}/${dg.slice(4)}`;
}

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIAS = ["D", "S", "T", "Q", "Q", "S", "S"];

function grade(ano: number, mes: number) {
  const ini = new Date(ano, mes, 1).getDay();
  const cells: { iso: string; atual: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(ano, mes, 1 - ini + i);
    cells.push({ iso: toISO(d), atual: d.getMonth() === mes });
  }
  return cells;
}

/** Rótulo do período: "01/11 – 30/11/2026", "a partir de 01/11/2026", "até 30/11/2026". */
export function rotuloPeriodo(de: string, ate: string, vazio = "qualquer data"): string {
  if (de && ate) {
    if (de === ate) return formatBR(de);
    if (de.slice(0, 4) === ate.slice(0, 4)) return `${formatBR(de).slice(0, 5)} – ${formatBR(ate)}`;
    return `${formatBR(de)} – ${formatBR(ate)}`;
  }
  if (de) return `a partir de ${formatBR(de)}`;
  if (ate) return `até ${formatBR(ate)}`;
  return vazio;
}

/** Forma {from,to} usada por telas que guardam o período num objeto só. */
export type DateRange = { from: string; to: string };

export type AtalhoPeriodo = { label: string; de: string; ate: string };

/** Atalhos padrão (calculados na hora — "hoje" é o dia do clique). */
export function atalhosPeriodo(): AtalhoPeriodo[] {
  const h = new Date();
  const y = h.getFullYear(), m = h.getMonth();
  const menos = (dias: number) => { const d = new Date(h); d.setDate(d.getDate() - dias); return d; };
  const iniSemana = new Date(y, m, h.getDate() - h.getDay());
  const fimSemana = new Date(y, m, h.getDate() - h.getDay() + 6);
  return [
    { label: "Hoje", de: toISO(h), ate: toISO(h) },
    { label: "Esta semana", de: toISO(iniSemana), ate: toISO(fimSemana) },
    { label: "Este mês", de: toISO(new Date(y, m, 1)), ate: toISO(new Date(y, m + 1, 0)) },
    { label: "Mês passado", de: toISO(new Date(y, m - 1, 1)), ate: toISO(new Date(y, m, 0)) },
    { label: "Últimos 30 dias", de: toISO(menos(29)), ate: toISO(h) },
    { label: "Últimos 90 dias", de: toISO(menos(89)), ate: toISO(h) },
    { label: "Este ano", de: `${y}-01-01`, ate: `${y}-12-31` },
    { label: "Todo o período", de: "", ate: "" },
  ];
}

// ── Componente ───────────────────────────────────────────────────────────────

export default function FiltroPeriodo({
  rotulo = "Período",
  de,
  ate,
  onChange,
  atalhos = true,
  obrigatorio = false,
  textoVazio = "qualquer data",
  align = "start",
  className,
  triggerClassName,
  disabled,
  title,
}: {
  /** Nome do campo filtrado (ex.: "Vencimento", "Emissão"). "" = só as datas. */
  rotulo?: string;
  /** ISO "YYYY-MM-DD" ou "". */
  de: string;
  ate: string;
  /** Recebe o período aplicado (ISO ou ""). Sempre de ≤ até. */
  onChange: (de: string, ate: string) => void;
  /** false esconde os atalhos; uma lista substitui os padrões. */
  atalhos?: boolean | AtalhoPeriodo[];
  /** Período sempre fechado: sem limpar nem "Todo o período". */
  obrigatorio?: boolean;
  /** Texto do botão sem período (padrão "qualquer data"). */
  textoVazio?: string;
  /** Alinhamento do popover em relação ao botão. */
  align?: "start" | "end";
  className?: string;
  /** Classes do botão (ex.: CHIP_TRIGGER na barra de chips, "h-8"). */
  triggerClassName?: string;
  disabled?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [dDe, setDDe] = useState(de);
  const [dAte, setDAte] = useState(ate);
  const [tDe, setTDe] = useState(formatBR(de));
  const [tAte, setTAte] = useState(formatBR(ate));
  const [picking, setPicking] = useState<"de" | "ate">("de");
  const [hover, setHover] = useState("");
  const hoje = toISO(new Date());
  const [view, setView] = useState(() => { const s = de || ate || hoje; return { ano: Number(s.slice(0, 4)), mes: Number(s.slice(5, 7)) - 1 }; });
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const deRef = useRef<HTMLInputElement>(null);
  const ateRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMounted(true); }, []);

  const lista: AtalhoPeriodo[] = atalhos === false ? [] : Array.isArray(atalhos) ? atalhos : atalhosPeriodo();
  const atalhosVisiveis = obrigatorio ? lista.filter((a) => a.de && a.ate) : lista;

  const abrir = () => {
    if (disabled) return;
    setDDe(de); setDAte(ate); setTDe(formatBR(de)); setTAte(formatBR(ate));
    setPicking("de"); setHover("");
    const s = de || ate || hoje;
    setView({ ano: Number(s.slice(0, 4)), mes: Number(s.slice(5, 7)) - 1 });
    setOpen(true);
  };

  const fechar = useCallback((focarBotao = true) => {
    setOpen(false);
    if (focarBotao) btnRef.current?.focus();
  }, []);

  /** Aplica um período (normaliza ordem; obrigatório completa a ponta vazia). */
  const aplicarValores = useCallback((novoDe: string, novoAte: string) => {
    let a = novoDe, b = novoAte;
    if (a && b && b < a) [a, b] = [b, a];
    if (obrigatorio) {
      if (!a && !b) return; // nada válido — mantém o período atual
      if (!a) a = b;
      if (!b) b = a;
    }
    if (a !== de || b !== ate) onChange(a, b);
  }, [obrigatorio, de, ate, onChange]);

  // Rascunho → aplica (texto digitado incompleto/ inválido é ignorado).
  const aplicarRascunho = useCallback(() => {
    aplicarValores(dDe, dAte);
  }, [aplicarValores, dDe, dAte]);

  // Posição do popover (portal, fixed) — vira para cima quando não cabe.
  const calcular = useCallback(() => {
    const host = wrapRef.current;
    if (!host) return;
    const r = host.getBoundingClientRect();
    const M = 8;
    const w = popRef.current?.offsetWidth ?? 300;
    const h = popRef.current?.offsetHeight ?? 380;
    const abaixo = window.innerHeight - r.bottom - M, acima = r.top - M;
    const cima = abaixo < h && acima > abaixo;
    const base = align === "end" ? r.right - w : r.left;
    const left = Math.max(M, Math.min(base, window.innerWidth - w - M));
    setPos(cima ? { bottom: window.innerHeight - r.top + 6, left } : { top: r.bottom + 6, left });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    calcular();
    const raf = requestAnimationFrame(() => { calcular(); popRef.current?.focus({ preventScroll: true }); });
    window.addEventListener("scroll", calcular, true);
    window.addEventListener("resize", calcular);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", calcular, true); window.removeEventListener("resize", calcular); };
  }, [open, calcular]);

  // Clique fora aplica o rascunho e fecha.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || popRef.current?.contains(t)) return;
      aplicarRascunho();
      fechar(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, aplicarRascunho, fechar]);

  // ESC fecha SÓ o popover: escuta na fase de captura da window (antes do
  // EscClose e dos dialogs, que ouvem no document) e para a propagação.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fechar();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, fechar]);

  // ── edição do rascunho ─────────────────────────────────────────────────────
  function setRascunho(a: string, b: string) {
    setDDe(a); setDAte(b); setTDe(formatBR(a)); setTAte(formatBR(b));
  }

  function clicarDia(iso: string) {
    if (picking === "de" || !dDe) {
      setRascunho(iso, "");
      setPicking("ate");
    } else {
      const [a, b] = iso < dDe ? [iso, dDe] : [dDe, iso];
      setRascunho(a, b);
      setPicking("de");
    }
  }

  function digitar(campo: "de" | "ate", raw: string) {
    const f = autoFmt(raw);
    if (campo === "de") setTDe(f); else setTAte(f);
    const iso = f.length === 10 ? parseBR(f) : "";
    if (f === "") { if (campo === "de") setDDe(""); else setDAte(""); return; }
    if (!iso) return;
    if (campo === "de") setDDe(iso); else setDAte(iso);
    setView({ ano: Number(iso.slice(0, 4)), mes: Number(iso.slice(5, 7)) - 1 });
    if (campo === "de") { setPicking("ate"); setTimeout(() => ateRef.current?.focus(), 0); }
  }

  function onKeyInput(e: React.KeyboardEvent) {
    if (e.key === "Enter") { e.preventDefault(); aplicarRascunho(); fechar(); }
  }

  function navMes(delta: number) {
    setView((v) => { const d = new Date(v.ano, v.mes + delta, 1); return { ano: d.getFullYear(), mes: d.getMonth() }; });
  }

  // ── render ─────────────────────────────────────────────────────────────────
  const temValor = !!(de || ate);
  const texto = rotuloPeriodo(de, ate, textoVazio);
  const efetivoAte = picking === "ate" && dDe && !dAte && hover ? hover : dAte;
  const lo = dDe && efetivoAte ? (dDe <= efetivoAte ? dDe : efetivoAte) : dDe;
  const hi = dDe && efetivoAte ? (dDe <= efetivoAte ? efetivoAte : dDe) : dDe;
  const ateInvalido = !!(dDe && dAte && dAte < dDe);
  const podeAplicar = !obrigatorio || !!(dDe || dAte);

  return (
    <div ref={wrapRef} className={cn("relative inline-flex", className)}>
      <div
        className={cn(
          "inline-flex items-center h-9 max-w-full rounded-lg border bg-card text-sm transition-colors",
          open ? "border-info ring-2 ring-info/20" : "border-border hover:bg-muted",
          disabled && "opacity-60",
          triggerClassName,
          "px-0", // o padding fica no botão interno (área de clique inteira)
        )}
      >
        <button
          ref={btnRef}
          type="button"
          disabled={disabled}
          onClick={() => { if (open) { aplicarRascunho(); fechar(false); } else abrir(); }}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={title ?? (rotulo ? `${rotulo}: ${texto}` : texto)}
          className={cn("inline-flex items-center gap-1.5 h-full min-w-0 pl-2.5 outline-none rounded-[inherit] focus-visible:ring-2 focus-visible:ring-info/40", temValor && !obrigatorio ? "pr-1" : "pr-2.5")}
        >
          <CalendarDays className={cn("w-3.5 h-3.5 shrink-0", temValor ? "text-info" : "text-muted-foreground")} />
          <span className="truncate whitespace-nowrap">
            {rotulo && <span className="text-muted-foreground">{rotulo}: </span>}
            <span className={cn(temValor ? "text-foreground font-medium" : "text-muted-foreground")}>{texto}</span>
          </span>
        </button>
        {temValor && !obrigatorio && !disabled && (
          <button
            type="button"
            onClick={() => { onChange("", ""); setOpen(false); }}
            title="Limpar período"
            aria-label="Limpar período"
            className="mr-1.5 p-0.5 rounded-full text-muted-foreground/70 hover:text-foreground hover:bg-muted shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {mounted && open && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label={rotulo ? `Filtro de período — ${rotulo}` : "Filtro de período"}
          tabIndex={-1}
          style={{ position: "fixed", zIndex: 9999, top: pos?.top, bottom: pos?.bottom, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
          className="w-[min(34rem,calc(100vw-1rem))] max-h-[calc(100vh-1rem)] overflow-y-auto bg-card text-foreground border border-border rounded-xl shadow-xl outline-none flex flex-col sm:flex-row"
        >
          {atalhosVisiveis.length > 0 && (
            <div className="grid grid-cols-2 gap-1 p-2 border-b border-border sm:flex sm:flex-col sm:w-40 sm:shrink-0 sm:border-b-0 sm:border-r">
              {atalhosVisiveis.map((a) => {
                const ativo = a.de === dDe && a.ate === dAte;
                return (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => { aplicarValores(a.de, a.ate); fechar(); }}
                    className={cn(
                      "text-left text-sm px-2.5 py-1.5 rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-info/40",
                      ativo ? "bg-info/10 text-info font-medium" : "text-foreground hover:bg-muted",
                    )}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex-1 min-w-0 p-3">
            {/* De / Até digitáveis */}
            <div className="flex items-end gap-2 mb-3">
              {(["de", "ate"] as const).map((campo) => (
                <label key={campo} className="flex-1 min-w-0">
                  <span className="block text-[11px] font-medium text-muted-foreground mb-1">{campo === "de" ? "De" : "Até"}</span>
                  <input
                    ref={campo === "de" ? deRef : ateRef}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore=""
                    placeholder="DD/MM/AAAA"
                    maxLength={10}
                    value={campo === "de" ? tDe : tAte}
                    onFocus={() => setPicking(campo)}
                    onChange={(e) => digitar(campo, e.target.value)}
                    onKeyDown={onKeyInput}
                    aria-invalid={campo === "ate" && ateInvalido}
                    className={cn(
                      "w-full h-8 px-2 rounded-lg border bg-card text-sm text-center tabular-nums outline-none transition-colors placeholder:text-muted-foreground/60",
                      picking === campo ? "border-info ring-1 ring-info/20" : "border-border",
                      campo === "ate" && ateInvalido && "border-danger",
                    )}
                  />
                </label>
              ))}
            </div>
            {ateInvalido && <p className="-mt-2 mb-2 text-[11px] text-danger">“Até” é antes de “De” — as datas serão invertidas ao aplicar.</p>}

            {/* Calendário de intervalo */}
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => navMes(-1)} aria-label="Mês anterior" className="p-1 rounded-md hover:bg-muted"><ChevronLeft className="w-4 h-4 text-muted-foreground" /></button>
              <span className="text-sm font-semibold select-none">{MESES[view.mes]} {view.ano}</span>
              <button type="button" onClick={() => navMes(1)} aria-label="Próximo mês" className="p-1 rounded-md hover:bg-muted"><ChevronRight className="w-4 h-4 text-muted-foreground" /></button>
            </div>
            <div className="grid grid-cols-7 mb-1">
              {DIAS.map((d, i) => <div key={i} className="text-center text-[11px] font-medium text-muted-foreground">{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => setHover("")}>
              {grade(view.ano, view.mes).map(({ iso, atual }) => {
                const ponta = iso === lo || iso === hi;
                const meio = !!(lo && hi && iso > lo && iso < hi);
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => clicarDia(iso)}
                    onMouseEnter={() => setHover(iso)}
                    aria-label={formatBR(iso)}
                    aria-pressed={ponta}
                    className={cn(
                      "relative h-8 text-[13px] flex items-center justify-center select-none transition-colors",
                      !atual && "text-muted-foreground/50",
                      meio && "bg-info/10 text-info",
                      !ponta && !meio && "hover:bg-muted rounded-full",
                      iso === hoje && !ponta && "font-semibold text-info",
                    )}
                  >
                    {ponta && <span className="absolute inset-0.5 rounded-full bg-info" />}
                    <span className={cn("relative", ponta && "text-white font-medium")}>{Number(iso.slice(8))}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              {!obrigatorio ? (
                <button type="button" onClick={() => { aplicarValores("", ""); fechar(); }} className="text-xs font-medium text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted">
                  Limpar
                </button>
              ) : <span />}
              <button
                type="button"
                disabled={!podeAplicar}
                onClick={() => { aplicarRascunho(); fechar(); }}
                className="h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
