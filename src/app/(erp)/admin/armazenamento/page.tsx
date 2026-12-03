"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  FileText, Wallet, BookOpen, Boxes, ShoppingCart, Receipt, FileCode, HardHat, Wrench, Factory,
  Users, Megaphone, Scale, FileSignature, SquareKanban, Settings, Database, Ellipsis, Archive,
  Trash2, TrendingUp, Info, Loader2, RefreshCw, ShieldAlert, AlertTriangle, ChevronUp,
} from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { cn, formatDateTime } from "@/lib/utils";

// ── Tipos (espelham GET /api/admin/armazenamento) ─────────────────────────────

type Tabela = { nome: string; bytes: number; dados: number; indices: number; linhas: number };
type GrupoBanco = { grupo: string; bytes: number; dados: number; indices: number; linhas: number; tabelas: Tabela[] };
type GrupoArquivo = {
  grupo: string; bytes: number; quantidade: number;
  tipos: Array<{ tipo: string; bytes: number; quantidade: number }>;
  maiores: Array<{ pathname: string; size: number }>;
};
type Categoria = { grupo: string; bytes: number; banco: number; arquivos: number; drive: number };
type Dados = {
  geradoEm: string;
  total: number;
  categorias: Categoria[];
  banco: { total: number; grupos: GrupoBanco[]; backups: GrupoBanco };
  arquivos: { total: number; quantidade: number; parcial: boolean; erro: string | null; grupos: GrupoArquivo[] };
  drive: { bytes: number; quantidade: number };
};

// ── Visual por tipo (cor + ícone), como em Ajustes → Armazenamento do macOS ───

const CINZA = "#9ca3af";
const VISUAL: Record<string, { cor: string; icone: LucideIcon }> = {
  "Documentos (GED)":      { cor: "#3b82f6", icone: FileText },
  "Financeiro":            { cor: "#10b981", icone: Wallet },
  "Contabilidade":         { cor: "#8b5cf6", icone: BookOpen },
  "Estoque":               { cor: "#f59e0b", icone: Boxes },
  "Compras / Suprimentos": { cor: "#06b6d4", icone: ShoppingCart },
  "Vendas":                { cor: "#ec4899", icone: Receipt },
  "Fiscal":                { cor: "#6366f1", icone: FileCode },
  "SST":                   { cor: "#eab308", icone: HardHat },
  "Manutenção":            { cor: "#f97316", icone: Wrench },
  "Produção (PCP)":        { cor: "#ef4444", icone: Factory },
  "RH":                    { cor: "#14b8a6", icone: Users },
  "Marketing / IC":        { cor: "#d946ef", icone: Megaphone },
  "Processos Externos":    { cor: "#a16207", icone: Scale },
  "Contratos":             { cor: "#0ea5e9", icone: FileSignature },
  "Projetos":              { cor: "#84cc16", icone: SquareKanban },
  "Investimentos":         { cor: "#22c55e", icone: TrendingUp },
  "Integração Dexion":     { cor: "#64748b", icone: Database },
  "Sistema":               { cor: "#78716c", icone: Settings },
  "Backups de correções":  { cor: "#cbd5e1", icone: Archive },
  "Lixeira":               { cor: "#94a3b8", icone: Trash2 },
  "Outros":                { cor: CINZA, icone: Ellipsis },
};
const visual = (g: string) => VISUAL[g] ?? VISUAL.Outros;

// Ficam no 2º cartão (como "Dados do Sistema" do Mac), fora da lista principal.
const SECUNDARIOS = new Set(["Backups de correções", "Lixeira"]);

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtBytes(b: number): string {
  if (!b) return "0 KB";
  const u = ["bytes", "KB", "MB", "GB", "TB"];
  let i = 0, v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  const casas = i <= 1 ? 0 : v < 10 ? 2 : 1;
  return `${v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })} ${u[i]}`;
}
const fmtNum = (n: number) => n.toLocaleString("pt-BR");
const fmtPct = (p: number) => `${p.toLocaleString("pt-BR", { maximumFractionDigits: p < 10 ? 1 : 0 })}%`;

type Segmento = { grupo: string; bytes: number; cor: string; alvo: string | null };

// ── Página ────────────────────────────────────────────────────────────────────

