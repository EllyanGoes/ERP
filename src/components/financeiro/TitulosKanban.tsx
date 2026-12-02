"use client";

// Visão em quadro (kanban) dos títulos a pagar / a receber (prop `tipo`), no
// padrão do Fluxo de Compras: uma coluna por situação (Sem vencimento · A vencer
// · Vencido · Parcial · Pago/Recebido), nome em pílula colorida, contagem e
// total; cartões enxutos. Recebe os títulos já filtrados pela tela (mês, busca,
// chips). A altura acompanha o espaço real até o fim da janela.
import { useEffect, useRef, useState } from "react";
import { Clock, ShoppingCart, FileText } from "lucide-react";
import { cn, formatBRL, formatDate } from "@/lib/utils";

export type TituloKanban = {
  id: string;
  numero: string;
  /** Parceiro do título: fornecedor (pagar) ou cliente (receber). */
  fornecedor: string | null;
  descricao: string | null;
  valor: number;
  saldo: number;
  vencimento: string | Date | null;
  status: string;
  /** Nº do documento de origem: compra PC-xxxx (pagar) ou pedido PV-xxxx (receber). */
  compra: string | null;
  antecipado: boolean;
  /** Pode ser marcado para pagamento em lote (em aberto, com saldo). */
  selecionavel?: boolean;
};

type Coluna = "sem_vencimento" | "a_vencer" | "vencido" | "aberta" | "parcial" | "pago";

const COLUNAS: { id: Coluna; label: string; cor: string }[] = [
  { id: "sem_vencimento", label: "Sem vencimento", cor: "#8b5cf6" },
  { id: "a_vencer",       label: "A vencer",       cor: "#3b82f6" },
  { id: "vencido",        label: "Vencido",        cor: "#ef4444" },
  { id: "parcial",        label: "Parcial",        cor: "#f59e0b" },
  { id: "pago",           label: "Pago",           cor: "#22c55e" },
];
// Agrupado pelos STATUS do título (os mesmos da tabela): Aberta / Parcial / Paga.
const COLUNAS_STATUS: { id: Coluna; label: string; cor: string }[] = [
  { id: "aberta",  label: "Aberta",  cor: "#3b82f6" },
  { id: "parcial", label: "Parcial", cor: "#f59e0b" },
  { id: "pago",    label: "Paga",    cor: "#22c55e" },
];

// Vencimento é data pura gravada em UTC 00:00 — compara pelo "AAAA-MM-DD"
// (new Date() < hoje local jogaria o título que vence HOJE em "Vencido").
function diaISO(d: string | Date): string {
  return (typeof d === "string" ? d : d.toISOString()).slice(0, 10);
}

function colunaDo(t: TituloKanban, hoje: string, porStatus: boolean): Coluna | null {
  if (t.status === "CANCELADA") return null;
  if (t.status === "PAGA") return "pago";
  if (t.status === "PARCIAL") return "parcial";
  if (porStatus) return "aberta";
  if (!t.vencimento) return "sem_vencimento";
  return diaISO(t.vencimento) < hoje ? "vencido" : "a_vencer";
}

