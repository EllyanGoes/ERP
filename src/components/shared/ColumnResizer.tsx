"use client";

// ─────────────────────────────────────────────────────────────────────────────
// Redimensionamento de colunas em TODAS as tabelas do sistema, sem tocar em cada
// tela. Um provider montado no layout observa o <main> e, ao passar o mouse no
// cabeçalho de qualquer <table>, mostra alças nas divisas das colunas:
//   • arrastar  → ajusta a largura manualmente;
//   • duplo-clique → ajusta a coluna ao conteúdo (auto-fit).
// As larguras são persistidas por usuário + tabela (localStorage) e reaplicadas
// ao reabrir a tela. Baixo risco: a tabela só é "congelada" (table-layout fixed)
// depois da 1ª interação OU se já houver largura salva — antes disso fica igual.
// Não injeta DOM dentro da tabela (as alças vivem num portal), evitando conflito
// com o React.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useSession } from "@/lib/session-context";

const MIN_W = 48;

type Handle = { x: number; top: number; height: number; index: number };

function headerCells(table: HTMLTableElement): HTMLTableCellElement[] {
  const head = table.tHead;
  let row: HTMLTableRowElement | null = null;
  if (head && head.rows.length) row = head.rows[head.rows.length - 1];
  else if (table.rows.length) row = table.rows[0];
  if (!row) return [];
  // Ignora tabelas com célula de span (cabeçalho agrupado) — não dá p/ mapear 1:1.
  const cells = Array.from(row.cells) as HTMLTableCellElement[];
  if (cells.some((c) => c.colSpan > 1)) return [];
  return cells;
}

function sig(table: HTMLTableElement): string {
  return headerCells(table).map((c) => (c.textContent || "").trim().slice(0, 16)).join("~");
}

// Coluna congelada à direita (ações ⋮): largura FIXA — só o necessário para o
// botão; larguras salvas/arrastadas não valem para ela.
const STICKY_ACOES_W = 44;
const ehStickyDireita = (th: HTMLTableCellElement) =>
  th.classList.contains("sticky") && th.classList.contains("right-0");

function applyWidths(table: HTMLTableElement, widths: number[]): boolean {
  const ths = headerCells(table);
  if (!ths.length || ths.length !== widths.length) return false;
  const efetivas = ths.map((th, i) => (ehStickyDireita(th) ? STICKY_ACOES_W : widths[i]));
  table.style.tableLayout = "fixed";
  table.style.width = efetivas.reduce((a, b) => a + b, 0) + "px";
  // Nunca mais estreita que o card: sem isso, larguras salvas somando menos que
  // o contêiner encolhem a tabela — a coluna congelada (sticky right, ex.: ⋮)
  // fica "solta" no meio do card em vez de grudada na borda direita.
  table.style.minWidth = "100%";
  ths.forEach((th, i) => { th.style.width = efetivas[i] + "px"; });
  // Marca a tabela como "congelada" p/ a regra global que clipa o conteúdo que
  // ultrapassa a largura da coluna (senão o texto transborda p/ a coluna vizinha).
  table.dataset.colw = "1";
  return true;
}

function measure(table: HTMLTableElement): number[] {
  return headerCells(table).map((th) => Math.round(th.getBoundingClientRect().width));
}

