"use client";

import { useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/shared/PageHeader";
import DataTable from "@/components/shared/DataTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  CheckCircle2, XCircle, Clock, RefreshCw, Loader2, ChevronRight,
  AlertTriangle, ClipboardList, CheckSquare, Square, MinusSquare,
  LayoutGrid, Table2,
} from "lucide-react";
import { useTabTitle } from "@/lib/tabs-context";
import SeletorVisao from "@/components/shared/SeletorVisao";
import { usePersistedState } from "@/lib/use-persisted-state";
import ExclusoesPendentes from "@/components/aprovacoes/ExclusoesPendentes";
import DesligamentosPendentes from "@/components/aprovacoes/DesligamentosPendentes";
import RequisicoesVagaPendentes from "@/components/aprovacoes/RequisicoesVagaPendentes";
import CompraPopup, { type CompraPopupAlvo } from "@/components/compras/CompraPopup";
import type { ColumnDef } from "@tanstack/react-table";

// ── Types ──────────────────────────────────────────────────────────────────────

type SCItem = {
  quantidade: unknown;
  unidade: string | null;
  item: { descricao: string; unidadeMedida: string; unidade: { sigla: string } | null };
};

type SC = {
  id: string; numero: string; numeroCompra: string | null; empresaId: string; status: string; prioridade: number;
  justificativa: string | null; motivo: string | null; solicitante: string | null; createdAt: string;
  filial: { id: string; nomeFantasia: string | null; razaoSocial: string } | null;
  itens: SCItem[];
};

type Cotacao = {
  id: string; numero: string; numeroCompra: string | null; empresaId: string; nome: string | null; createdAt: string;
  necessidade: { numero: string; numeroCompra: string | null } | null;
  fornecedores: { status: string; totalCalculado: string | number | null; fornecedor: { razaoSocial: string; nomeFantasia: string | null } }[];
};

type PedidoAprov = {
  id: string; numero: string; numeroCompra: string | null; empresaId: string; status: string; valorTotal: string | number | null; createdAt: string;
  fornecedor: { razaoSocial: string; nomeFantasia: string | null };
  _count: { itens: number };
};

type Aprovacao = {
  id: string; etapaOrdem: number; etapaNome: string | null;
  status: "PENDENTE" | "APROVADO" | "REPROVADO";
  observacao: string | null; respondidoEm: string | null;
  createdAt: string; waMsgId: string | null;
  solicitadoPorNome: string | null;
  necessidade: SC | null;
  cotacao: Cotacao | null;
  pedidoCompra: PedidoAprov | null;
};

const PRIORIDADE: Record<number, { label: string; cls: string }> = {
  1: { label: "Muito Baixa", cls: "text-muted-foreground" },
  2: { label: "Baixa",       cls: "text-blue-500" },
  3: { label: "Média",       cls: "text-amber-500" },
  4: { label: "Alta",        cls: "text-orange-500" },
  5: { label: "Crítica",     cls: "text-danger font-semibold" },
};

// ── Número da compra ─────────────────────────────────────────────────────────
// O processo (SC → CT → PC → DE) é identificado pelo número único da compra
// (PC-0430); os números internos de cada documento não aparecem na tela.

/** Número da compra de uma cotação (o da SC de origem prevalece), ou o próprio. */
function compraDaCotacao(c: Cotacao): string {
  return c.necessidade?.numeroCompra || c.numeroCompra || c.necessidade?.numero || c.numero;
}

/** O pedido já leva o número da compra (PC-0430/2 no 2º pedido do processo). */
function compraDoPedido(p: PedidoAprov): string {
  return p.numeroCompra && !p.numero.startsWith(p.numeroCompra) ? p.numeroCompra : p.numero;
}

function numeroDaAprovacao(r: Aprovacao): string {
  if (r.necessidade) return r.necessidade.numeroCompra || r.necessidade.numero;
  if (r.cotacao) return compraDaCotacao(r.cotacao);
  if (r.pedidoCompra) return compraDoPedido(r.pedidoCompra);
  return "";
}

/**
 * Alvo do popup da compra (em vez de navegar para outra aba): já na etapa e no
 * documento da aprovação, e na empresa dona — a aprovação pode ser de outra
 * empresa do grupo (ex.: PC-1306 da Atlas aprovado com a CT ativa).
 */
function alvoDaAprovacao(r: Aprovacao): CompraPopupAlvo | null {
  const numero = numeroDaAprovacao(r);
  if (!numero) return null;
  if (r.necessidade) return { numero, empresa: r.necessidade.empresaId, aba: "solicitacao", doc: r.necessidade.id };
  if (r.cotacao) return { numero, empresa: r.cotacao.empresaId, aba: "cotacao", doc: r.cotacao.id };
  if (r.pedidoCompra) return { numero, empresa: r.pedidoCompra.empresaId, aba: "pedido", doc: r.pedidoCompra.id };
  return null;
}

// ── Card ───────────────────────────────────────────────────────────────────────