export default function TitulosKanban({ tipo = "pagar", itens, onAbrir, selecionados, onToggleSelecao, onSoltarBaixa, agrupar = "vencimento", mostrarParceiro = true }: {
  /** Colunas: "vencimento" (sem venc./a vencer/vencido/parcial/pago) ou
   *  "status" (Aberta/Parcial/Paga — os status da tabela). */
  agrupar?: "vencimento" | "status";
  /** false = tela já é de um parceiro (ex.: ficha do fornecedor): o cartão
   *  abre pela descrição em vez de repetir o nome. */
  mostrarParceiro?: boolean;
  /** Lado: pagar (default) ou receber — muda rótulos e o ícone da origem. */
  tipo?: "pagar" | "receber";
  itens: TituloKanban[];
  onAbrir: (id: string) => void;
  /** Seleção para pagamento em lote (opcional — sem ela o quadro não mostra checkbox). */
  selecionados?: string[];
  onToggleSelecao?: (id: string) => void;
  /** Arrastar um cartão baixável (`selecionavel`) para Pago/Recebido ou Parcial
   *  chama isto — a tela abre o formulário de baixa (saldo integral × parcial).
   *  O cartão NÃO muda de coluna sozinho: só a lista atualizada o move. */
  onSoltarBaixa?: (id: string, modo: "integral" | "parcial") => void;
}) {
  const receber = tipo === "receber";
  // Drag-and-drop nativo (HTML5): cartão arrastado + coluna de destino realçada.
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<Coluna | null>(null);
  const colunaAceita = (c: Coluna) => !!onSoltarBaixa && !!arrastando && (c === "pago" || c === "parcial");
  const algumSelecionado = (selecionados?.length ?? 0) > 0;
  // Altura até o fim da janela: mede o topo real do quadro (a toolbar acima
  // varia — chips de filtro, avisos) e recalcula no resize e quando o layout
  // acima muda (ResizeObserver no body).
  const boxRef = useRef<HTMLDivElement>(null);
  const [altura, setAltura] = useState<number | null>(null);
  useEffect(() => {
    const medir = () => {
      const el = boxRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setAltura(Math.max(420, Math.round(window.innerHeight - top - 16)));
    };
    medir();
    window.addEventListener("resize", medir);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    ro?.observe(document.body);
    return () => { window.removeEventListener("resize", medir); ro?.disconnect(); };
  }, []);
  const agora = new Date();
  const hoje = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
  const porStatus = agrupar === "status";
  const colunas = porStatus ? COLUNAS_STATUS : COLUNAS;
  const porColuna: Record<Coluna, TituloKanban[]> = { sem_vencimento: [], a_vencer: [], vencido: [], aberta: [], parcial: [], pago: [] };
  for (const t of itens) {
    const c = colunaDo(t, hoje, porStatus);
    if (c) porColuna[c].push(t);
  }
  // Vencimento mais próximo primeiro (vencidos: o mais antigo no topo).
  for (const c of Object.keys(porColuna) as Coluna[]) {
    porColuna[c].sort((a, b) => (a.vencimento ? diaISO(a.vencimento) : "9999").localeCompare(b.vencimento ? diaISO(b.vencimento) : "9999"));
  }

  return (
    <div
      ref={boxRef}
      className={cn("flex items-start gap-3 overflow-x-auto pb-1 min-h-[420px]", altura == null && "h-[calc(100vh-200px)]")}
      style={altura != null ? { height: altura } : undefined}
    >
      {colunas.map((col) => {
        const lista = porColuna[col.id];
        const total = lista.reduce((s, t) => s + (col.id === "pago" ? t.valor : t.saldo), 0);
        return (
          <div
            key={col.id}
            className={cn(
              "flex-1 min-w-[260px] max-w-[380px] bg-muted/60 rounded-xl border flex flex-col max-h-full transition-colors",
              alvo === col.id && colunaAceita(col.id) ? "border-blue-500 ring-2 ring-blue-500/40 bg-blue-500/5" : "border-border",
            )}
            onDragOver={(e) => {
              if (!colunaAceita(col.id)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (alvo !== col.id) setAlvo(col.id);
            }}
            onDragLeave={(e) => {
              if (alvo === col.id && !e.currentTarget.contains(e.relatedTarget as Node | null)) setAlvo(null);
            }}
            onDrop={(e) => {
              if (!colunaAceita(col.id)) return;
              e.preventDefault();
              const id = arrastando;
              setArrastando(null); setAlvo(null);
              if (id) onSoltarBaixa!(id, col.id === "pago" ? "integral" : "parcial");
            }}
          >
            <div className="flex items-center gap-2 px-3 py-2.5 shrink-0">
              <span
                className="font-semibold text-sm truncate rounded-md px-1.5 py-0.5 -my-0.5"
                style={{ backgroundColor: `${col.cor}1f`, color: col.cor }}
              >
                {col.id === "pago" && receber ? "Recebido" : col.label}
              </span>
              <span className="text-xs text-muted-foreground">{lista.length}</span>
              <span className="ml-auto text-xs font-semibold text-foreground tabular-nums" title={col.id === "pago" ? (receber ? "Total recebido" : "Total pago") : "Total em aberto"}>
                {formatBRL(total)}
              </span>
            </div>
            <div className="px-2 pb-2 space-y-2 overflow-y-auto flex-1 min-h-[6px]">
              {lista.length === 0 && <p className="text-xs text-muted-foreground/70 text-center py-4">Nenhum título</p>}
              {lista.map((t) => {
                const vencido = col.id === "vencido" || ((col.id === "aberta" || col.id === "parcial") && !!t.vencimento && diaISO(t.vencimento) < hoje);
                const marcado = !!selecionados?.includes(t.id);
                const comCheck = !!onToggleSelecao && !!t.selecionavel;
                return (
                  <div
                    key={t.id}
                    className={cn("relative group", arrastando === t.id && "opacity-50")}
                    draggable={!!onSoltarBaixa && !!t.selecionavel}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", t.id);
                      setArrastando(t.id);
                    }}
                    onDragEnd={() => { setArrastando(null); setAlvo(null); }}
                  >
                  {/* Checkbox discreto: aparece no hover ou quando já há seleção.
                      Fica FORA do botão do cartão (clique no cartão abre o detalhe). */}
                  {comCheck && (
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={() => onToggleSelecao!(t.id)}
                      title={receber ? "Selecionar para recebimento em lote" : "Selecionar para pagamento em lote"}
                      className={cn(
                        "absolute right-2 top-2.5 z-10 h-3.5 w-3.5 cursor-pointer accent-blue-600 transition-opacity",
                        marcado || algumSelecionado ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100",
                      )}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onAbrir(t.id)}
                    className={cn(
                      "w-full text-left bg-card rounded-lg border px-3 py-2.5 shadow-sm hover:border-blue-400 transition-colors",
                      marcado ? "border-blue-500 ring-1 ring-blue-500" : "border-border",
                    )}
                  >
                    {mostrarParceiro ? <>
                      <p className={cn("text-sm text-foreground truncate", comCheck && "pr-5")} title={t.fornecedor ?? undefined}>{t.fornecedor ?? (receber ? "Sem cliente" : "Sem fornecedor")}</p>
                      {t.descricao && <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2" title={t.descricao}>{t.descricao}</p>}
                    </> : (
                      <p className={cn("text-xs text-foreground line-clamp-2", comCheck && "pr-5")} title={t.descricao ?? undefined}>{t.descricao ?? "—"}</p>
                    )}
                    {/* Rodapé: números nunca quebram por dentro (nowrap); se não
                        couber, quebra em 2 linhas organizadas — número + origem
                        em cima, vencimento + valor embaixo. */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span className="font-mono whitespace-nowrap">{t.numero}</span>
                        {t.compra && (
                          <span
                            className="inline-flex items-center gap-0.5 whitespace-nowrap"
                            title={receber ? "Pedido de venda" : t.antecipado ? "Compra · pagamento antecipado" : "Compra"}
                          >
                            {receber ? <FileText className="w-3 h-3 shrink-0" /> : <ShoppingCart className="w-3 h-3 shrink-0" />}{t.compra}
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-2 ml-auto">
                        {t.vencimento ? (
                          <span className={cn("inline-flex items-center gap-0.5 whitespace-nowrap", vencido && "font-semibold text-danger")}>
                            <Clock className="w-3 h-3 shrink-0" />{formatDate(t.vencimento)}
                          </span>
                        ) : <span className="italic whitespace-nowrap">a combinar</span>}
                        <span className="font-semibold text-foreground tabular-nums whitespace-nowrap">
                          {formatBRL(col.id === "pago" ? t.valor : t.saldo)}
                        </span>
                      </span>
                    </div>
                  </button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