/** `raiz`: id do elemento cujas tabelas ganham alças (ERP: erp-main; PDV: pdv-main). */
export default function ColumnResizer({ raiz = "erp-main" }: { raiz?: string } = {}) {
  const pathname = usePathname();
  const { user } = useSession();
  const uid = user?.id ?? "anon";

  const [mounted, setMounted] = useState(false);
  const [handles, setHandles] = useState<Handle[]>([]);
  const activeRef = useRef<HTMLTableElement | null>(null);
  const dragRef = useRef<null | { table: HTMLTableElement; index: number; startX: number; widths: number[] }>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => { setMounted(true); }, []);

  // Regra global (injetada 1x): em tabelas congeladas, a célula clipa o conteúdo
  // que passa da largura da coluna — assim ele "se esconde" em vez de transbordar.
  useEffect(() => {
    const id = "erp-colw-style";
    if (document.getElementById(id)) return;
    const el = document.createElement("style");
    el.id = id;
    el.textContent =
      'table[data-colw="1"] > thead > tr > th,' +
      'table[data-colw="1"] > tbody > tr > td,' +
      'table[data-colw="1"] > tbody > tr > th,' +
      'table[data-colw="1"] > tr > td,' +
      'table[data-colw="1"] > tr > th{overflow:hidden;text-overflow:ellipsis;}';
    document.head.appendChild(el);
  }, []);

  // Ao trocar de tela, some com alças de uma tabela que não existe mais.
  useEffect(() => { activeRef.current = null; setHandles([]); }, [pathname]);

  const lsKey = useCallback((table: HTMLTableElement) => `erp:colw:${uid}:${pathname}#${sig(table)}`, [uid, pathname]);

  const load = useCallback((table: HTMLTableElement): number[] | null => {
    try { const r = localStorage.getItem(lsKey(table)); return r ? (JSON.parse(r) as number[]) : null; } catch { return null; }
  }, [lsKey]);
  const save = useCallback((table: HTMLTableElement, w: number[]) => {
    try { localStorage.setItem(lsKey(table), JSON.stringify(w)); } catch { /* storage cheio */ }
  }, [lsKey]);

  // "Restaurar padrão" (menu Colunas do DataTable): apaga as larguras salvas da
  // tela e devolve as tabelas ao layout automático.
  useEffect(() => {
    function reset() {
      const prefixo = `erp:colw:${uid}:${pathname}#`;
      try {
        Object.keys(localStorage).filter((k) => k.startsWith(prefixo)).forEach((k) => localStorage.removeItem(k));
      } catch { /* ignore */ }
      const root = document.getElementById(raiz) || document.body;
      root.querySelectorAll("table").forEach((t) => {
        const table = t as HTMLTableElement;
        if (table.dataset.colw !== "1") return;
        table.style.tableLayout = ""; table.style.width = ""; table.style.minWidth = "";
        headerCells(table).forEach((th) => { th.style.width = ""; });
        delete table.dataset.colw;
      });
      setHandles([]);
    }
    window.addEventListener("erp:colw-reset", reset);
    return () => window.removeEventListener("erp:colw-reset", reset);
  }, [uid, pathname, raiz]);

  // ── Reaplica larguras salvas às tabelas da tela (e quando o React re-renderiza)
  const applyStored = useCallback(() => {
    const root = document.getElementById(raiz) || document.body;
    root.querySelectorAll("table").forEach((t) => {
      const table = t as HTMLTableElement;
      const ths = headerCells(table);
      if (ths.length < 2) return;
      const stored = load(table);
      if (!stored || stored.length !== ths.length) return;
      // Reaplica se o React limpou o estilo (nós não observamos 'attributes',
      // então nossos writes não disparam o observer → sem loop).
      if (table.style.tableLayout !== "fixed" || !ths[0].style.width) applyWidths(table, stored);
    });
  }, [load, raiz]);

  useEffect(() => {
    if (!mounted) return;
    applyStored();
    const root = document.getElementById(raiz) || document.body;
    const obs = new MutationObserver(() => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(applyStored);
    });
    obs.observe(root, { childList: true, subtree: true });
    return () => { obs.disconnect(); if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [mounted, applyStored, raiz]);

  // ── Alças de redimensionamento (posições calculadas do DOM, sem injetar nada)
  const computeHandles = useCallback(() => {
    if (dragRef.current) return;
    const table = activeRef.current;
    if (!table || !document.body.contains(table)) { activeRef.current = null; setHandles([]); return; }
    const ths = headerCells(table);
    if (ths.length < 2) { setHandles([]); return; }
    setHandles(ths.map((th, i) => {
      const r = th.getBoundingClientRect();
      return { x: r.right, top: r.top, height: r.height, index: i };
    }));
  }, []);

  const scheduleCompute = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(computeHandles);
  }, [computeHandles]);

  useEffect(() => {
    if (!mounted) return;
    function onOver(e: MouseEvent) {
      if (dragRef.current) return;
      const el = e.target as HTMLElement;
      const table = el.closest?.(`#${raiz} table`) as HTMLTableElement | null;
      if (table && table !== activeRef.current && headerCells(table).length >= 2) {
        activeRef.current = table;
        computeHandles();
      }
    }
    document.addEventListener("mouseover", onOver, true);
    window.addEventListener("scroll", scheduleCompute, true);
    window.addEventListener("resize", scheduleCompute);
    return () => {
      document.removeEventListener("mouseover", onOver, true);
      window.removeEventListener("scroll", scheduleCompute, true);
      window.removeEventListener("resize", scheduleCompute);
    };
  }, [mounted, computeHandles, scheduleCompute, raiz]);

  // ── Arrastar
  const onDragMove = useCallback((e: MouseEvent) => {
    const d = dragRef.current; if (!d) return;
    const delta = e.clientX - d.startX;
    const widths = [...d.widths];
    widths[d.index] = Math.max(MIN_W, d.widths[d.index] + delta);
    applyWidths(d.table, widths);
  }, []);

  const onDragUp = useCallback(() => {
    const d = dragRef.current; if (!d) return;
    save(d.table, measure(d.table));
    dragRef.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    window.removeEventListener("mousemove", onDragMove);
    window.removeEventListener("mouseup", onDragUp);
    computeHandles();
  }, [save, onDragMove, computeHandles]);

  const startDrag = useCallback((e: React.MouseEvent, index: number) => {
    e.preventDefault(); e.stopPropagation();
    const table = activeRef.current; if (!table) return;
    const widths = measure(table);
    applyWidths(table, widths); // congela (fixed) na 1ª interação
    dragRef.current = { table, index, startX: e.clientX, widths };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    setHandles([]);
    window.addEventListener("mousemove", onDragMove);
    window.addEventListener("mouseup", onDragUp);
  }, [onDragMove, onDragUp]);

  // ── Duplo-clique: ajusta a coluna ao conteúdo
  const autofit = useCallback((e: React.MouseEvent, index: number) => {
    e.preventDefault(); e.stopPropagation();
    const table = activeRef.current; if (!table) return;
    const ths = headerCells(table);
    const widths = measure(table);
    // Mede a largura natural da coluna: layout auto, demais colunas travadas.
    table.style.tableLayout = "auto";
    ths.forEach((th, i) => { th.style.width = i === index ? "" : widths[i] + "px"; });
    const natural = Math.ceil(ths[index].getBoundingClientRect().width) + 2;
    widths[index] = Math.max(MIN_W, natural);
    applyWidths(table, widths);
    save(table, widths);
    computeHandles();
  }, [save, computeHandles]);

  if (!mounted || !handles.length) return null;

  return createPortal(
    <>
      {handles.map((h) => (
        <div
          key={h.index}
          onMouseDown={(e) => startDrag(e, h.index)}
          onDoubleClick={(e) => autofit(e, h.index)}
          title="Arraste para redimensionar · duplo-clique ajusta ao conteúdo"
          style={{ position: "fixed", left: h.x - 3, top: h.top, width: 7, height: h.height, cursor: "col-resize", zIndex: 40, pointerEvents: "auto" }}
          className="group"
        >
          <div className="mx-auto h-full w-px bg-transparent transition-colors group-hover:bg-blue-500/70" />
        </div>
      ))}
    </>,
    document.body,
  );
}
