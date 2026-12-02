"use client";

// Peças comuns das telas do arquivo fiscal (Notas Recebidas, Notas Emitidas,
// CT-e) — padrões inspirados no Qive: faixa de período com o total, busca no
// conteúdo da nota, seleção em lote (etiquetas, relatório, .zip dos XMLs) e
// ações que aparecem ao passar o mouse na linha.
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/session-context";
import * as XLSX from "xlsx";
import { zipSync, strToU8 } from "fflate";
import DatePicker from "@/components/shared/DatePicker";
import SelectMenu from "@/components/shared/SelectMenu";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { CalendarDays, ChevronDown, Copy, Download, FileSpreadsheet, HelpCircle, Loader2, Search, Tag, X } from "lucide-react";

export const fmtBRL = (v: number | null | undefined) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataBr = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";
export const cnpjFmt = (c: string | null | undefined) => !c ? "—" : c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : c.length === 11 ? c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : c;

/** "Período de emissão: [de] a [até]" à esquerda, "Valor total das N notas: R$" à direita. */
export function PeriodoTotal({ de, ate, onDe, onAte, quantidade, valor, rotulo = "notas" }: {
  de: string; ate: string; onDe: (v: string) => void; onAte: (v: string) => void; quantidade: number | null; valor: number | null; rotulo?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/60 px-4 py-2.5 text-sm">
      <CalendarDays className="w-4 h-4 text-muted-foreground" />
      <span className="text-muted-foreground">Período de emissão:</span>
      <DatePicker value={de} onChange={(v) => onDe(v ?? "")} placeholder="início" className="w-36" />
      <span className="text-muted-foreground">a</span>
      <DatePicker value={ate} onChange={(v) => onAte(v ?? "")} placeholder="hoje" className="w-36" />
      {(de || ate) && <button onClick={() => { onDe(""); onAte(""); }} className="text-xs text-info hover:underline">Todo o período</button>}
      <span className="ml-auto text-muted-foreground">
        Valor total das <b className="text-foreground">{quantidade ?? "…"}</b> {rotulo}: <b className="text-foreground">{valor == null ? "…" : fmtBRL(valor)}</b>
      </span>
    </div>
  );
}