export default function ArmazenamentoPage() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const carregar = useCallback(async (forcar: boolean) => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch(`/api/admin/armazenamento${forcar ? "?atualizar=1" : ""}`);
      if (res.status === 403) { setForbidden(true); return; }
      const j = await res.json().catch(() => null);
      if (!res.ok) { setErro(j?.error ?? "Não foi possível medir o armazenamento."); return; }
      setDados(j.data as Dados);
    } catch {
      setErro("Erro de conexão.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(false); }, [carregar]);

  const total = dados?.total ?? 0;

  // Barra: grupos < 1% juntam em "Outros" (cinza) para não sumirem.
  const segmentos = useMemo<Segmento[]>(() => {
    if (!dados || !total) return [];
    const out: Segmento[] = [];
    let outros = 0;
    for (const c of dados.categorias) {
      if (c.grupo === "Outros" || c.bytes / total < 0.01) { outros += c.bytes; continue; }
      out.push({ grupo: c.grupo, bytes: c.bytes, cor: visual(c.grupo).cor, alvo: c.grupo });
    }
    if (outros > 0) {
      const temOutros = dados.categorias.some((c) => c.grupo === "Outros");
      out.push({ grupo: "Outros", bytes: outros, cor: CINZA, alvo: temOutros ? "Outros" : null });
    }
    return out;
  }, [dados, total]);

  const legenda = useMemo(() => {
    const sem = segmentos.filter((s) => s.grupo !== "Outros");
    const top = sem.slice(0, 5);
    const resto = segmentos.filter((s) => !top.includes(s)).reduce((s, x) => s + x.bytes, 0);
    return resto > 0 ? [...top, { grupo: "Outros", bytes: resto, cor: CINZA, alvo: null } as Segmento] : top;
  }, [segmentos]);

  const principais = (dados?.categorias ?? []).filter((c) => !SECUNDARIOS.has(c.grupo));
  const secundarios = (dados?.categorias ?? []).filter((c) => SECUNDARIOS.has(c.grupo));

  function irPara(grupo: string | null) {
    if (!grupo) return;
    setAberto(grupo);
    requestAnimationFrame(() => {
      document.getElementById(`arm-${grupo}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  const hoverSeg = segmentos.find((s) => s.grupo === hover) ?? null;
  const hoverIdx = hoverSeg ? segmentos.indexOf(hoverSeg) : -1;
  const hoverCentro = hoverSeg
    ? (segmentos.slice(0, hoverIdx).reduce((s, x) => s + x.bytes, 0) + hoverSeg.bytes / 2) / total * 100
    : 0;

  if (forbidden) {
    return (
      <div>
        <PageHeader title="Armazenamento" breadcrumbs={[{ label: "Sistema" }, { label: "Armazenamento" }]} />
        <div className="px-4 sm:px-8 pb-8">
          <div className="flex items-center gap-3 bg-danger/10 text-danger rounded-xl px-4 py-3 text-sm">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            Apenas administradores podem ver o armazenamento.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Armazenamento"
        subtitle="Quanto o ERP ocupa, por tipo de dado: banco de dados, arquivos (Blob) e Google Drive."
        breadcrumbs={[{ label: "Sistema" }, { label: "Armazenamento" }]}
        action={
          <Button variant="outline" size="sm" onClick={() => carregar(true)} disabled={carregando}>
            <RefreshCw className={cn("w-4 h-4 mr-1.5", carregando && "animate-spin")} />
            Atualizar
          </Button>
        }
      />

      <div className="px-4 sm:px-8 pb-8 space-y-5 max-w-4xl">
        {erro && (
          <div className="flex items-center gap-2 bg-danger/10 text-danger rounded-xl px-4 py-3 text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
          </div>
        )}

        {/* ── Cartão do topo: barra empilhada ─────────────────────────────── */}
        <div className="rounded-xl bg-muted/60 border border-border/60 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <span className="text-sm font-semibold text-foreground">Armazenamento do ERP</span>
            {carregando && !dados ? (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Calculando…
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">
                {carregando && <Loader2 className="inline w-3.5 h-3.5 animate-spin mr-1.5 -mt-0.5" />}
                <span className="font-semibold text-foreground">{fmtBytes(total)}</span> usados
              </span>
            )}
          </div>

          <div className="relative">
            <div className="flex h-8 sm:h-9 w-full rounded-lg overflow-hidden gap-[2px] bg-background/40">
              {!dados && <div className="flex-1 bg-border/60 animate-pulse" />}
              {segmentos.map((s) => (
                <button
                  key={s.grupo}
                  type="button"
                  onMouseEnter={() => setHover(s.grupo)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(s.grupo)}
                  onBlur={() => setHover(null)}
                  onClick={() => irPara(s.alvo)}
                  aria-label={`${s.grupo}: ${fmtBytes(s.bytes)}`}
                  className={cn("h-full transition-opacity", hover && hover !== s.grupo && "opacity-50")}
                  style={{ width: `${(s.bytes / total) * 100}%`, minWidth: 2, backgroundColor: s.cor }}
                />
              ))}
            </div>
            {hoverSeg && (
              <div
                className="pointer-events-none absolute bottom-full mb-2 -translate-x-1/2 z-10 whitespace-nowrap rounded-md bg-popover text-popover-foreground border border-border shadow-md px-2.5 py-1.5 text-xs"
                style={{ left: `${Math.min(90, Math.max(10, hoverCentro))}%` }}
              >
                <span className="font-semibold">{hoverSeg.grupo}</span>
                <span className="text-muted-foreground"> · {fmtBytes(hoverSeg.bytes)} · {fmtPct((hoverSeg.bytes / total) * 100)}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
            {legenda.map((s) => (
              <button
                key={s.grupo}
                type="button"
                onClick={() => irPara(s.alvo ?? (s.grupo === "Outros" ? null : s.grupo))}
                onMouseEnter={() => setHover(s.grupo)}
                onMouseLeave={() => setHover(null)}
                className={cn(
                  "flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground",
                  hover === s.grupo && "text-foreground",
                )}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.cor }} />
                {s.grupo}
              </button>
            ))}
          </div>

          {dados && (
            <div className="mt-3 pt-3 border-t border-border/60 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>Banco de dados <b className="text-foreground font-medium">{fmtBytes(dados.banco.total)}</b></span>
              <span>Arquivos (Blob) <b className="text-foreground font-medium">{fmtBytes(dados.arquivos.total)}</b> · {fmtNum(dados.arquivos.quantidade)} arq.</span>
              <span>Google Drive <b className="text-foreground font-medium">{fmtBytes(dados.drive.bytes)}</b> · {fmtNum(dados.drive.quantidade)} arq.</span>
              <span>Backups de correções <b className="text-foreground font-medium">{fmtBytes(dados.banco.backups.bytes)}</b></span>
              <span className="sm:ml-auto">Atualizado em {formatDateTime(dados.geradoEm)}</span>
            </div>
          )}
          {dados?.arquivos.erro && (
            <p className="mt-2 text-xs text-warning">{dados.arquivos.erro}</p>
          )}
          {dados?.arquivos.parcial && !dados.arquivos.erro && (
            <p className="mt-2 text-xs text-warning">Contagem de arquivos parcial (limite de 20 mil arquivos por medição).</p>
          )}
        </div>

        {/* ── Lista por tipo ──────────────────────────────────────────────── */}
        {dados && (
          <ListaCartao
            itens={principais}
            dados={dados}
            total={total}
            aberto={aberto}
            setAberto={setAberto}
            hover={hover}
          />
        )}

        {dados && secundarios.length > 0 && (
          <ListaCartao
            itens={secundarios}
            dados={dados}
            total={total}
            aberto={aberto}
            setAberto={setAberto}
            hover={hover}
          />
        )}
      </div>
    </div>
  );
}

// ── Lista (cartão com linhas, como no Mac) ────────────────────────────────────

function ListaCartao({ itens, dados, total, aberto, setAberto, hover }: {
  itens: Categoria[]; dados: Dados; total: number;
  aberto: string | null; setAberto: (g: string | null) => void; hover: string | null;
}) {
  return (
    <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
      {itens.map((c) => {
        const v = visual(c.grupo);
        const Icone = v.icone;
        const isAberto = aberto === c.grupo;
        const partes = [
          c.banco ? `Banco ${fmtBytes(c.banco)}` : null,
          c.arquivos ? `Arquivos ${fmtBytes(c.arquivos)}` : null,
          c.drive ? `Drive ${fmtBytes(c.drive)}` : null,
        ].filter(Boolean).join(" · ");
        return (
          <div key={c.grupo} id={`arm-${c.grupo}`} className={cn(hover === c.grupo && "bg-muted/40")}>
            <div className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: v.cor }}>
                <Icone className="w-4 h-4 text-white" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm text-foreground truncate">{c.grupo}</div>
                <div className="text-[11px] text-muted-foreground truncate">{partes}</div>
              </div>
              <span className="text-sm text-muted-foreground tabular-nums whitespace-nowrap">
                {fmtBytes(c.bytes)}
                <span className="hidden sm:inline text-xs"> · {fmtPct(total ? (c.bytes / total) * 100 : 0)}</span>
              </span>
              <button
                type="button"
                onClick={() => setAberto(isAberto ? null : c.grupo)}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
                aria-label={isAberto ? "Fechar detalhes" : "Ver detalhes"}
                aria-expanded={isAberto}
              >
                {isAberto ? <ChevronUp className="w-4 h-4" /> : <Info className="w-4 h-4" />}
              </button>
            </div>
            {isAberto && <Detalhe grupo={c.grupo} dados={dados} />}
          </div>
        );
      })}
    </div>
  );
}

function Detalhe({ grupo, dados }: { grupo: string; dados: Dados }) {
  const banco = grupo === "Backups de correções"
    ? dados.banco.backups
    : dados.banco.grupos.find((g) => g.grupo === grupo);
  const arq = dados.arquivos.grupos.find((g) => g.grupo === grupo);
  const drive = grupo === "Documentos (GED)" && dados.drive.quantidade > 0 ? dados.drive : null;
  const somaTabelas = banco?.bytes ?? 0;
  const cat = dados.categorias.find((c) => c.grupo === grupo);
  const extraSistema = grupo === "Sistema" && cat ? Math.max(0, cat.banco - somaTabelas) : 0;

  return (
    <div className="px-4 pb-4 pt-1 sm:pl-[60px] space-y-4 bg-muted/20">
      {banco && banco.tabelas.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
            Banco de dados · {banco.tabelas.length} tabela(s)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground border-b border-border">
                  <th className="text-left font-medium py-1 pr-2">Tabela</th>
                  <th className="text-right font-medium py-1 px-2">Linhas</th>
                  <th className="text-right font-medium py-1 px-2">Dados</th>
                  <th className="text-right font-medium py-1 px-2">Índices</th>
                  <th className="text-right font-medium py-1 pl-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {banco.tabelas.map((t) => (
                  <tr key={t.nome} className="border-b border-border/50 last:border-0">
                    <td className="py-1 pr-2 font-mono text-foreground">{t.nome}</td>
                    <td className="py-1 px-2 text-right tabular-nums text-muted-foreground">~{fmtNum(t.linhas)}</td>
                    <td className="py-1 px-2 text-right tabular-nums text-muted-foreground">{fmtBytes(t.dados)}</td>
                    <td className="py-1 px-2 text-right tabular-nums text-muted-foreground">{fmtBytes(t.indices)}</td>
                    <td className="py-1 pl-2 text-right tabular-nums text-foreground">{fmtBytes(t.bytes)}</td>
                  </tr>
                ))}
                {extraSistema > 0 && (
                  <tr>
                    <td className="py-1 pr-2 italic text-muted-foreground" colSpan={4}>Catálogo do Postgres e demais objetos internos</td>
                    <td className="py-1 pl-2 text-right tabular-nums text-foreground">{fmtBytes(extraSistema)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {arq && (
        <div>
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
            Arquivos (Blob) · {fmtNum(arq.quantidade)} arquivo(s)
          </div>
          <div className="space-y-0.5 text-xs">
            {arq.tipos.map((t) => (
              <div key={t.tipo} className="flex justify-between gap-3">
                <span className="text-foreground">{t.tipo} <span className="text-muted-foreground">· {fmtNum(t.quantidade)}</span></span>
                <span className="tabular-nums text-muted-foreground">{fmtBytes(t.bytes)}</span>
              </div>
            ))}
          </div>
          {arq.maiores.length > 0 && (
            <>
              <div className="text-[11px] text-muted-foreground mt-2 mb-0.5">Maiores arquivos</div>
              <div className="space-y-0.5 text-xs">
                {arq.maiores.map((m) => (
                  <div key={m.pathname} className="flex justify-between gap-3">
                    <span className="font-mono text-muted-foreground truncate min-w-0" title={m.pathname}>{m.pathname}</span>
                    <span className="tabular-nums text-foreground shrink-0">{fmtBytes(m.size)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {drive && (
        <div className="flex justify-between text-xs">
          <span className="text-foreground">Google Drive (versões do GED) <span className="text-muted-foreground">· {fmtNum(drive.quantidade)}</span></span>
          <span className="tabular-nums text-muted-foreground">{fmtBytes(drive.bytes)}</span>
        </div>
      )}

      {!banco && !arq && !drive && <p className="text-xs text-muted-foreground">Sem detalhes.</p>}
    </div>
  );
}