function AprovacaoCard({
  item, selected, onToggle, onRefresh, bulkActive, onAbrir,
}: {
  item: Aprovacao;
  /** Abre a compra em popup (com "Abrir em aba"), sem sair da tela. */
  onAbrir: (alvo: CompraPopupAlvo | null) => void;
  selected: boolean;
  onToggle: () => void;
  onRefresh: () => void;
  bulkActive: boolean;     // true when at least 1 item is selected globally
}) {
  const [obs, setObs]         = useState("");
  const [showObs, setShowObs] = useState(false);
  const [loading, setLoading] = useState<"APROVAR" | "REPROVAR" | null>(null);
  const [error, setError]     = useState("");
  const [done, setDone]       = useState<"APROVADO" | "REPROVADO" | null>(null);

  const sc        = item.necessidade;
  const prio      = sc ? (PRIORIDADE[sc.prioridade] ?? { label: String(sc.prioridade), cls: "text-muted-foreground" }) : null;
  const filialNome = sc?.filial ? sc.filial.nomeFantasia ?? sc.filial.razaoSocial : "—";
  const isPendente = item.status === "PENDENTE" && !done;

  async function responder(acao: "APROVAR" | "REPROVAR") {
    if (acao === "REPROVAR" && !showObs) { setShowObs(true); return; }
    setLoading(acao); setError("");
    try {
      const res = await fetch(`/api/aprovacoes/${item.id}/responder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao, observacao: obs || undefined }),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Erro ao responder"); setLoading(null); return; }
      setDone(acao === "APROVAR" ? "APROVADO" : "REPROVADO");
      setTimeout(onRefresh, 600);
    } catch {
      setError("Erro de conexão");
    } finally {
      setLoading(null);
    }
  }

  const effectiveStatus = done ?? item.status;

  // ── Re-aprovação de PEDIDO DE COMPRAS editado ─────────────────────────────
  const ped = item.pedidoCompra;
  if (!sc && ped) {
    const forn = ped.fornecedor.nomeFantasia || ped.fornecedor.razaoSocial;
    const total = ped.valorTotal != null ? Number(ped.valorTotal) : null;
    return (
      <div
        className={cn(
          "bg-card rounded-xl border shadow-sm overflow-hidden transition-all p-4",
          effectiveStatus === "APROVADO" ? "border-success/30 bg-success/10" :
          effectiveStatus === "REPROVADO" ? "border-danger/30 bg-danger/10" :
          "border-border hover:border-border"
        )}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => onAbrir(alvoDaAprovacao(item))} className="font-semibold text-foreground hover:text-info transition-colors text-sm">
            Compra {compraDoPedido(ped)}
          </button>
          <span className="text-xs px-2 py-0.5 rounded-full bg-info/10 text-info font-medium border border-info/30">Pedido de Compras · alterado</span>
        </div>
        <div className="mt-2 text-sm text-muted-foreground">
          Fornecedor: <span className="font-medium text-foreground">{forn}</span>
          {total != null && <> · <span className="tabular-nums">{total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span></>}
          <> · {ped._count.itens} item{ped._count.itens !== 1 ? "ns" : ""}</>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {item.solicitadoPorNome ? <>Alterado por <span className="font-medium text-foreground">{item.solicitadoPorNome}</span> em </> : <>Alterado em </>}
          {new Date(item.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
          <> — o pedido já tinha sido aprovado; aprovar devolve para Emitido.</>
        </div>

        {showObs && isPendente && (
          <textarea
            value={obs} onChange={(e) => setObs(e.target.value)}
            placeholder="Motivo da reprovação (opcional)"
            className="mt-3 w-full h-16 rounded-lg border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        )}
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}

        {isPendente ? (
          <div className="mt-3 flex items-center gap-2">
            <button onClick={() => responder("APROVAR")} disabled={!!loading}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-60">
              {loading === "APROVAR" ? "Aprovando..." : "Aprovar pedido"}
            </button>
            <button onClick={() => responder("REPROVAR")} disabled={!!loading}
              className="px-3 py-1.5 rounded-lg border border-danger/30 text-danger text-sm font-medium hover:bg-danger/10 disabled:opacity-60">
              {loading === "REPROVAR" ? "Reprovando..." : showObs ? "Confirmar reprovação" : "Reprovar"}
            </button>
          </div>
        ) : (
          <div className="mt-3 text-xs font-medium text-muted-foreground">
            {effectiveStatus === "APROVADO" ? "✅ Aprovado — pedido emitido" : "❌ Reprovado — pedido voltou para rascunho"}
            {item.observacao && <> · {item.observacao}</>}
          </div>
        )}
      </div>
    );
  }

  // ── Aprovação de COTAÇÃO (gera o Pedido de Compras) ───────────────────────
  const cot = item.cotacao;
  if (!sc && cot) {
    const vencedor = cot.fornecedores[0];
    const venceNome = vencedor ? (vencedor.fornecedor.nomeFantasia || vencedor.fornecedor.razaoSocial) : null;
    const venceTotal = vencedor?.totalCalculado != null ? Number(vencedor.totalCalculado) : null;
    return (
      <div
        className={cn(
          "bg-card rounded-xl border shadow-sm overflow-hidden transition-all p-4",
          effectiveStatus === "APROVADO" ? "border-success/30 bg-success/10" :
          effectiveStatus === "REPROVADO" ? "border-danger/30 bg-danger/10" :
          "border-border hover:border-border"
        )}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => onAbrir(alvoDaAprovacao(item))} className="font-semibold text-foreground hover:text-info transition-colors text-sm">
            Compra {compraDaCotacao(cot)}
          </button>
          {cot.nome && <span className="text-sm text-foreground">— {cot.nome}</span>}
          <span className="text-xs px-2 py-0.5 rounded-full bg-warning/10 text-warning font-medium border border-amber-100">Cotação · Pedido de Compras</span>
        </div>
        <div className="mt-2 text-sm text-muted-foreground">
          {venceNome ? (
            <>Fornecedor proposto: <span className="font-medium text-foreground">{venceNome}</span>
              {venceTotal != null && <> · <span className="tabular-nums">{venceTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span></>}
            </>
          ) : "Aprovar gera o Pedido de Compras a partir do fornecedor vencedor."}
        </div>
        {(() => {
          const respondidas = cot.fornecedores.filter((f) => f.status === "RESPONDIDA");
          return (
            <div className="mt-1 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {respondidas.length === 1 ? "1 proposta recebida" : `${respondidas.length} propostas recebidas`}
              </span>
              {respondidas.length > 1 && respondidas.map((f, i) => (
                <span key={i}>
                  {" · "}{f.fornecedor.nomeFantasia || f.fornecedor.razaoSocial}{" "}
                  <span className="tabular-nums">{f.totalCalculado != null ? Number(f.totalCalculado).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "sem valor"}</span>
                </span>
              ))}
            </div>
          );
        })()}
        <div className="mt-1 text-xs text-muted-foreground">
          {item.solicitadoPorNome && <>Encaminhada por <span className="font-medium text-foreground">{item.solicitadoPorNome}</span> em </>}
          {!item.solicitadoPorNome && <>Encaminhada em </>}
          {new Date(item.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
        </div>

        {showObs && isPendente && (
          <textarea
            value={obs} onChange={(e) => setObs(e.target.value)}
            placeholder="Motivo da reprovação (opcional)"
            className="mt-3 w-full h-16 rounded-lg border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        )}
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}

        {isPendente ? (
          <div className="mt-3 flex items-center gap-2">
            <button onClick={() => responder("APROVAR")} disabled={!!loading}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-60">
              {loading === "APROVAR" ? "Aprovando..." : "Aprovar e gerar pedido"}
            </button>
            <button onClick={() => responder("REPROVAR")} disabled={!!loading}
              className="px-3 py-1.5 rounded-lg border border-danger/30 text-danger text-sm font-medium hover:bg-danger/10 disabled:opacity-60">
              {loading === "REPROVAR" ? "Reprovando..." : showObs ? "Confirmar reprovação" : "Reprovar"}
            </button>
          </div>
        ) : (
          <div className="mt-3 text-xs font-medium text-muted-foreground">
            {effectiveStatus === "APROVADO" ? "✅ Aprovada — pedido de compras gerado" : "❌ Reprovada"}
          </div>
        )}
      </div>
    );
  }

  if (!sc) return null;

  return (
    <div
      className={cn(
        "bg-card rounded-xl border shadow-sm overflow-hidden transition-all",
        selected          ? "border-blue-400 ring-2 ring-blue-100" :
        done === "APROVADO"  || item.status === "APROVADO"  ? "border-success/30 bg-success/10" :
        done === "REPROVADO" || item.status === "REPROVADO" ? "border-danger/30 bg-danger/10" :
        "border-border hover:border-border"
      )}
    >
      {/* Header */}
      <div className="flex items-start gap-3 px-4 pt-4 pb-3">
        {/* Checkbox — só na aba pendente */}
        {isPendente && (
          <button
            onClick={onToggle}
            className="mt-0.5 shrink-0 text-muted-foreground/60 hover:text-blue-500 transition-colors"
            title={selected ? "Desmarcar" : "Selecionar"}
          >
            {selected
              ? <CheckSquare className="w-4 h-4 text-blue-500" />
              : <Square className="w-4 h-4" />
            }
          </button>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => onAbrir(alvoDaAprovacao(item))}
              className="font-semibold text-foreground hover:text-info transition-colors text-sm"
            >
              Compra {sc.numeroCompra || sc.numero}
            </button>
            {item.etapaNome && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-info/10 text-info font-medium border border-info/20">
                {item.etapaNome}
              </span>
            )}
            {prio && <span className={cn("text-xs font-medium", prio.cls)}>{prio.label}</span>}
          </div>
          <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground flex-wrap">
            {filialNome !== "—" && <span>{filialNome}</span>}
            {sc.solicitante && <span>Por: {sc.solicitante}</span>}
            <span>{new Date(item.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
          </div>
        </div>

        {/* Status badge */}
        <div className="shrink-0">
          {effectiveStatus === "APROVADO"  && <span className="inline-flex items-center gap-1 text-xs font-medium text-success bg-success/15 px-2.5 py-1 rounded-full"><CheckCircle2 className="w-3 h-3" /> Aprovado</span>}
          {effectiveStatus === "REPROVADO" && <span className="inline-flex items-center gap-1 text-xs font-medium text-danger bg-danger/15 px-2.5 py-1 rounded-full"><XCircle className="w-3 h-3" /> Reprovado</span>}
          {isPendente                      && <span className="inline-flex items-center gap-1 text-xs font-medium text-warning bg-warning/15 px-2.5 py-1 rounded-full"><Clock className="w-3 h-3" /> Pendente</span>}
        </div>
      </div>

      {/* Motivo da solicitação */}
      {sc.motivo && (
        <div className="px-4 pb-2">
          <p className="text-sm text-foreground">
            <span className="font-medium text-muted-foreground">Motivo:</span> {sc.motivo}
          </p>
        </div>
      )}

      {/* Descrição / justificativa */}
      {sc.justificativa && (
        <div className="px-4 pb-2">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-muted-foreground">Descrição:</span> {sc.justificativa}
          </p>
        </div>
      )}

      {/* Itens */}
      {sc.itens.length > 0 && (
        <div className="px-4 pb-3 flex flex-wrap gap-1.5">
          {sc.itens.map((it, i) => {
            const qtd = parseFloat(String(it.quantidade ?? 0));
            const un  = it.unidade ?? it.item.unidade?.sigla ?? it.item.unidadeMedida ?? "un";
            return (
              <span key={i} className="text-xs bg-muted border border-border rounded-lg px-2.5 py-1 text-foreground">
                {it.item.descricao}
                <span className="text-muted-foreground ml-1">{qtd.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 3 })} {un}</span>
              </span>
            );
          })}
        </div>
      )}

      {/* Motivo reprovação (histórico) */}
      {item.status === "REPROVADO" && item.observacao && (
        <div className="mx-4 mb-3 p-3 bg-danger/10 border border-danger/20 rounded-lg text-xs text-danger">
          <span className="font-medium">Motivo:</span> {item.observacao}
        </div>
      )}

      {/* Ações individuais — ocultas quando há seleção em lote ativa */}
      {isPendente && !bulkActive && (
        <div className="border-t border-border px-4 py-3 bg-muted/60">
          {error && (
            <div className="flex items-center gap-2 text-xs text-danger mb-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}
            </div>
          )}
          {showObs && (
            <div className="mb-3">
              <Textarea
                placeholder="Motivo da reprovação (opcional)..."
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                rows={2}
                className="text-sm resize-none border-danger/30 focus:border-red-400"
              />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => responder("APROVAR")} disabled={!!loading}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5">
              {loading === "APROVAR" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Aprovar
            </Button>
            <Button size="sm" variant="outline" disabled={!!loading}
              onClick={() => showObs ? responder("REPROVAR") : setShowObs(true)}
              className="border-danger/30 text-danger hover:bg-danger/10 hover:border-red-300 gap-1.5">
              {loading === "REPROVAR" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
              {showObs ? "Confirmar Reprovação" : "Reprovar"}
            </Button>
            {showObs && (
              <Button size="sm" variant="ghost" onClick={() => { setShowObs(false); setObs(""); }} className="text-muted-foreground">
                Cancelar
              </Button>
            )}
            <button type="button" onClick={() => onAbrir(alvoDaAprovacao(item))}
              className="ml-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-info transition-colors">
              Ver SC <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Clique na área quando em modo seleção + footer p/ não-pendentes */}
      {isPendente && bulkActive && (
        <div
          className="border-t border-border px-4 py-2.5 bg-muted/40 flex items-center justify-between cursor-pointer"
          onClick={onToggle}
        >
          <span className="text-xs text-muted-foreground">
            {selected ? "Clique para desmarcar" : "Clique para selecionar"}
          </span>
          <button type="button"
            onClick={(e) => { e.stopPropagation(); onAbrir(alvoDaAprovacao(item)); }}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-info transition-colors">
            Ver SC <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!isPendente && (
        <div className="border-t border-border px-4 py-2 flex justify-end">
          <button type="button" onClick={() => onAbrir(alvoDaAprovacao(item))}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-info transition-colors">
            Ver SC <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

// ── Barra de ação em lote ──────────────────────────────────────────────────────

function BulkBar({
  count, onAprovar, onReprovar, onClear, loading,
}: {
  count: number;
  onAprovar: () => void;
  onReprovar: () => void;
  onClear: () => void;
  loading: boolean;
}) {
  const [showObs, setShowObs]   = useState(false);
  const [obs, setObs]           = useState("");

  // Expose obs to parent through a ref-like pattern: we store it in the component
  // and call onReprovar which reads it — so pass obs up via a wrapper
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-full max-w-xl px-4">
      <div className="bg-gray-900 text-white rounded-2xl shadow-2xl border border-gray-700 overflow-hidden">
        {/* Observação para reprovação */}
        {showObs && (
          <div className="px-4 pt-3 pb-2 border-b border-gray-700">
            <p className="text-xs text-gray-400 mb-1.5">Motivo da reprovação (aplicado a todas):</p>
            <Textarea
              placeholder="Opcional — deixe em branco para reprovar sem motivo"
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              rows={2}
              className="text-sm resize-none bg-gray-800 border-gray-600 text-white placeholder:text-gray-400 focus:border-red-400"
            />
          </div>
        )}

        {/* Barra principal */}
        <div className="flex items-center gap-3 px-4 py-3">
          {/* Contagem + limpar */}
          <div className="flex items-center gap-2 flex-1">
            <button onClick={onClear} className="text-gray-400 hover:text-white transition-colors">
              <MinusSquare className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium">
              {count} {count === 1 ? "selecionada" : "selecionadas"}
            </span>
          </div>

          {showObs && (
            <Button size="sm" variant="ghost"
              onClick={() => { setShowObs(false); setObs(""); }}
              className="text-gray-400 hover:text-white hover:bg-gray-700 text-xs">
              Cancelar
            </Button>
          )}

          <Button
            size="sm"
            disabled={loading}
            onClick={() => {
              if (showObs) {
                // pass obs externally — see wrapper below
                (window as unknown as Record<string, string>)["__bulkObs"] = obs;
                onReprovar();
                setShowObs(false);
                setObs("");
              } else {
                setShowObs(true);
              }
            }}
            className="bg-red-600 hover:bg-red-700 text-white gap-1.5 text-xs"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
            {showObs ? "Confirmar Reprovação" : "Reprovar"}
          </Button>

          <Button
            size="sm"
            disabled={loading}
            onClick={() => { setShowObs(false); setObs(""); onAprovar(); }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            Aprovar tudo
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────────

type Tab = "PENDENTE" | "APROVADO" | "REPROVADO";

export default function AprovacoesPage() {
  useTabTitle("Aprovações");

  const [tab, setTab]               = useState<Tab>("PENDENTE");
  const [items, setItems]           = useState<Aprovacao[]>([]);
  const [total, setTotal]           = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState("");

  // Visão Cards ⇄ Tabela (padrão do sistema), persistida por usuário.
  const [view, setView] = usePersistedState<"cards" | "tabela">("aprovacoes-view", "cards");

  // Ação por linha na tabela (Reprovar abre campo de motivo inline).
  const [rowLoading, setRowLoading]     = useState<string | null>(null);
  const [reprovandoId, setReprovandoId] = useState<string | null>(null);
  const [obsReprova, setObsReprova]     = useState("");

  // Seleção
  const [selected, setSelected]     = useState<Set<string>>(new Set());
  // Clique no número abre a compra em popup; "Abrir em aba" fica dentro dele.
  const [compraAberta, setCompraAberta] = useState<CompraPopupAlvo | null>(null);
  const abrirCompra = useCallback((alvo: CompraPopupAlvo | null) => { if (alvo) setCompraAberta(alvo); }, []);
  const onAbrir = abrirCompra;
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkError, setBulkError]   = useState("");

  const pendentIds = items.filter((i) => i.status === "PENDENTE").map((i) => i.id);
  const allSelected = pendentIds.length > 0 && pendentIds.every((id) => selected.has(id));
  const someSelected = pendentIds.some((id) => selected.has(id));

  const load = useCallback(async (t: Tab) => {
    setLoading(true); setError(""); setSelected(new Set());
    try {
      const res = await fetch(`/api/aprovacoes?status=${t}&limit=50`);
      if (!res.ok) { setError("Erro ao carregar aprovações"); return; }
      const json = await res.json();
      setItems(json.data ?? []);
      setTotal(json.total ?? 0);
      setPendingCount(json.pendingCount ?? 0);
    } catch {
      setError("Erro de conexão");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(tab); }, [tab, load]);

  function handleTabChange(t: Tab) { setTab(t); setItems([]); setSelected(new Set()); }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(pendentIds));
  }

  async function bulkResponder(acao: "APROVAR" | "REPROVAR") {
    if (!selected.size) return;
    const ids = Array.from(selected);
    const observacao = acao === "REPROVAR"
      ? ((window as unknown as Record<string, string>)["__bulkObs"] ?? "") || undefined
      : undefined;

    setBulkLoading(true); setBulkError("");
    try {
      const res = await fetch("/api/aprovacoes/bulk-responder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, acao, observacao }),
      });
      const json = await res.json();
      if (!res.ok) { setBulkError(json.error || "Erro na operação em lote"); return; }
      if (json.erros > 0) setBulkError(`${json.ok} processadas, ${json.erros} com erro.`);
      setSelected(new Set());
      await load(tab);
    } catch {
      setBulkError("Erro de conexão");
    } finally {
      setBulkLoading(false);
      (window as unknown as Record<string, string>)["__bulkObs"] = "";
    }
  }

  // Responde uma aprovação a partir da linha da tabela.
  async function responderUm(id: string, acao: "APROVAR" | "REPROVAR", observacao?: string) {
    setRowLoading(id); setError("");
    try {
      const res = await fetch(`/api/aprovacoes/${id}/responder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao, observacao: observacao || undefined }),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Erro ao responder"); return; }
      setReprovandoId(null); setObsReprova("");
      await load(tab);
    } catch {
      setError("Erro de conexão");
    } finally {
      setRowLoading(null);
    }
  }

  // ── Colunas da visão em tabela ──────────────────────────────────────────────
  const fmtData = (iso: string) =>
    new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

  const colunas: ColumnDef<Aprovacao>[] = [
    ...(tab === "PENDENTE" ? [{
      id: "sel",
      header: () => (
        <button type="button" onClick={toggleAll} className="flex items-center text-muted-foreground/60 hover:text-blue-500 transition-colors" title={allSelected ? "Desmarcar todos" : "Selecionar todos"}>
          {allSelected ? <CheckSquare className="w-4 h-4 text-blue-500" /> : someSelected ? <MinusSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
        </button>
      ),
      cell: ({ row }) => row.original.status === "PENDENTE" ? (
        <button type="button" onClick={() => toggleOne(row.original.id)} className="flex items-center text-muted-foreground/60 hover:text-blue-500 transition-colors">
          {selected.has(row.original.id) ? <CheckSquare className="w-4 h-4 text-blue-500" /> : <Square className="w-4 h-4" />}
        </button>
      ) : null,
      meta: { thClass: "w-8", tdClass: "w-8" },
    } satisfies ColumnDef<Aprovacao>] : []),
    {
      id: "numero",
      header: "Compra",
      // Ordena pelo número da compra; a busca também acha pelo código antigo
      // dos documentos (SC-/CT-), que fica só no tooltip.
      accessorFn: (r) => [
        numeroDaAprovacao(r),
        r.necessidade?.numero, r.cotacao?.numero, r.cotacao?.necessidade?.numero, r.pedidoCompra?.numero,
      ].filter(Boolean).join(" "),
      cell: ({ row }) => {
        const r = row.original;
        if (r.necessidade) {
          return (
            <button type="button" onClick={() => onAbrir(alvoDaAprovacao(r))} className="font-medium text-foreground hover:text-info transition-colors whitespace-nowrap">
              {numeroDaAprovacao(r)}
            </button>
          );
        }
        if (r.cotacao) {
          return (
            <button type="button" onClick={() => onAbrir(alvoDaAprovacao(r))} className="font-medium text-foreground hover:text-info transition-colors whitespace-nowrap">
              {numeroDaAprovacao(r)}
            </button>
          );
        }
        if (r.pedidoCompra) {
          return (
            <button type="button" onClick={() => onAbrir(alvoDaAprovacao(r))} className="font-medium text-foreground hover:text-info transition-colors whitespace-nowrap">
              {numeroDaAprovacao(r)}
            </button>
          );
        }
        return <span>—</span>;
      },
    },
    {
      id: "tipo",
      header: "Tipo",
      accessorFn: (r) => r.necessidade ? "SC" : r.pedidoCompra ? "Pedido · alterado" : "Cotação · PC",
      cell: ({ getValue }) => (
        <span className={cn(
          "text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap border",
          getValue() === "SC" ? "bg-info/10 text-info border-info/20" : "bg-warning/10 text-warning border-amber-100",
        )}>
          {String(getValue())}
        </span>
      ),
    },
    {
      id: "descricao",
      header: "Descrição",
      accessorFn: (r) => {
        if (r.necessidade) return r.necessidade.motivo || r.necessidade.justificativa || "";
        const venc = r.cotacao?.fornecedores[0];
        const forn = venc ? (venc.fornecedor.nomeFantasia || venc.fornecedor.razaoSocial) : "";
        return [r.cotacao?.nome, forn].filter(Boolean).join(" · ");
      },
      cell: ({ row }) => {
        const r = row.original;
        if (r.necessidade) {
          const txt = r.necessidade.motivo || r.necessidade.justificativa || "";
          return <span className="block max-w-[320px] truncate" title={txt}>{txt || "—"}</span>;
        }
        const venc = r.cotacao?.fornecedores[0];
        const forn = venc ? (venc.fornecedor.nomeFantasia || venc.fornecedor.razaoSocial) : "";
        const completo = [r.cotacao?.nome, forn ? `Fornecedor: ${forn}` : ""].filter(Boolean).join(" · ");
        if (!completo) return <span>—</span>;
        return (
          <span className="block max-w-[320px] truncate" title={completo}>
            {r.cotacao?.nome && <span className="font-medium text-foreground">{r.cotacao.nome}</span>}
            {r.cotacao?.nome && forn && <span className="text-muted-foreground"> · </span>}
            {forn && <><span className="text-muted-foreground">Fornecedor: </span>{forn}</>}
          </span>
        );
      },
    },
    {
      id: "itens",
      header: "Itens",
      accessorFn: (r) => r.necessidade?.itens.length ?? "",
      cell: ({ row }) => {
        const sc = row.original.necessidade;
        if (!sc) return <span className="text-muted-foreground">—</span>;
        const lista = sc.itens.map((it) => {
          const qtd = parseFloat(String(it.quantidade ?? 0));
          const un  = it.unidade ?? it.item.unidade?.sigla ?? it.item.unidadeMedida ?? "un";
          return `${it.item.descricao} — ${qtd.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${un}`;
        }).join("\n");
        return <span className="tabular-nums cursor-help" title={lista}>{sc.itens.length}</span>;
      },
      meta: { sortTipo: "numero", className: "text-center" },
    },
    {
      id: "filial",
      header: "Filial",
      accessorFn: (r) => r.necessidade?.filial ? (r.necessidade.filial.nomeFantasia ?? r.necessidade.filial.razaoSocial) : "",
      cell: ({ getValue }) => <span className="whitespace-nowrap">{String(getValue()) || "—"}</span>,
    },
    {
      id: "prioridade",
      header: "Prioridade",
      accessorFn: (r) => r.necessidade?.prioridade ?? "",
      cell: ({ row }) => {
        const sc = row.original.necessidade;
        if (!sc) return <span className="text-muted-foreground">—</span>;
        const prio = PRIORIDADE[sc.prioridade] ?? { label: String(sc.prioridade), cls: "text-muted-foreground" };
        return <span className={cn("text-xs font-medium whitespace-nowrap", prio.cls)}>{prio.label}</span>;
      },
      meta: { sortTipo: "numero" },
    },
    {
      id: "valor",
      header: "Valor",
      accessorFn: (r) => r.cotacao?.fornecedores[0]?.totalCalculado ?? "",
      cell: ({ getValue }) => {
        const v = getValue();
        return v === "" || v == null
          ? <span className="text-muted-foreground">—</span>
          : <span className="tabular-nums whitespace-nowrap">{Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>;
      },
      meta: { sortTipo: "numero", className: "text-right" },
    },
    {
      id: "por",
      header: "Encaminhada por",
      accessorFn: (r) => r.solicitadoPorNome ?? r.necessidade?.solicitante ?? "",
      cell: ({ getValue }) => <span className="whitespace-nowrap">{String(getValue()) || "—"}</span>,
    },
    {
      id: "data",
      header: "Data",
      accessorFn: (r) => r.createdAt,
      cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{fmtData(row.original.createdAt)}</span>,
      meta: { sortTipo: "data" },
    },
    ...(tab === "REPROVADO" ? [{
      id: "motivoReprovacao",
      header: "Motivo",
      accessorFn: (r: Aprovacao) => r.observacao ?? "",
      cell: ({ getValue }: { getValue: () => unknown }) => (
        <span className="block max-w-[220px] truncate text-danger" title={String(getValue())}>{String(getValue()) || "—"}</span>
      ),
    } satisfies ColumnDef<Aprovacao>] : []),
    ...(tab !== "PENDENTE" ? [{
      id: "respondidoEm",
      header: "Respondida em",
      accessorFn: (r: Aprovacao) => r.respondidoEm ?? "",
      cell: ({ getValue }: { getValue: () => unknown }) => {
        const v = String(getValue());
        return <span className="whitespace-nowrap text-muted-foreground">{v ? fmtData(v) : "—"}</span>;
      },
      meta: { sortTipo: "data" },
    } satisfies ColumnDef<Aprovacao>] : []),
    {
      id: "acoes",
      header: "",
      cell: ({ row }) => {
        const r = row.original;
        // Todos os estados da célula têm a MESMA altura (h-7) para a linha não
        // mudar de tamanho ao selecionar/abrir o motivo da reprovação.
        if (r.status !== "PENDENTE") return <div className="h-7" />;
        if (someSelected) {
          return (
            <div className="flex h-7 items-center justify-end">
              <span className="text-xs text-muted-foreground whitespace-nowrap">via seleção</span>
            </div>
          );
        }
        const busy = rowLoading === r.id;
        if (reprovandoId === r.id) {
          return (
            <div className="flex h-7 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <Input
                autoFocus
                value={obsReprova}
                onChange={(e) => setObsReprova(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") responderUm(r.id, "REPROVAR", obsReprova); if (e.key === "Escape") { setReprovandoId(null); setObsReprova(""); } }}
                placeholder="Motivo (opcional)"
                className="h-7 w-44 text-xs"
              />
              <Button size="sm" disabled={busy} onClick={() => responderUm(r.id, "REPROVAR", obsReprova)}
                className="h-7 px-2 bg-red-600 hover:bg-red-700 text-white text-xs">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Confirmar"}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setReprovandoId(null); setObsReprova(""); }}
                className="h-7 px-2 text-xs text-muted-foreground">
                Cancelar
              </Button>
            </div>
          );
        }
        return (
          <div className="flex h-7 items-center gap-1.5 justify-end" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" disabled={busy} onClick={() => responderUm(r.id, "APROVAR")}
              className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Aprovar
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { setReprovandoId(r.id); setObsReprova(""); }}
              className="h-7 px-2.5 border-danger/30 text-danger hover:bg-danger/10 text-xs gap-1">
              <XCircle className="w-3.5 h-3.5" />
              Reprovar
            </Button>
          </div>
        );
      },
      meta: { tdClass: "text-right" },
    },
  ];

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "PENDENTE",  label: "Pendentes",  icon: <Clock className="w-3.5 h-3.5" /> },
    { id: "APROVADO",  label: "Aprovadas",  icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    { id: "REPROVADO", label: "Reprovadas", icon: <XCircle className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className={cn("px-8 py-8 pb-32", view === "tabela" ? "max-w-none" : "max-w-3xl")}>
      <PageHeader
        title="Aprovações"
        subtitle="Solicitações de compra e exclusões de colaborador aguardando sua decisão"
        actions={
          <Button variant="outline" size="sm" onClick={() => load(tab)} disabled={loading} className="gap-1.5">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Atualizar
          </Button>
        }
      />

      <ExclusoesPendentes />
      <DesligamentosPendentes />
      <RequisicoesVagaPendentes />
      {compraAberta && <CompraPopup alvo={compraAberta} onClose={() => { setCompraAberta(null); load(tab); }} />}

      {/* Tabs + toggle Cards ⇄ Tabela */}
      <div className="flex items-center gap-3 mb-5">
        <div className="flex gap-1 p-1 bg-muted rounded-xl w-fit">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => handleTabChange(t.id)}
              className={cn(
                "flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium transition-all",
                tab === t.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}>
              {t.icon}
              {t.label}
              {t.id === "PENDENTE" && pendingCount > 0 && (
                <span className="ml-0.5 bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                  {pendingCount}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="ml-auto">
          <SeletorVisao
            align="end"
            opcoes={[
              { key: "cards", label: "Cards", icon: LayoutGrid },
              { key: "tabela", label: "Tabela", icon: Table2 },
            ]}
            valor={view}
            onChange={setView}
          />
        </div>
      </div>

      {/* Selecionar todos — aba pendente com itens (só nos cards; a tabela tem o checkbox no cabeçalho) */}
      {view === "cards" && tab === "PENDENTE" && pendentIds.length > 1 && (
        <div className="flex items-center gap-2 mb-3">
          <button onClick={toggleAll}
            className={cn("flex items-center gap-2 text-sm transition-colors",
              allSelected ? "text-info" : someSelected ? "text-blue-500" : "text-muted-foreground hover:text-muted-foreground")}>
            {allSelected
              ? <CheckSquare className="w-4 h-4" />
              : someSelected
              ? <MinusSquare className="w-4 h-4 text-blue-400" />
              : <Square className="w-4 h-4" />}
            {allSelected ? "Desmarcar todos" : `Selecionar todos (${pendentIds.length})`}
          </button>
          {someSelected && !allSelected && (
            <span className="text-xs text-muted-foreground">{selected.size} selecionadas</span>
          )}
        </div>
      )}

      {/* Erros */}
      {(error || bulkError) && (
        <div className="flex items-center gap-2 text-danger text-sm mb-4">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error || bulkError}
        </div>
      )}

      {view === "cards" && loading && items.length === 0 && (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      )}

      {!loading && items.length === 0 && !error && (
        <div className="flex flex-col items-center justify-center py-20 text-center text-muted-foreground">
          <ClipboardList className="w-10 h-10 mb-3 opacity-30" />
          <p className="text-sm font-medium">
            {tab === "PENDENTE" ? "Nenhuma aprovação pendente" :
             tab === "APROVADO" ? "Nenhuma aprovação registrada" :
             "Nenhuma reprovação registrada"}
          </p>
          {tab === "PENDENTE" && (
            <p className="text-xs mt-1 text-muted-foreground/60">Quando uma SC for encaminhada para você, ela aparecerá aqui.</p>
          )}
        </div>
      )}

      {view === "tabela" && (loading || items.length > 0) && (
        <DataTable
          data={items}
          columns={colunas}
          isLoading={loading && items.length === 0}
          getRowId={(r) => r.id}
          searchPlaceholder="Buscar por número, descrição, solicitante..."
        />
      )}

      {view === "cards" && (
        <div className="space-y-3">
          {items.map((item) => (
            <AprovacaoCard
              key={item.id}
              item={item}
              selected={selected.has(item.id)}
              onToggle={() => toggleOne(item.id)}
              onRefresh={() => load(tab)}
              bulkActive={someSelected}
              onAbrir={abrirCompra}
            />
          ))}
        </div>
      )}

      {!loading && total > items.length && (
        <p className="text-center text-xs text-muted-foreground mt-6">
          Mostrando {items.length} de {total}
        </p>
      )}

      {/* Barra de ação em lote */}
      {selected.size > 0 && (
        <BulkBar
          count={selected.size}
          loading={bulkLoading}
          onAprovar={() => bulkResponder("APROVAR")}
          onReprovar={() => bulkResponder("REPROVAR")}
          onClear={() => setSelected(new Set())}
        />
      )}
    </div>
  );
}