/** Busca com seletor "Dados principais" × "Conteúdo da nota" (itens, NCM, CFOP, observações). */
export function BuscaConteudo({ campo, onCampo, q, onQ, placeholderPrincipal }: { campo: string; onCampo: (v: string) => void; q: string; onQ: (v: string) => void; placeholderPrincipal: string }) {
  return (
    <div className="flex flex-1 min-w-[22rem] items-stretch">
      <SelectMenu value={campo} onChange={onCampo} className="w-32 shrink-0" triggerClassName="rounded-r-none h-9"
        options={[{ value: "principal", label: "Principais" }, { value: "conteudo", label: "Conteúdo" }]} />
      <div className="relative flex-1">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
        <Input value={q} onChange={(e) => onQ(e.target.value)} className="pl-8 rounded-l-none border-l-0 h-9"
          placeholder={campo === "conteudo" ? "Busque por produto, código, NCM, CFOP ou texto da nota…" : placeholderPrincipal} />
        {q && <button onClick={() => onQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>}
      </div>
    </div>
  );
}

export function EtiquetasChips({ etiquetas }: { etiquetas: string[] }) {
  if (!etiquetas?.length) return <span className="text-muted-foreground">—</span>;
  return <span className="flex flex-wrap gap-1">{etiquetas.map((e) => <span key={e} className="rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 px-1.5 py-px text-[10px] font-medium">{e}</span>)}</span>;
}

/** Menu de etiquetas (aplicar/remover) para uma lista de ids. */
export function EtiquetasMenu({ tipo, ids, onFeito, rotulo = "Etiquetas", compacto, soIcone }: { tipo: "emitida" | "recebida" | "cte"; ids: string[]; onFeito: () => void; rotulo?: string; compacto?: boolean; soIcone?: boolean }) {
  const [todas, setTodas] = useState<string[]>([]);
  const [nova, setNova] = useState("");
  const carregar = () => fetch("/api/fiscal/etiquetas").then((r) => r.json()).then((j) => setTodas(j.data ?? [])).catch(() => {});
  async function aplicar(body: { adicionar?: string[]; remover?: string[] }) {
    await fetch("/api/fiscal/etiquetas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo, ids, ...body }) });
    setNova(""); onFeito(); carregar();
  }
  return (
    <DropdownMenu onOpenChange={(v) => v && carregar()}>
      <DropdownMenuTrigger render={<button disabled={!ids.length} title={soIcone ? "Etiquetas (das selecionadas)" : undefined} className={cn("flex items-center gap-1.5 text-sm disabled:opacity-40", compacto ? "px-2 py-1 rounded hover:bg-white/10" : soIcone ? "h-8 px-1.5 rounded-lg hover:bg-muted" : "h-9 px-2.5 rounded-lg hover:bg-muted")} />}>
        <Tag className="w-4 h-4" /> {!soIcone && rotulo} <ChevronDown className="w-3 h-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <div className="p-2 flex gap-1" onKeyDown={(e) => e.stopPropagation()}>
          <Input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Nova etiqueta…" className="h-8"
            onKeyDown={(e) => { if (e.key === "Enter" && nova.trim()) aplicar({ adicionar: [nova.trim()] }); }} />
        </div>
        {todas.length > 0 && <DropdownMenuSeparator />}
        {todas.map((t) => (
          <div key={t} className="flex items-center gap-1 px-1">
            <DropdownMenuItem className="flex-1" onClick={() => aplicar({ adicionar: [t] })}>+ {t}</DropdownMenuItem>
            <button className="text-xs text-muted-foreground hover:text-danger px-1" title={`Remover "${t}" dos selecionados`} onClick={() => aplicar({ remover: [t] })}>remover</button>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type ColunaRelatorio<T> = { titulo: string; valor: (r: T) => string | number | null };

/** Baixa os XMLs (no navegador, em .zip) — sem limite de tamanho do servidor. */
export async function baixarZipXml(itens: { nome: string; href: string }[], arquivo: string, onProgresso?: (n: number) => void) {
  const files: Record<string, Uint8Array> = {};
  let n = 0;
  for (const it of itens) {
    const r = await fetch(it.href).catch(() => null);
    if (r?.ok) files[it.nome] = new Uint8Array(await r.arrayBuffer());
    onProgresso?.(++n);
  }
  if (!Object.keys(files).length) files["LEIA-ME.txt"] = strToU8("Nenhum XML disponível para as notas selecionadas.");
  const zip = zipSync(files, { level: 6 });
  const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a"); a.href = url; a.download = arquivo; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Barra de ações em lote ("Selecionar todas 0/880", Etiquetas, Relatórios, Baixar e compartilhar, extras). */
export function BarraSelecao<T extends { id: string; chave?: string | null }>({ tipo, linhas, selecionados, onSelecionar, onAtualizar, colunasRelatorio, nomeArquivo, xmlDe, extras, direita }: {
  tipo: "emitida" | "recebida" | "cte";
  linhas: T[]; selecionados: Set<string>; onSelecionar: (s: Set<string>) => void; onAtualizar: () => void;
  colunasRelatorio: ColunaRelatorio<T>[]; nomeArquivo: string; xmlDe: (r: T) => { nome: string; href: string } | null; extras?: React.ReactNode; direita?: React.ReactNode;
}) {
  const [zipando, setZipando] = useState<{ n: number; total: number } | null>(null);
  const alvo = selecionados.size ? linhas.filter((l) => selecionados.has(l.id)) : linhas;
  const todos = linhas.length > 0 && selecionados.size === linhas.length;
  // Planilha (.xlsx) do que está na tela: as selecionadas ou toda a lista
  // filtrada (busca, vínculo, manifestação, etiqueta, período já vêm aplicados).
  function exportar() {
    const linhasPlan = alvo.map((r) => Object.fromEntries(colunasRelatorio.map((c) => [c.titulo, c.valor(r) ?? ""])));
    const ws = XLSX.utils.json_to_sheet(linhasPlan, { header: colunasRelatorio.map((c) => c.titulo) });
    // Largura das colunas pelo maior conteúdo (limitada), para abrir legível.
    ws["!cols"] = colunasRelatorio.map((c) => ({ wch: Math.min(60, Math.max(c.titulo.length, ...linhasPlan.map((l) => String(l[c.titulo] ?? "").length)) + 2) }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Notas");
    const hoje = new Date();
    const carimbo = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
    XLSX.writeFile(wb, `${nomeArquivo}-${carimbo}${selecionados.size ? `-${selecionados.size}-selecionadas` : ""}.xlsx`);
  }
  const rotuloExportar = selecionados.size ? `Exportar ${selecionados.size} selecionada${selecionados.size > 1 ? "s" : ""} (Excel)` : `Exportar planilha (Excel) — ${linhas.length} da lista`;
  async function zip() {
    const itens = alvo.map(xmlDe).filter((x): x is { nome: string; href: string } => !!x);
    setZipando({ n: 0, total: itens.length });
    await baixarZipXml(itens, `${nomeArquivo}-xml.zip`, (n) => setZipando({ n, total: itens.length }));
    setZipando(null);
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button onClick={() => onSelecionar(todos ? new Set() : new Set(linhas.map((l) => l.id)))} title={todos ? "Limpar seleção" : "Selecionar todas"}
        className="flex items-center gap-1.5 h-8 px-2 rounded-lg border border-border bg-card text-xs hover:bg-muted">
        <span className={cn("w-3.5 h-3.5 rounded border flex items-center justify-center", todos ? "bg-primary border-primary text-primary-foreground" : selecionados.size ? "bg-primary/40 border-primary" : "border-muted-foreground/50")}>{todos && <svg viewBox="0 0 12 12" className="w-2.5 h-2.5"><path d="M2 6l3 3 5-6" stroke="currentColor" strokeWidth="2" fill="none" /></svg>}</span>
        <span className="tabular-nums text-muted-foreground">{selecionados.size}/{linhas.length}</span>
      </button>
      <EtiquetasMenu tipo={tipo} ids={Array.from(selecionados)} onFeito={onAtualizar} soIcone />
      <DropdownMenu>
        <DropdownMenuTrigger render={<button title="Relatórios" className="flex items-center gap-1 h-8 px-1.5 rounded-lg text-sm hover:bg-muted" />}>
          <FileSpreadsheet className="w-4 h-4" /> <ChevronDown className="w-3 h-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={exportar} disabled={!alvo.length}><FileSpreadsheet className="w-3.5 h-3.5 mr-2" /> {rotuloExportar}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button disabled={!!zipando} title="Baixar e compartilhar" className="flex items-center gap-1 h-8 px-1.5 rounded-lg text-sm hover:bg-muted disabled:opacity-60" />}>
          {zipando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          {zipando ? <span className="text-xs">{zipando.n}/{zipando.total}</span> : null} <ChevronDown className="w-3 h-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={exportar} disabled={!alvo.length}><FileSpreadsheet className="w-3.5 h-3.5 mr-2" /> {rotuloExportar}</DropdownMenuItem>
          <DropdownMenuItem onClick={zip}>XMLs em .zip ({alvo.length})</DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigator.clipboard?.writeText(alvo.map((r) => r.chave).filter(Boolean).join("\n"))}><Copy className="w-3.5 h-3.5 mr-2" /> Copiar chaves de acesso</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {extras}
      {direita}
    </div>
  );
}

// ── Cache das listas (stale-while-revalidate, em memória) ────────────────────
// As listas do arquivo fiscal (875+ notas) passam de 1–2 MB em JSON — grandes
// para o sessionStorage. Ficam em memória no nível do módulo: sobrevivem à
// navegação entre telas (sem recarregar a página) e somem no reload/troca de
// empresa. Chave = empresa ativa + URL (filtros incluídos).
const cacheListas = new Map<string, unknown>();

/**
 * Ao entrar na tela mostra NA HORA a última resposta da mesma consulta e
 * revalida em segundo plano (`atualizando`); a resposta nova substitui. Uma
 * resposta atrasada de filtros antigos é descartada.
 */
export function useListaCache<T>() {
  const { user } = useSession();
  const empresa = user?.activeEmpresaId ?? "";
  const ultima = useRef("");
  const [atualizando, setAtualizando] = useState(false);
  const temCache = useCallback((url: string) => cacheListas.has(`${empresa}|${url}`), [empresa]);
  const buscar = useCallback(async (url: string, aplicar: (j: T) => void, onErro: (msg: string) => void) => {
    const chave = `${empresa}|${url}`;
    ultima.current = chave;
    const emCache = cacheListas.get(chave) as T | undefined;
    if (emCache !== undefined) aplicar(emCache);
    setAtualizando(true);
    try {
      const r = await fetch(url);
      const j = await r.json().catch(() => ({}));
      if (ultima.current !== chave) return;
      if (!r.ok) { onErro((j as { error?: string }).error ?? "Falha ao carregar."); return; }
      cacheListas.set(chave, j);
      aplicar(j as T);
    } catch {
      if (ultima.current === chave) onErro("Erro de conexão.");
    } finally {
      if (ultima.current === chave) setAtualizando(false);
    }
  }, [empresa]);
  return { buscar, atualizando, temCache };
}

/** "atualizando…" discreto enquanto a lista revalida em segundo plano. */
export function Atualizando({ ativo }: { ativo: boolean }) {
  if (!ativo) return null;
  return <span className="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap"><Loader2 className="w-3 h-3 animate-spin" /> atualizando…</span>;
}

/** Seleção por linha (checkbox) + persistência simples ao trocar filtros. */
export function useSelecao(chaveReset: unknown) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => { setSel(new Set()); }, [chaveReset]);
  const alternar = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return { sel, setSel, alternar };
}

/** Barra escura de ações que aparece ao passar o mouse na linha (estilo Qive). */
export function AcoesLinha({ children }: { children: React.ReactNode }) {
  return (
    // Dentro da própria linha (centralizada à direita), não abaixo dela: abaixo,
    // a barra era cortada pelo overflow da tabela (faixa preta) e criava rolagem
    // — principalmente com poucas linhas.
    <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 z-20 hidden group-hover:flex">
      <div className="pointer-events-auto flex items-center gap-1 rounded-lg bg-neutral-800 text-white px-1.5 py-0.5 text-xs shadow-lg dark:bg-neutral-700">{children}</div>
    </div>
  );
}
export function AcaoLinhaBtn({ onClick, children, title }: { onClick: () => void; children: React.ReactNode; title?: string }) {
  return <button type="button" title={title} onClick={(e) => { e.stopPropagation(); onClick(); }} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 whitespace-nowrap">{children}</button>;
}

// ── Versões compactas do topo (menos espaço de tela) ─────────────────────────

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function atalhosPeriodo(): { label: string; de: string; ate: string }[] {
  const h = new Date();
  const ini = (y: number, m: number) => new Date(y, m, 1), fim = (y: number, m: number) => new Date(y, m + 1, 0);
  const menos = (dias: number) => { const d = new Date(h); d.setDate(d.getDate() - dias); return d; };
  return [
    { label: "Este mês", de: iso(ini(h.getFullYear(), h.getMonth())), ate: iso(fim(h.getFullYear(), h.getMonth())) },
    { label: "Mês passado", de: iso(ini(h.getFullYear(), h.getMonth() - 1)), ate: iso(fim(h.getFullYear(), h.getMonth() - 1)) },
    { label: "Últimos 30 dias", de: iso(menos(30)), ate: iso(h) },
    { label: "Últimos 90 dias", de: iso(menos(90)), ate: iso(h) },
    { label: "Este ano", de: `${h.getFullYear()}-01-01`, ate: `${h.getFullYear()}-12-31` },
    { label: "Todo o período", de: "", ate: "" },
  ];
}

/** Período em uma linha só: [data] – [data] + atalhos (este mês, 90 dias…). */
export function PeriodoCompacto({ de, ate, onDe, onAte }: { de: string; ate: string; onDe: (v: string) => void; onAte: (v: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <DatePicker value={de} onChange={(v) => onDe(v ?? "")} placeholder="Emissão de" className="w-[8.5rem]" />
      <span className="text-muted-foreground text-xs">–</span>
      <DatePicker value={ate} onChange={(v) => onAte(v ?? "")} placeholder="até" className="w-[8.5rem]" />
      <DropdownMenu>
        <DropdownMenuTrigger render={<button className="h-9 px-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" title="Atalhos de período" />}>
          <CalendarDays className="w-4 h-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {atalhosPeriodo().map((a) => <DropdownMenuItem key={a.label} onClick={() => { onDe(a.de); onAte(a.ate); }}>{a.label}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** "N notas · R$ X" discreto, para ir à direita da barra de ações. */
export function TotalCompacto({ quantidade, valor, rotulo = "notas" }: { quantidade: number | null; valor: number | null; rotulo?: string }) {
  return (
    <span className="ml-auto text-sm text-muted-foreground whitespace-nowrap" title={`Total do filtro: ${quantidade ?? "…"} ${rotulo}`}>
      <b className="text-foreground tabular-nums">{quantidade ?? "…"}</b> {rotulo} · <b className="text-foreground tabular-nums">{valor == null ? "…" : fmtBRL(valor)}</b>
    </span>
  );
}

/** Botão "?" que abre o texto explicativo da tela (no lugar das faixas fixas). */
export function AjudaBotao({ titulo = "Como funciona", children, destaque }: { titulo?: string; children: React.ReactNode; destaque?: boolean }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setAberto((v) => !v)} title={titulo}
        className={cn("h-9 w-9 flex items-center justify-center rounded-lg border hover:bg-muted", destaque ? "border-warning/60 text-warning" : "border-border text-muted-foreground")}>
        <HelpCircle className="w-4 h-4" />
      </button>
      {aberto && <>
        <div className="fixed inset-0 z-40" onMouseDown={() => setAberto(false)} />
        <div className="absolute right-0 top-full mt-1 z-50 w-[26rem] max-w-[90vw] rounded-xl border border-border bg-popover p-4 text-sm text-muted-foreground shadow-xl space-y-2">
          <p className="font-semibold text-foreground">{titulo}</p>
          {children}
        </div>
      </>}
    </div>
  );
}
