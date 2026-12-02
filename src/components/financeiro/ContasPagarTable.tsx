"use client";
import { useEffect, useMemo, useState } from "react";
import { ColumnDef } from "@tanstack/react-table";
import DataTable, { type GroupInfo } from "@/components/shared/DataTable";
import { usePersistedState, useSessionState } from "@/lib/use-persisted-state";
import StatusBadge from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "@/lib/session-context";
import { formatBRL, formatDate, decimalToNumber, isVencida } from "@/lib/utils";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import type { FormaOpt, ContaOpt } from "@/components/pedidos-venda/PagamentosInput";
import type { NaturezaOpt } from "@/components/financeiro/NaturezaCombobox";
import PagamentoTituloForm, { type TaxaNaturezaOpt, type CentroOpt, filtrarTaxaNaturezas, rotuloNatureza } from "@/components/financeiro/PagamentoTituloForm";
import PagamentoLoteDialog, { type TituloLote } from "@/components/financeiro/PagamentoLoteDialog";
import EditarTituloDialog from "@/components/financeiro/EditarTituloDialog";
import TituloDetalhesDialog, { type TituloCampo, type TituloAcao } from "@/components/financeiro/TituloDetalhesDialog";
import { Wallet, CalendarClock, Pencil, Building2, RotateCcw, ExternalLink, MoreVertical, Search, X, Layers, Link2, Loader2, BookOpen, ChevronLeft, ChevronRight, Table2, ChartNoAxesCombined, CircleDot, Kanban } from "lucide-react";
import { useFilterBar, FilterBarToggle, FilterBarChips, CHIP_TRIGGER, type FiltroChip } from "@/components/shared/FilterBar";
import TitulosGrafico from "@/components/financeiro/TitulosGrafico";
import TitulosKanban, { type TituloKanban } from "@/components/financeiro/TitulosKanban";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import NovaContaButton from "@/components/financeiro/NovaContaButton";
import EmpresaTag from "@/components/shared/EmpresaTag";
import FilterSelect from "@/components/shared/FilterSelect";
import CheckboxFilter from "@/components/shared/CheckboxFilter";
import FiltroPeriodo, { type DateRange } from "@/components/shared/FiltroPeriodo";
import { cn } from "@/lib/utils";

// Item de origem (DE/pedido) com TES — a naturezaSugerida do TES alimenta o
// alerta "Sem centro de custo" (sugestão em grupo 2 = material, potencial CIF).
type ItemOrigem = {
  tes?: { codigo: string; nome: string; naturezaSugerida?: { id: string; codigo: string | null } | null } | null;
  centroCusto?: { codigo: string; nome: string } | null;
};

type ContaRow = {
  id: string; numero: string; descricao: string; categoria: string | null; status: string; antecipado?: boolean;
  // Empresa dona do título (modo grupo lista todas — a tag identifica cada uma).
  empresaId?: string | null;
  // Linhas do pagamento (como foi pago: conta/valor/data por lançamento).
  lancamentos?: { id: string; valor: unknown; dataLancamento?: Date | string | null; descricao?: string | null; contaBancaria: { id: string; nome: string } | null }[];
  parcelaNumero?: number | null; parcelaTotal?: number | null;
  // Forma PREVISTA de quitação (herdada do DE; ex.: permuta) — distinta do
  // formaPagamento (resumo do que foi efetivamente baixado).
  formaPagamentoPrevista?: { id: string; nome: string; tipo?: string } | null;
  dataVencimento: Date | string; dataPagamento: Date | string | null;
  // Emissão do título (NF/lançamento manual). Fallback na tela: emissão do DE.
  dataEmissao?: Date | string | null;
  // Competência (regime de competência) e criação — exibidas no detalhe.
  dataCompetencia?: Date | string | null;
  createdAt?: Date | string | null;
  valorOriginal: unknown; valorPago: unknown;
  // Encargos ACUMULADOS nas baixas (juros/multa por fora, taxa retida).
  valorJuros?: unknown; valorMulta?: unknown; valorTaxa?: unknown;
  // Nota fiscal do documento (quando informada no título).
  notaFiscal?: string | null;
  fornecedor: { id: string; razaoSocial: string } | null;
  contasContrapartida?: { id: string; nome: string }[];
  naturezas?: { naturezaFinanceiraId: string; detalhamento: string | null; valor: unknown; naturezaFinanceira?: { codigo: string | null; nome: string } | null }[];
  // Natureza única do título (legado sem split) — com código/nome p/ coluna/filtro.
  naturezaFinanceira?: { id: string; codigo: string | null; nome: string } | null;
  pedidoCompra?: {
    id: string; numero: string; numeroCompra?: string | null; empresaId?: string | null;
    conferencia?: { id: string; numero: string; dtEmissao?: Date | string | null; numeroCompra?: string | null; numeroNF?: string | null; empresaId?: string | null } | null;
    itens?: ItemOrigem[];
  } | null;
  // Documento de Entrada de origem (pedido OU avulsa) — link clicável e fonte
  // preferida do TES/centro (normalizado no server: direto ?? DE do pedido).
  conferencia?: {
    id: string; numero: string; dtEmissao?: Date | string | null;
    numeroCompra?: string | null; numeroNF?: string | null; empresaId?: string | null;
    itens?: ItemOrigem[];
  } | null;
  // Conta analítica de passivo do fornecedor (2.1.1.x) — link p/ o razão dele.
  fornecedorContaId?: string | null;
  centroCusto?: { codigo: string; nome: string } | null; centroCustoId?: string | null;
  folhaId?: string | null; recorrenciaId?: string | null; compensacaoOrigemId?: string | null; intragrupo?: boolean;
  naturezaFinanceiraId?: string | null; observacoes?: string | null; beneficiarioTipo?: string | null; beneficiarioId?: string | null;
  criadoPor?: string | null; atualizadoPor?: string | null;
  // Processo externo ligado (custas/honorários/multas) — vira a origem quando não há compra.
  processoId?: string | null; processo?: { id: string; codigo: string; titulo?: string } | null;
  // Título único de RH (folha/diárias): pago pelo módulo de RH, nunca aqui.
  contabilizacaoExterna?: boolean;
  // Natureza da taxa retida acumulada (desconto = "descontos-recebidos").
  taxaNaturezaId?: string | null;
};

// TES e Centro de custo do documento de material que originou o título — SOMENTE
// LEITURA para o financeiro (a fonte é a linha do material; aqui só exibe). Junta
// os valores distintos dos itens; "Vários" quando a compra mistura.
function rotulosDistintos(vals: (string | null | undefined)[]): string {
  const set = Array.from(new Set(vals.filter((v): v is string => !!v)));
  if (set.length === 0) return "—";
  if (set.length === 1) return set[0];
  return `Vários (${set.length})`;
}
function tesEcentroDoTitulo(c: ContaRow): { tes: string; centro: string } {
  // Fonte preferida: itens do DOCUMENTO DE ENTRADA — é lá que TES/centro são
  // conferidos de fato (o pedido raramente os tem). Fallback: itens do pedido;
  // por último, o centro do próprio título (avulso/despesa, sem TES).
  const itensDe = c.conferencia?.itens ?? [];
  const itensPc = c.pedidoCompra?.itens ?? [];
  const tes = [itensDe, itensPc]
    .map((itens) => rotulosDistintos(itens.map((i) => i.tes ? `${i.tes.codigo} ${i.tes.nome}` : null)))
    .find((v) => v !== "—") ?? "—";
  const centro = [
    ...[itensDe, itensPc].map((itens) => rotulosDistintos(itens.map((i) => i.centroCusto ? `${i.centroCusto.codigo} - ${i.centroCusto.nome}` : null))),
    c.centroCusto ? `${c.centroCusto.codigo} - ${c.centroCusto.nome}` : "—",
  ].find((v) => v !== "—") ?? "—";
  return { tes, centro };
}

// Documento de ORIGEM do título a pagar: de onde ele veio (compra — pedido,
// antecipado ou entrada avulsa —, folha, encontro de contas, recorrência,
// intragrupo) ou avulso. Título de compra aparece como "Compra PC-0430" (número
// único da compra) e abre a aba Pagamentos da compra; os números internos
// antigos (DE-/SC-/CT-) não aparecem mais. Sem numeroCompra (raro), cai no link
// antigo do DE/pedido, que redireciona.
type OrigemPagar = {
  label: string; ref: string | null;
  href?: string | null; nf?: string | null; antecipado?: boolean;
};
function origemPagar(c: ContaRow): OrigemPagar {
  if (c.pedidoCompra || c.conferencia) {
    const conf = c.conferencia ?? c.pedidoCompra?.conferencia ?? null;
    const numeroCompra = conf?.numeroCompra ?? c.pedidoCompra?.numeroCompra ?? null;
    const ref = numeroCompra ?? c.pedidoCompra?.numero ?? conf?.numero ?? null;
    const empresaId = c.empresaId ?? conf?.empresaId ?? c.pedidoCompra?.empresaId ?? null;
    const href = numeroCompra
      ? `/compras/compra/${encodeURIComponent(numeroCompra)}?${empresaId ? `empresa=${encodeURIComponent(empresaId)}&` : ""}aba=pagamentos`
      : conf ? `/suprimentos/conferencias/${conf.id}`
      : c.pedidoCompra ? `/suprimentos/pedidos-compra/${c.pedidoCompra.id}`
      : null;
    return { label: "Compra", ref, href, nf: conf?.numeroNF ?? null, antecipado: !!c.antecipado };
  }
  if (c.processo) return { label: "Processo", ref: c.processo.codigo, href: `/processos/${c.processo.id}` };
  if (c.folhaId) return { label: "Folha de Pagamento", ref: null };
  if (c.compensacaoOrigemId) return { label: "Encontro de Contas", ref: null };
  if (c.recorrenciaId) return { label: "Recorrência", ref: null };
  if (c.intragrupo) return { label: "Intragrupo", ref: null };
  return { label: "Manual", ref: null };
}

// Naturezas do título (coluna e filtro): as linhas do split; sem split, a
// natureza única do título (legado). Rótulo com o código do plano como prefixo.
function naturezasDoTitulo(c: ContaRow): { id: string; label: string }[] {
  const rotulo = (n: { codigo?: string | null; nome: string }) => `${n.codigo ? `${n.codigo} ` : ""}${n.nome}`;
  const doSplit = (c.naturezas ?? [])
    .filter((l) => l.naturezaFinanceira)
    .map((l) => ({ id: l.naturezaFinanceiraId, label: rotulo(l.naturezaFinanceira!) }));
  if (doSplit.length > 0) return Array.from(new Map(doSplit.map((n) => [n.id, n])).values());
  return c.naturezaFinanceira ? [{ id: c.naturezaFinanceira.id, label: rotulo(c.naturezaFinanceira) }] : [];
}

// Data (Date|string) → "YYYY-MM-DD" para comparar com o range do filtro.
function isoDia(d: Date | string | null | undefined): string {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}
// Casa a data de vencimento do título com o período (limites inclusivos, cada
// ponta opcional). Sem período → passa tudo.
function dentroDoPeriodo(c: { dataVencimento: Date | string }, p: DateRange): boolean {
  if (!p.from && !p.to) return true;
  const iso = isoDia(c.dataVencimento);
  if (!iso) return false;
  if (p.from && iso < p.from) return false;
  if (p.to && iso > p.to) return false;
  return true;
}

// Contagem por categoria (cores dos blocos de totais) usada nas bolinhas ao lado
// do nome do fornecedor no filtro.
type ContagemForn = { vencido: number; aVencer: number; semVenc: number; paga: number };
// Badge redondo com o número DENTRO, colorido por categoria (fundo tingido +
// número na cor). Sem bolinha separada.
function BadgeContagem({ bg, text, n, titulo }: { bg: string; text: string; n: number; titulo: string }) {
  return (
    <span className={cn("inline-flex items-center justify-center rounded-full min-w-[1.4rem] h-5 px-1.5 text-[11px] font-semibold tabular-nums", bg, text)} title={`${n} ${titulo}`}>
      {n}
    </span>
  );
}
function bolinhasForn(st?: ContagemForn) {
  if (!st) return null;
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {st.vencido > 0 && <BadgeContagem bg="bg-danger/15" text="text-danger" n={st.vencido} titulo="vencidos" />}
      {st.aVencer > 0 && <BadgeContagem bg="bg-sky-500/15" text="text-sky-700 dark:text-sky-300" n={st.aVencer} titulo="a vencer" />}
      {st.semVenc > 0 && <BadgeContagem bg="bg-violet-500/15" text="text-violet-700 dark:text-violet-300" n={st.semVenc} titulo="sem vencimento" />}
      {st.paga > 0 && <BadgeContagem bg="bg-muted" text="text-muted-foreground" n={st.paga} titulo="pagas" />}
    </span>
  );
}

type StatusFiltro = "TODOS" | "ABERTA" | "PARCIAL" | "VENCIDA" | "A_VENCER" | "SEM_VENCIMENTO" | "PAGA";

// Casa a conta com o filtro de status. "VENCIDA", "A_VENCER" e "SEM_VENCIMENTO"
// são derivados (não são status do banco): vencida = em aberto/parcial com
// vencimento passado; a vencer = em aberto/parcial com vencimento FUTURO; sem
// vencimento = em aberto/parcial sem data (permuta/faturado).
function casaStatus(c: ContaRow, f: StatusFiltro): boolean {
  const emAberto = c.status === "ABERTA" || c.status === "PARCIAL";
  switch (f) {
    case "ABERTA":  return c.status === "ABERTA";
    case "PARCIAL": return c.status === "PARCIAL";
    case "VENCIDA": return emAberto && isVencida(c.dataVencimento, c.dataPagamento);
    case "A_VENCER": return emAberto && !!c.dataVencimento && !isVencida(c.dataVencimento, c.dataPagamento);
    case "SEM_VENCIMENTO": return emAberto && !c.dataVencimento;
    case "PAGA":    return c.status === "PAGA";
    default:        return true;
  }
}

// Status reais selecionáveis no filtro de múltipla escolha (sem "TODOS": todos
// marcados = todas). "VENCIDA", "A_VENCER" e "SEM_VENCIMENTO" são derivados e
// SOBREPÕEM ABERTA/PARCIAL — são lentes extras (marcar só uma mostra o subconjunto).
const STATUS_PAGAR: { key: Exclude<StatusFiltro, "TODOS">; label: string }[] = [
  { key: "ABERTA", label: "Em aberto" },
  { key: "PARCIAL", label: "Parciais" },
  { key: "VENCIDA", label: "Vencidas" },
  { key: "A_VENCER", label: "A vencer" },
  { key: "SEM_VENCIMENTO", label: "Sem vencimento" },
  { key: "PAGA", label: "Pagas" },
];
const STATUS_PAGAR_KEYS = STATUS_PAGAR.map((s) => s.key) as string[];

// Conjuntos de status por bloco de total (clique nos totais aplica um preset).
const SET_ABERTO = ["ABERTA", "PARCIAL"];
// "A Pagar" = com vencimento (vencidas + a vencer); sem vencimento fica no Total.
const SET_A_PAGAR = ["VENCIDA", "A_VENCER"];
const SET_VENCIDO = ["VENCIDA"];
const SET_A_VENCER = ["A_VENCER"];
const SET_SEM_VENC = ["SEM_VENCIMENTO"];
const SET_PAGO = ["PAGA"];
function mesmoSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

type Resumo = { emAberto: number; vencido: number; pagoMes: number };

export type { ContaRow as ContaPagarRow };

export default function ContasPagarTable({ contas, resumo, soDetalhe }: {
  contas: ContaRow[]; resumo?: Resumo;
  /** Só o detalhe do título contas[0] (sem tabela/filtros) — popup fora da tela de
      CP (ficha do fornecedor). Mesmas ações (pagar, reabrir, editar, anexos…);
      fecha quando nenhum modal estiver aberto. */
  soDetalhe?: { onFechar: () => void; onAlterado: () => void; onAbrirEmAba?: () => void };
}) {
  const router = useRouter();
  // Recarrega a lista depois de uma ação (no popup, avisa também quem abriu).
  const atualizar = () => { router.refresh(); soDetalhe?.onAlterado(); };
  const { user } = useSession();
  const isAdmin = user?.perfil === "ADMIN";
  // Filtros persistidos por usuário (padrão do sistema — sobrevivem a trocar de aba).
  // Status é múltipla escolha (chave nova para não colidir com o valor antigo
  // de seleção única). Padrão: em aberto (ABERTA + PARCIAL).
  const [statusSel, setStatusSel] = usePersistedState<string[]>("financeiro:contas-pagar:status-multi", SET_ABERTO);
  // Filtro por EMPRESA (modo grupo — multi-seleção). Vazio = sem recorte (todas
  // marcadas no chip, mesmo padrão do status: todos marcados = tudo).
  const empresasSessao = user?.empresas ?? [];
  const [empresasSel, setEmpresasSel] = usePersistedState<string[]>("financeiro:contas-pagar:empresas", []);
  const [naturezaFiltro, setNaturezaFiltro] = usePersistedState<string>("financeiro:contas-pagar:natureza", "");
  const [fornecedorFiltro, setFornecedorFiltro] = usePersistedState<string>("financeiro:contas-pagar:fornecedor", "");
  // Busca na barra de filtros (vale para a tabela E para a visão agrupada) —
  // persiste na SESSÃO (sobrevive à troca de página; sessão nova zera).
  const [busca, setBusca] = useSessionState("financeiro:contas-pagar:busca", "");
  // Período por data de vencimento (persistido por usuário — padrão do sistema).
  const [periodo, setPeriodo] = usePersistedState<DateRange>("financeiro:contas-pagar:periodo", { from: "", to: "" });
  // Filtro por MÊS (padrão, ativo quando não há período custom): mostra os títulos
  // do mês selecionado + o carry-over vencido/sem data. Persiste na SESSÃO —
  // sobrevive à troca de página, mas sessão nova abre no mês corrente.
  const [mes, setMes] = useSessionState<string>("financeiro:contas-pagar:mes", () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const mudarMes = (delta: number) => setMes((m) => {
    if (m === "TODOS") return m;
    const [a, mm] = m.split("-").map(Number);
    const d = new Date(a, mm - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const modoMes = !periodo.from && !periodo.to;
  // Vista: tabela (padrão) ou gráfico (acumulado por vencimento).
  const [vista, setVista] = usePersistedState<"tabela" | "quadro" | "grafico">("financeiro:contas-pagar:vista", "tabela");
  // Barra de filtros padrão (funil + chips) — ver shared/FilterBar.
  const filterBar = useFilterBar("financeiro:contas-pagar:filtros", ["status"]);
  // Naturezas distintas presentes na lista (para o filtro) — ordenadas pelo
  // código do plano (o rótulo já vem com o código como prefixo).
  const naturezasDisponiveis = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of contas) for (const n of naturezasDoTitulo(c)) m.set(n.id, n.label);
    return Array.from(m.entries()).map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [contas]);
  // Fornecedores distintos presentes na lista (para o filtro).
  const fornecedoresDisponiveis = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of contas) if (c.fornecedor) m.set(c.fornecedor.id, c.fornecedor.razaoSocial);
    return Array.from(m.entries()).map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [contas]);
  // Contagem de títulos por categoria (vencido/a vencer/sem venc./paga) por
  // fornecedor — vira as bolinhas coloridas ao lado do nome no filtro.
  const fornecedorStats = useMemo(() => {
    const m = new Map<string, ContagemForn>();
    for (const c of contas) {
      const fid = c.fornecedor?.id;
      if (!fid) continue;
      const s = m.get(fid) ?? { vencido: 0, aVencer: 0, semVenc: 0, paga: 0 };
      if (c.status === "PAGA") s.paga++;
      else if (c.status === "ABERTA" || c.status === "PARCIAL") {
        if (!c.dataVencimento) s.semVenc++;
        else if (isVencida(c.dataVencimento, c.dataPagamento)) s.vencido++;
        else s.aVencer++;
      }
      m.set(fid, s);
    }
    return m;
  }, [contas]);
  // Base dos totais: aplica TODOS os filtros MENOS o de status (cada bloco de
  // total é uma categoria de status). Assim os blocos refletem fornecedor/conta/
  // período/busca selecionados.
  // Recorte de data: período custom quando definido; senão o MODO MÊS (padrão) —
  // títulos com vencimento no mês + carry-over EM ABERTO (vencidos de meses
  // anteriores e sem vencimento). Vale para a TABELA e para o GRÁFICO.
  const passaData = (c: ContaRow): boolean => {
    if (periodo.from || periodo.to) return dentroDoPeriodo(c, periodo);
    if (mes === "TODOS") return true;
    const iso = isoDia(c.dataVencimento);
    const ini = `${mes}-01`;
    if (iso && iso >= ini && iso <= `${mes}-31`) return true; // do mês (qualquer status)
    const emAberto = c.status === "ABERTA" || c.status === "PARCIAL";
    return emAberto && (!iso || iso < ini); // carry-over: vencido antes do mês / sem data
  };
  const contasBase = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return contas.filter((c) => {
      // Recorte por empresa (modo grupo): seleção vazia = todas.
      if (empresasSel.length > 0 && c.empresaId && !empresasSel.includes(c.empresaId)) return false;
      if (naturezaFiltro !== "" && !naturezasDoTitulo(c).some((n) => n.id === naturezaFiltro)) return false;
      if (fornecedorFiltro !== "" && c.fornecedor?.id !== fornecedorFiltro) return false;
      if (!passaData(c)) return false;
      if (!q) return true;
      const o = origemPagar(c);
      return [c.numero, c.fornecedor?.razaoSocial, c.descricao, o.ref, o.label, o.nf]
        .some((v) => v?.toLowerCase().includes(q));
    });
  }, [contas, empresasSel, naturezaFiltro, fornecedorFiltro, busca, periodo, mes]);
  // Tabela: base + o filtro de status (OR sobre os marcados).
  const contasFiltradas = useMemo(
    () => contasBase.filter((c) => statusSel.some((s) => casaStatus(c, s as StatusFiltro))),
    [contasBase, statusSel],
  );
  // Gráfico (barras por vencimento): mesmos filtros da tabela, INCLUINDO o
  // recorte de mês/período. Valor = saldo em aberto; PAGA entra pelo original
  // (só aparece se o filtro de status incluir pagas).
  const pontosGrafico = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return contas
      .filter((c) => {
        if (c.status === "CANCELADA") return false;
        if (empresasSel.length > 0 && c.empresaId && !empresasSel.includes(c.empresaId)) return false;
        if (!statusSel.some((s) => casaStatus(c, s as StatusFiltro))) return false;
        if (naturezaFiltro !== "" && !naturezasDoTitulo(c).some((n) => n.id === naturezaFiltro)) return false;
        if (fornecedorFiltro !== "" && c.fornecedor?.id !== fornecedorFiltro) return false;
        if (!passaData(c)) return false;
        if (!q) return true;
        const o = origemPagar(c);
        return [c.numero, c.fornecedor?.razaoSocial, c.descricao, o.ref, o.label, o.nf]
          .some((v) => v?.toLowerCase().includes(q));
      })
      .map((c) => ({
        venc: isoDia(c.dataVencimento) || null,
        valor: c.status === "PAGA"
          ? decimalToNumber(c.valorOriginal)
          : Math.max(0, decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago)),
        // Detalhe p/ o popup da barra (lista de títulos do período clicado).
        id: c.id,
        empresaId: c.empresaId ?? null,
        numero: c.numero,
        fornecedor: c.fornecedor?.razaoSocial ?? null,
        descricao: c.descricao ?? null,
        parcela: c.parcelaTotal ? `${c.parcelaNumero}/${c.parcelaTotal}` : "Única",
        status: c.status,
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contas, empresasSel, statusSel, naturezaFiltro, fornecedorFiltro, busca, periodo, mes]);
  // Totais dos blocos, recortando a base por categoria de status.
  const totais = useMemo(() => {
    const now = new Date();
    let vencido = 0, aVencer = 0, semVenc = 0, pagoMes = 0;
    for (const c of contasBase) {
      if (c.status === "ABERTA" || c.status === "PARCIAL") {
        const saldo = decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago);
        if (!c.dataVencimento) semVenc += saldo;
        else if (isVencida(c.dataVencimento, c.dataPagamento)) vencido += saldo;
        else aVencer += saldo;
      }
      if (c.dataPagamento) {
        const d = new Date(c.dataPagamento);
        if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) pagoMes += decimalToNumber(c.valorPago);
      }
    }
    // A Pagar DESCONSIDERA os sem vencimento (eles têm o próprio bloco).
    return { aPagar: vencido + aVencer, vencido, aVencer, semVenc, pagoMes };
  }, [contasBase]);
  // SALDO de todo o Contas a Pagar (em aberto, inclusive sem vencimento) —
  // ignora mês/período e filtros; fica ao lado do navegador de mês.
  const saldoTotal = useMemo(
    () => contas.reduce((s, c) => (c.status === "ABERTA" || c.status === "PARCIAL")
      ? s + decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago)
      : s, 0),
    [contas],
  );
  const [selected, setSelected] = useState<ContaRow | null>(null);
  const [detalhe, setDetalhe] = useState<ContaRow | null>(soDetalhe ? (contas[0] ?? null) : null);
  // Vínculo de título manual com a entrada de uma compra (modal de candidatos).
  const [vincular, setVincular] = useState<ContaRow | null>(null);
  const [editar, setEditar] = useState<ContaRow | null>(null);
  // Modo popup: o detalhe segue o título recarregado e, sem nenhum modal aberto, fecha.
  useEffect(() => {
    if (!soDetalhe) return;
    setDetalhe((d) => (d ? contas.find((x) => x.id === d.id) ?? d : d));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contas]);
  const fecharPopup = soDetalhe?.onFechar;
  useEffect(() => {
    if (fecharPopup && !detalhe && !selected && !editar && !vincular) fecharPopup();
  }, [fecharPopup, detalhe, selected, editar, vincular]);

  // Abre o detalhe do título vindo por ?abrir=<id> (ex.: botão "Pagar" do pedido de
  // compra que leva para o financeiro). Roda uma vez, ao encontrar o título.
  const searchParams = useSearchParams();
  useEffect(() => {
    const alvo = searchParams.get("abrir");
    if (!alvo) return;
    const c = contas.find((x) => x.id === alvo);
    if (c) setDetalhe(c);
  }, [searchParams, contas]);
  const [formas, setFormas] = useState<FormaOpt[]>([]);
  const [contasBanco, setContasBanco] = useState<ContaOpt[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  // Apoio do formulário de pagamento (PagamentoTituloForm).
  const [naturezasOpts, setNaturezasOpts] = useState<NaturezaOpt[]>([]);
  const [centros, setCentros] = useState<CentroOpt[]>([]);
  const [taxaNaturezas, setTaxaNaturezas] = useState<TaxaNaturezaOpt[]>([]);
  // Natureza travada "descontos-recebidos" (ENTRADA): desconto na baixa.
  const [descontoNatureza, setDescontoNatureza] = useState<TaxaNaturezaOpt | null>(null);

  // Rastreabilidade: ?focus=<id> destaca o título vindo do Razão/contabilidade.
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("focus");
    if (f) setFocusId(f);
  }, []);

  // Dados de apoio (formas de pagamento e contas de origem).
  useEffect(() => {
    fetch("/api/suprimentos/formas-pagamento").then((r) => r.json()).then((j) => setFormas(Array.isArray(j) ? j : (j.data ?? []))).catch(() => {});
    fetch("/api/financeiro/contas").then((r) => r.json()).then((j) => setContasBanco(Array.isArray(j) ? j : (j.data ?? []))).catch(() => {});
    fetch("/api/financeiro/naturezas?tipo=SAIDA&ativo=1").then((r) => r.json()).then((j) => {
      const arr = Array.isArray(j) ? j : (j.data ?? []);
      setNaturezasOpts(arr);
      // Grupo 6 (Financeiras) para a taxa/tarifa retida; fallback nas travadas.
      setTaxaNaturezas(filtrarTaxaNaturezas(arr));
    }).catch(() => {});
    fetch("/api/financeiro/naturezas?tipo=ENTRADA&ativo=1").then((r) => r.json()).then((j) => {
      const arr: TaxaNaturezaOpt[] = Array.isArray(j) ? j : (j.data ?? []);
      setDescontoNatureza(arr.find((n) => n.sistemaChave === "descontos-recebidos") ?? null);
    }).catch(() => {});
    fetch("/api/empresa/centros-custo?ativo=true").then((r) => r.json())
      .then((j) => setCentros(Array.isArray(j) ? j : (j.data ?? []))).catch(() => {});
  }, []);

  // MODO GRUPO: título de OUTRA empresa aparece na lista (leitura em grupo do
  // seletor), mas as AÇÕES pedem a troca da empresa ativa — baixa/edição usam
  // contas bancárias, naturezas e centros da empresa ativa, que não são os dele.
  const acaoCruzaEmpresa = (c: ContaRow): boolean =>
    !!c.empresaId && !!user?.activeEmpresaId && c.empresaId !== user.activeEmpresaId;
  const comGuardaEmpresa = (c: ContaRow, fn: () => void) => () => {
    if (!acaoCruzaEmpresa(c)) return fn();
    const nome = user?.empresas?.find((e) => e.id === c.empresaId)?.nome ?? "outra empresa";
    alert(`Este título é da ${nome}. Troque a empresa ativa no seletor (canto superior direito) para executar esta ação.`);
  };

  // ── Seleção para pagamento EM LOTE ─────────────────────────────────────────
  // Só títulos pagáveis (em aberto/parcial, com saldo) ganham checkbox. Os que o
  // lote vai pular (RH, permuta, sem classificação, outra empresa) podem ser
  // marcados — o modal avisa o motivo antes de enviar (mesma regra do servidor).
  const saldoDe = (c: ContaRow) => Math.max(0, Math.round((decimalToNumber(c.valorOriginal) - decimalToNumber(c.valorPago)) * 100) / 100);
  const podeSelecionar = (c: ContaRow) => c.status !== "PAGA" && c.status !== "CANCELADA" && saldoDe(c) > 0.005;
  const motivoLote = (c: ContaRow): string | null =>
    acaoCruzaEmpresa(c) ? "Título de outra empresa — troque a empresa ativa"
    : c.contabilizacaoExterna ? `Pago pelo módulo de RH (${c.folhaId ? "Folha de Pagamento" : "Diárias"})`
    : c.formaPagamentoPrevista?.tipo === "PERMUTA" ? "Previsto como permuta — quite pelo Encontro de Contas"
    : ((c.naturezas?.length ?? 0) === 0 && !c.naturezaFinanceiraId) ? "Sem natureza financeira — classifique e pague individualmente"
    : !c.centroCustoId ? "Sem centro de custo — classifique e pague individualmente"
    : null;
  const [selIds, setSelIds] = useState<string[]>([]);
  const [loteAberto, setLoteAberto] = useState(false);
  const toggleSel = (id: string) => setSelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  // Após refresh (pagos saem do "em aberto"), a seleção perde o que não é mais pagável.
  useEffect(() => {
    setSelIds((prev) => {
      const novo = prev.filter((id) => { const c = contas.find((x) => x.id === id); return !!c && podeSelecionar(c); });
      return novo.length === prev.length ? prev : novo;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contas]);
  const selecionadas = useMemo(
    () => selIds.map((id) => contas.find((c) => c.id === id)).filter((c): c is ContaRow => !!c),
    [selIds, contas],
  );
  const totalSelecionado = selecionadas.reduce((s, c) => s + saldoDe(c), 0);
  const titulosLote: TituloLote[] = selecionadas.map((c) => ({
    id: c.id, numero: c.numero, fornecedor: c.fornecedor?.razaoSocial ?? null, saldo: saldoDe(c), motivo: motivoLote(c),
  }));

  // Abre o "Registrar Pagamento" (o formulário inicializa a partir do título).
  // `parcial`: aberto pelo arraste à coluna Parcial do quadro (valor vazio).
  const [abrirParcial, setAbrirParcial] = useState(false);
  function abrir(row: ContaRow, parcial = false) {
    setAbrirParcial(parcial);
    setSelected(row);
  }

  // Estorna o pagamento: o título volta para "em aberto" e o lançamento no
  // caixa/banco é removido.
  async function estornar(row: ContaRow) {
    if (!confirm(`Reabrir o título ${row.numero}? O pagamento é estornado, ele volta para "em aberto" e o lançamento no caixa/banco é removido.`)) return;
    const res = await fetch(`/api/contas-pagar/${row.id}/estorno`, { method: "POST" });
    if (!res.ok) { alert((await res.json().catch(() => ({}))).error ?? "Não foi possível estornar."); return; }
    atualizar();
  }

  // Fornecedor: nome em texto simples + dois atalhos ao lado — cadastro do
  // fornecedor e conta razão dele (analítica 2.1.1.x). Reusado na tabela, na
  // visão agrupada e no detalhe.
  function renderFornecedor(c: ContaRow, className?: string) {
    const forn = c.fornecedor;
    if (!forn) return <span className={className}>—</span>;
    return (
      <span className="inline-flex items-center gap-1.5 max-w-full min-w-0">
        <span className={cn("truncate", className)} title={forn.razaoSocial}>{forn.razaoSocial}</span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); router.push(`/suprimentos/fornecedores/${forn.id}`); }}
          className="shrink-0 text-muted-foreground hover:text-info transition-colors"
          title="Abrir o cadastro do fornecedor"
        >
          <Building2 className="h-3.5 w-3.5" />
        </button>
        {c.fornecedorContaId && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); router.push(`/contabilidade/razao/${c.fornecedorContaId}`); }}
            className="shrink-0 text-muted-foreground hover:text-info transition-colors"
            title="Abrir a conta razão do fornecedor"
          >
            <BookOpen className="h-3.5 w-3.5" />
          </button>
        )}
      </span>
    );
  }

  // Ações da linha num menu de 3 pontinhos ao fim da linha (Pagar/Editar).
  // Reusadas na tabela e na visão agrupada.
  // Título manual (sem pedido/folha/encontro) pode ganhar/perder vínculo com a
  // ENTRADA de uma compra (o vínculo continua sendo pelo conferenciaId).
  const podeVincularDe = (c: ContaRow) =>
    c.status !== "CANCELADA" && !c.pedidoCompra && !c.folhaId && !c.compensacaoOrigemId;

  async function desvincularDe(c: ContaRow) {
    const ref = origemPagar(c).ref ?? c.conferencia?.numero;
    if (!confirm(`Desvincular ${c.numero} da compra ${ref}? O título volta a provisionar como lançamento manual.`)) return;
    const res = await fetch(`/api/contas-pagar/${c.id}/vincular-de`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conferenciaId: null }),
    });
    if (!res.ok) { alert((await res.json()).error ?? "Erro ao desvincular"); return; }
    atualizar();
  }

  function renderAcoes(c: ContaRow) {
    const podePagar = c.status !== "PAGA" && c.status !== "CANCELADA";
    if (!podePagar && !isAdmin) return null;
    return (
      <div className="flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground" title="Ações" />}>
            <MoreVertical className="w-4 h-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-36">
            {podePagar && (
              <DropdownMenuItem onClick={comGuardaEmpresa(c, () => abrir(c))}>
                <Wallet className="w-4 h-4 text-emerald-600" /> Pagar
              </DropdownMenuItem>
            )}
            {podeVincularDe(c) && !c.conferencia && (
              <DropdownMenuItem onClick={comGuardaEmpresa(c, () => setVincular(c))}>
                <Link2 className="w-4 h-4 text-info" /> Vincular a uma compra
              </DropdownMenuItem>
            )}
            {isAdmin && podeVincularDe(c) && c.conferencia && (
              <DropdownMenuItem onClick={comGuardaEmpresa(c, () => desvincularDe(c))}>
                <Link2 className="w-4 h-4 text-danger" /> Desvincular da compra
              </DropdownMenuItem>
            )}
            {isAdmin && (
              <DropdownMenuItem onClick={comGuardaEmpresa(c, () => setEditar(c))}>
                <Pencil className="w-4 h-4" /> Editar
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  // Agrupamento (toggle): por data de VENCIMENTO (grupos por data, sem vencimento
  // por último) ou por FORNECEDOR (grupos por parceiro, em ordem alfabética). Cada
  // grupo tem contagem e soma dos valores.
  const [agrupamento, setAgrupamento] = usePersistedState<"none" | "vencimento" | "fornecedor">("financeiro:contas-pagar:agrupamento", "none");
  const agrupado = agrupamento !== "none";
  // Agrupamento NATIVO do DataTable: função de grupo por linha + cabeçalho.
  const groupByFn = useMemo<((c: ContaRow) => GroupInfo | null) | undefined>(() => {
    if (agrupamento === "none") return undefined;
    if (agrupamento === "vencimento") return (c) => {
      const d = c.dataVencimento ? new Date(c.dataVencimento) : null;
      const ok = !!d && !isNaN(d.getTime());
      const label = ok ? formatDate(c.dataVencimento) : "Sem vencimento";
      return { key: label, label, ordem: ok ? d!.getTime() : Number.MAX_SAFE_INTEGER };
    };
    return (c) => {
      const nome = c.fornecedor?.razaoSocial ?? "Sem fornecedor";
      return { key: c.fornecedor?.id ?? "sem", label: nome, ordem: nome.toLowerCase() };
    };
  }, [agrupamento]);
  const renderGrupoHeader = (info: { key: string; label: string; rows: ContaRow[] }) => {
    const soma = info.rows.reduce((s, c) => s + decimalToNumber(c.valorOriginal), 0);
    const temVencido = agrupamento === "vencimento" && info.rows.some((c) => isVencida(c.dataVencimento, c.dataPagamento));
    return (
      <div className={cn("flex items-center gap-2 text-sm font-semibold", temVencido ? "text-danger" : "text-foreground")}>
        {agrupamento === "fornecedor" ? <Building2 className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
        <span>{info.label}</span>
        <span className="text-xs font-normal text-muted-foreground">· {info.rows.length} título{info.rows.length !== 1 ? "s" : ""}</span>
        <span className="ml-auto tabular-nums">{formatBRL(soma)}</span>
      </div>
    );
  };

  const columns = useMemo<ColumnDef<ContaRow>[]>(() => [
    { accessorKey: "numero", header: "Número", meta: { className: "whitespace-nowrap" }, cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5">
        {/* Seleção p/ pagamento em lote (o DataTable ignora clique em input). */}
        {podeSelecionar(row.original) ? (
          <input
            type="checkbox"
            checked={selIds.includes(row.original.id)}
            onChange={() => toggleSel(row.original.id)}
            onClick={(e) => e.stopPropagation()}
            className="h-3.5 w-3.5 cursor-pointer accent-blue-600"
            title="Selecionar para pagamento em lote"
          />
        ) : <span className="inline-block w-3.5" />}
        <EmpresaTag empresaId={row.original.empresaId} compact />
        <span className="font-mono text-xs font-semibold">{row.original.numero}</span>
        {row.original.antecipado && (
          <span className="inline-flex items-center rounded-full bg-amber-100 dark:bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400" title="Pagamento antecipado — adiantamento a fornecedor gerado no pedido">PA</span>
        )}
      </span>
    ) },
    { id: "fornecedor", header: "Fornecedor", cell: ({ row }) => (
      <div className="max-w-[16rem]">{renderFornecedor(row.original)}</div>
    ) },
    // A coluna Descrição ABSORVE a folga de largura da tabela: w-full no TH
    // (puxa o espaço livre) e max-w-0 só no TD (o texto trunca no disponível).
    // max-w-0 no TH colapsaria a coluna inteira a zero.
    { accessorKey: "descricao", header: "Descrição", meta: { thClass: "w-full", tdClass: "max-w-0" }, cell: ({ row }) => (
      <div className="truncate text-muted-foreground" title={row.original.descricao}>{row.original.descricao}</div>
    ) },
    // Compra: "Compra PC-0430" clicável (abre a aba Pagamentos da compra) + NF
    // em texto secundário; sem código (manual, folha, recorrência…), o rótulo.
    { id: "origem", header: "Origem", meta: { className: "whitespace-nowrap" }, cell: ({ row }) => {
      const o = origemPagar(row.original);
      if (!o.ref) return <span className="text-xs text-muted-foreground">{o.label}</span>;
      return <OrigemCompraRef o={o} onOpen={(href) => router.push(href)} compact />;
    } },
    {
      id: "natureza",
      header: "Natureza",
      meta: { tdClass: "max-w-0", thClass: "w-[12rem]" },
      cell: ({ row }) => {
        const nats = naturezasDoTitulo(row.original);
        if (nats.length === 0) return <span className="text-muted-foreground/60">—</span>;
        const txt = nats.map((n) => n.label).join(" + ");
        return (
          <div className="truncate text-xs text-muted-foreground" title={txt}>
            {nats.length === 1 ? nats[0].label : `Várias (${nats.length})`}
          </div>
        );
      },
    },
    {
      id: "parcela",
      header: "Parcela",
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {row.original.parcelaTotal && row.original.parcelaTotal > 1
            ? `${row.original.parcelaNumero ?? 1}/${row.original.parcelaTotal}`
            : "Única"}
        </span>
      ),
    },
    {
      id: "emissao",
      header: "Emissão",
      // accessorFn dá o VALOR à coluna (sem ele o tanstack não tem o que ordenar).
      accessorFn: (c) => c.dataEmissao ?? c.conferencia?.dtEmissao ?? null,
      meta: { className: "whitespace-nowrap", sortTipo: "data" },
      // Emissão do próprio título; sem ela (compra), cai na emissão do DE.
      cell: ({ row }) => {
        const d = row.original.dataEmissao ?? row.original.conferencia?.dtEmissao ?? null;
        return d ? <span className="text-muted-foreground">{formatDate(d)}</span> : <span className="text-muted-foreground/60">—</span>;
      },
    },
    {
      accessorKey: "dataVencimento",
      header: "Vencimento",
      meta: { className: "whitespace-nowrap", sortTipo: "data" },
      cell: ({ row }) => {
        if (!row.original.dataVencimento) return <span className="text-muted-foreground italic">A combinar</span>;
        const vencida = isVencida(row.original.dataVencimento, row.original.dataPagamento);
        return <span className={vencida ? "text-danger font-medium" : "text-muted-foreground"}>{formatDate(row.original.dataVencimento)}</span>;
      },
    },
    { accessorKey: "valorOriginal", header: "Valor", meta: { className: "whitespace-nowrap", sortTipo: "numero" }, cell: ({ row }) => <span className="font-medium">{formatBRL(decimalToNumber(row.original.valorOriginal))}</span> },
    { accessorKey: "status", header: "Status", meta: { className: "whitespace-nowrap" }, cell: ({ row }) => {
      // Status colorido pela MESMA categoria dos blocos de totais: título ABERTO
      // vira Sem vencimento (violeta) / Vencida (vermelho) / A vencer (azul).
      // Parcial (âmbar, = "A Pagar") e Paga (verde) mantêm o rótulo.
      const c = row.original;
      let s: string = c.status;
      if (c.status === "ABERTA") {
        s = !c.dataVencimento ? "SEM_VENCIMENTO" : isVencida(c.dataVencimento, c.dataPagamento) ? "VENCIDA" : "A_VENCER";
      }
      return <StatusBadge status={s} />;
    } },
    {
      id: "conta",
      header: "Conta",
      cell: ({ row }) => {
        const cs = row.original.contasContrapartida ?? [];
        const txt = cs.map((c) => c.nome).join(" + ");
        return cs.length ? <div className="max-w-[10rem] truncate text-xs text-muted-foreground" title={txt}>{txt}</div> : <span className="text-muted-foreground/60">—</span>;
      },
    },
    {
      id: "actions",
      header: "",
      // Coluna estreita e fixa à direita — o menu de 3 pontos nunca é empurrado
      // para fora da tela (w-px encolhe a célula ao conteúdo).
      meta: { className: "w-px whitespace-nowrap", stickyRight: true },
      // ml-auto: mesmo se a coluna for alargada (resizer), o ⋮ fica ancorado à direita.
      cell: ({ row }) => <div className="w-10 ml-auto">{renderAcoes(row.original)}</div>,
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [contasBanco, isAdmin, selIds]);

  // Ao agrupar, esconde a coluna que virou o cabeçalho do grupo (redundante).
  const colsParaTabela = useMemo(() => columns.filter((c) => {
    const id = (c as { id?: string; accessorKey?: string }).id ?? (c as { accessorKey?: string }).accessorKey;
    if (agrupamento === "fornecedor" && id === "fornecedor") return false;
    if (agrupamento === "vencimento" && id === "dataVencimento") return false;
    return true;
  }), [columns, agrupamento]);

  // Chips da barra de filtros padrão (shared/FilterBar): o funil da toolbar
  // mostra/esconde a linha; filtro ativo mantém o funil azul mesmo escondido.
  const chipsFiltro: FiltroChip[] = [
    {
      key: "status", label: "Status",
      icon: <CircleDot className="w-4 h-4 text-muted-foreground" />,
      ativo: !mesmoSet(statusSel, SET_ABERTO),
      limpar: () => setStatusSel(SET_ABERTO),
      render: () => (
        <CheckboxFilter
          values={statusSel}
          onChange={setStatusSel}
          noun="status"
          triggerClassName={CHIP_TRIGGER}
          options={STATUS_PAGAR.map((s) => ({
            value: s.key,
            label: s.label,
            hint: String(contas.filter((c) => casaStatus(c, s.key)).length),
          }))}
        />
      ),
    },
    {
      // Empresa (modo grupo): multi-seleção — vazio persiste como "todas".
      key: "empresa", label: "Empresa",
      icon: <Building2 className="w-4 h-4 text-muted-foreground" />,
      disponivel: empresasSessao.length > 1,
      ativo: empresasSel.length > 0 && empresasSel.length < empresasSessao.length,
      limpar: () => setEmpresasSel([]),
      render: () => (
        <CheckboxFilter
          values={empresasSel.length ? empresasSel : empresasSessao.map((e) => e.id)}
          onChange={(v) => setEmpresasSel(v.length >= empresasSessao.length ? [] : v)}
          noun="empresas"
          triggerClassName={CHIP_TRIGGER}
          options={empresasSessao.map((e) => ({
            value: e.id,
            label: e.nome,
            hint: String(contas.filter((c) => c.empresaId === e.id).length),
          }))}
        />
      ),
    },
    {
      key: "periodo", label: "Período",
      icon: <CalendarClock className="w-4 h-4 text-muted-foreground" />,
      ativo: Boolean(periodo.from || periodo.to),
      limpar: () => setPeriodo({ from: "", to: "" }),
      render: () => (
        <FiltroPeriodo rotulo="Vencimento" de={periodo.from} ate={periodo.to} onChange={(d, a) => setPeriodo({ from: d, to: a })} triggerClassName={CHIP_TRIGGER} />
      ),
    },
    {
      key: "fornecedor", label: "Fornecedor",
      icon: <Building2 className="w-4 h-4 text-muted-foreground" />,
      disponivel: fornecedoresDisponiveis.length > 0,
      ativo: fornecedorFiltro !== "",
      limpar: () => setFornecedorFiltro(""),
      render: () => (
        <ComboboxWithCreate
          value={fornecedorFiltro}
          onChange={setFornecedorFiltro}
          noneLabel="Todos os fornecedores"
          placeholder="Fornecedor"
          triggerClassName={cn(CHIP_TRIGGER, "w-auto max-w-[16rem] border-border bg-card")}
          menuMinWidth={460}
          options={fornecedoresDisponiveis.map((fo) => ({
            value: fo.id, label: fo.nome,
            render: () => (
              <span className="inline-flex items-center gap-2 w-full min-w-0">
                <span className="flex-1 truncate">{fo.nome}</span>
                {bolinhasForn(fornecedorStats.get(fo.id))}
              </span>
            ),
          }))}
        />
      ),
    },
    {
      key: "natureza", label: "Natureza",
      icon: <BookOpen className="w-4 h-4 text-muted-foreground" />,
      disponivel: naturezasDisponiveis.length > 0,
      ativo: naturezaFiltro !== "",
      limpar: () => setNaturezaFiltro(""),
      render: () => (
        <ComboboxWithCreate
          value={naturezaFiltro}
          onChange={setNaturezaFiltro}
          noneLabel="Todas as naturezas"
          placeholder="Natureza"
          triggerClassName={cn(CHIP_TRIGGER, "w-auto max-w-[14rem] border-border bg-card")}
          menuMinWidth={340}
          options={naturezasDisponiveis.map((n) => ({ value: n.id, label: n.label }))}
        />
      ),
    },
  ];

  // Blocos de TOTAIS (clicáveis — presets de status): moram na barra do
  // DataTable (toolbarLeft) na vista tabela — aproveitando a faixa ao lado
  // do contador/por página — e acima do gráfico na vista gráfico.
  const blocosTotais = resumo ? (() => {
        const toggle = (set: string[]) => setStatusSel((cur) => (mesmoSet(cur, set) ? STATUS_PAGAR_KEYS : set));
        return (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => toggle(SET_A_PAGAR)} title="Filtrar por Vencidas + A vencer (sem vencimento fica de fora)"
            className={cn("inline-flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-1.5 transition-shadow hover:bg-warning/20 cursor-pointer", mesmoSet(statusSel, SET_A_PAGAR) && "ring-2 ring-warning")}>
            <span className="text-xs font-medium text-warning">A Pagar</span>
            <span className="text-sm font-bold text-warning tabular-nums">{formatBRL(totais.aPagar)}</span>
          </button>
          <button type="button" onClick={() => toggle(SET_VENCIDO)} title="Filtrar por Vencidas"
            className={cn("inline-flex items-center gap-2 rounded-lg bg-danger/10 px-3 py-1.5 transition-shadow hover:bg-danger/20 cursor-pointer", mesmoSet(statusSel, SET_VENCIDO) && "ring-2 ring-danger")}>
            <span className="text-xs font-medium text-danger">Vencido</span>
            <span className="text-sm font-bold text-danger tabular-nums">{formatBRL(totais.vencido)}</span>
          </button>
          <button type="button" onClick={() => toggle(SET_A_VENCER)} title="Filtrar por A vencer"
            className={cn("inline-flex items-center gap-2 rounded-lg bg-sky-500/10 px-3 py-1.5 transition-shadow hover:bg-sky-500/20 cursor-pointer", mesmoSet(statusSel, SET_A_VENCER) && "ring-2 ring-sky-500")}>
            <span className="text-xs font-medium text-sky-700 dark:text-sky-300">A vencer</span>
            <span className="text-sm font-bold text-sky-700 dark:text-sky-300 tabular-nums">{formatBRL(totais.aVencer)}</span>
          </button>
          <button type="button" onClick={() => toggle(SET_SEM_VENC)} title="Filtrar por Sem vencimento"
            className={cn("inline-flex items-center gap-2 rounded-lg bg-violet-500/10 px-3 py-1.5 transition-shadow hover:bg-violet-500/20 cursor-pointer", mesmoSet(statusSel, SET_SEM_VENC) && "ring-2 ring-violet-500")}>
            <span className="text-xs font-medium text-violet-700 dark:text-violet-300">Sem vencimento</span>
            <span className="text-sm font-bold text-violet-700 dark:text-violet-300 tabular-nums">{formatBRL(totais.semVenc)}</span>
          </button>
          <button type="button" onClick={() => toggle(SET_PAGO)} title="Filtrar por Pagas"
            className={cn("inline-flex items-center gap-2 rounded-lg bg-success/10 px-3 py-1.5 transition-shadow hover:bg-success/20 cursor-pointer", mesmoSet(statusSel, SET_PAGO) && "ring-2 ring-success")}>
            <span className="text-xs font-medium text-success">Pago no mês</span>
            <span className="text-sm font-bold text-success tabular-nums">{formatBRL(totais.pagoMes)}</span>
          </button>
        </div>
        );
      })() : null;

  return (
    <>
      {!soDetalhe && (<>
      <div className="space-y-2">
      {/* Linha 1 (estilo Notion): busca + mês à esquerda; ícones (filtros,
          agrupar, vista) + novo lançamento à direita. Os FILTROS viram chips
          numa linha própria, revelada pelo funil ou por filtro ativo. */}
      <div className="flex items-start gap-2">
      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
        {/* Busca (mesmo padrão das listagens: à esquerda, com limpar). */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar número, fornecedor…"
            className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-8 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500" />
          {busca && (
            <button type="button" onClick={() => setBusca("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/60 hover:text-muted-foreground" title="Limpar busca">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {/* Recorte de data (padrão: MÊS). Mostra o mês selecionado + vencidos em
            aberto dos meses anteriores; clicar no rótulo alterna Todos ↔ mês
            atual. Período custom (chip Período) desliga o modo mês. */}
        {modoMes && (
          <div className="inline-flex items-center h-9 rounded-lg border border-border bg-card overflow-hidden">
            <button type="button" onClick={() => mudarMes(-1)} disabled={mes === "TODOS"}
              className="h-full px-1.5 text-muted-foreground hover:bg-muted disabled:opacity-30" title="Mês anterior">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button type="button"
              onClick={() => setMes((m) => m === "TODOS"
                ? `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`
                : "TODOS")}
              title="Mês do vencimento — inclui o vencido em aberto dos meses anteriores. Clique para alternar Todos ↔ mês atual."
              className="h-full px-2 min-w-[6.5rem] text-xs font-medium text-foreground hover:bg-muted capitalize">
              {mes === "TODOS" ? "Todos os meses" : (() => {
                const [a, m] = mes.split("-").map(Number);
                return new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
              })()}
            </button>
            <button type="button" onClick={() => mudarMes(1)} disabled={mes === "TODOS"}
              className="h-full px-1.5 text-muted-foreground hover:bg-muted disabled:opacity-30" title="Próximo mês">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* SALDO de todo o CP (em aberto, inclusive sem vencimento) — não muda
            com o mês nem com os filtros. */}
        <div className="inline-flex items-center gap-2 h-9 rounded-lg bg-muted px-3"
          title="Saldo em aberto de todo o Contas a Pagar (inclui sem vencimento; não muda com mês/filtros)">
          <span className="text-xs font-medium text-foreground">Saldo</span>
          <span className="text-sm font-bold text-foreground tabular-nums">{formatBRL(saldoTotal)}</span>
        </div>
      </div>
        {/* Funil: mostra/esconde a linha de chips (filtros seguem ativos). */}
        <FilterBarToggle bar={filterBar} chips={chipsFiltro} />
        {/* Agrupamento: só o ícone (o rótulo atual vira tooltip). */}
        <FilterSelect
          value={agrupamento}
          onChange={(v) => setAgrupamento(v as "none" | "vencimento" | "fornecedor")}
          active={agrupado}
          icon={<Layers className="w-4 h-4" />}
          iconOnly
          className="shrink-0"
          menuWidth="w-48"
          options={[
            { value: "none", label: "Não agrupar" },
            { value: "vencimento", label: "Por vencimento" },
            { value: "fornecedor", label: "Por fornecedor" },
          ]}
        />
        {/* Vista: tabela × quadro (por situação) × gráfico (barras por vencimento). */}
        <div className="inline-flex items-center h-9 rounded-lg border border-border overflow-hidden shrink-0">
          <button type="button" onClick={() => setVista("tabela")} title="Ver em tabela"
            className={cn("h-full px-2.5 inline-flex items-center transition-colors",
              vista === "tabela" ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted")}>
            <Table2 className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => setVista("quadro")} title="Ver em quadro (por situação)"
            className={cn("h-full px-2.5 inline-flex items-center transition-colors",
              vista === "quadro" ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted")}>
            <Kanban className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => setVista("grafico")} title="Ver as contas por vencimento em gráfico"
            className={cn("h-full px-2.5 inline-flex items-center transition-colors",
              vista === "grafico" ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted")}>
            <ChartNoAxesCombined className="w-4 h-4" />
          </button>
        </div>
        <NovaContaButton tipo="pagar" />
      </div>
      {/* Linha de CHIPS de filtro (padrão do sistema — shared/FilterBar). */}
      <FilterBarChips bar={filterBar} chips={chipsFiltro} />

      </div>
      {vista === "grafico" ? (
        <div className="space-y-2">
        {blocosTotais}
        <TitulosGrafico
          pontos={pontosGrafico}
          onAbrirTitulo={(tituloId) => {
            const c = contas.find((x) => x.id === tituloId);
            if (c) setDetalhe(c);
          }}
        />
        </div>
      ) : vista === "quadro" ? (
        <div>
          {/* Sem os blocos de totais: as colunas já trazem contagem e total. */}
          <TitulosKanban
            itens={contasFiltradas.map((c): TituloKanban => {
              const valor = decimalToNumber(c.valorOriginal) + decimalToNumber(c.valorMulta ?? 0) + decimalToNumber(c.valorJuros ?? 0);
              const org = origemPagar(c);
              return {
                id: c.id, numero: c.numero,
                fornecedor: c.fornecedor?.razaoSocial ?? null,
                descricao: c.descricao,
                valor, saldo: Math.max(0, valor - decimalToNumber(c.valorPago)),
                vencimento: c.dataVencimento ?? null,
                status: c.status,
                compra: org?.label === "Compra" ? org.ref ?? null : null,
                antecipado: !!c.antecipado,
                selecionavel: podeSelecionar(c),
              };
            })}
            onAbrir={(id) => { const c = contas.find((x) => x.id === id); if (c) setDetalhe(c); }}
            selecionados={selIds}
            onToggleSelecao={toggleSel}
            onSoltarBaixa={(id, modo) => {
              const c = contas.find((x) => x.id === id);
              if (c) comGuardaEmpresa(c, () => abrir(c, modo === "parcial"))();
            }}
          />
        </div>
      ) : (
      <DataTable
        data={contasFiltradas}
        columns={colsParaTabela}
        hideSearch
        columnConfig
        itemLabel="título"
        toolbarLeft={blocosTotais}
        containerClassName="shadow-md rounded-xl"
        headerClassName="bg-muted"
        focusId={focusId}
        getRowId={(c) => c.id}
        onRowClick={(row) => setDetalhe(row)}
        groupBy={groupByFn}
        renderGroupHeader={renderGrupoHeader}
        stickyFirstColumn
      />
      )}
      {/* Barra de seleção (pagamento em lote) — fixa no rodapé enquanto há seleção. */}
      {selecionadas.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5 shadow-lg">
          <span className="text-sm">
            <b>{selecionadas.length}</b> selecionado{selecionadas.length !== 1 ? "s" : ""} · <span className="font-semibold tabular-nums">{formatBRL(totalSelecionado)}</span>
          </span>
          {(() => {
            const visiveis = contasFiltradas.filter(podeSelecionar).map((c) => c.id);
            const faltam = visiveis.filter((id) => !selIds.includes(id));
            return faltam.length > 0 ? (
              <button type="button" onClick={() => setSelIds((prev) => [...prev, ...faltam].slice(0, 200))} className="text-xs text-info hover:underline">
                Selecionar todos os visíveis ({visiveis.length})
              </button>
            ) : null;
          })()}
          <Button size="sm" onClick={() => setLoteAberto(true)}>
            <Wallet className="w-4 h-4" /> Pagar selecionados
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelIds([])}>Limpar</Button>
        </div>
      )}
      </>)}
      {detalhe && (() => {
        const podePagar = detalhe.status !== "PAGA" && detalhe.status !== "CANCELADA";
        const vo = decimalToNumber(detalhe.valorOriginal);
        const vp = decimalToNumber(detalhe.valorPago);
        const contas = detalhe.contasContrapartida ?? [];
        const org = origemPagar(detalhe);
        const conf = detalhe.conferencia ?? detalhe.pedidoCompra?.conferencia;
        // Empresa dona do título (modo grupo) — só faz sentido p/ quem vê 2+.
        const nomeEmpresa = empresasSessao.length > 1 && detalhe.empresaId
          ? empresasSessao.find((e) => e.id === detalhe.empresaId)?.nome ?? null
          : null;
        // Encargos ACUMULADOS nas baixas — só aparecem quando > 0.
        const vJuros = decimalToNumber(detalhe.valorJuros ?? 0);
        const vMulta = decimalToNumber(detalhe.valorMulta ?? 0);
        const vTaxa = decimalToNumber(detalhe.valorTaxa ?? 0);
        // Taxa acumulada na natureza de desconto = desconto obtido na baixa.
        const taxaEhDesconto = !!descontoNatureza && detalhe.taxaNaturezaId === descontoNatureza.id;
        // Emissão do título; sem ela cai na emissão do DE e, por fim, na criação.
        const emissao = detalhe.dataEmissao ?? conf?.dtEmissao ?? detalhe.createdAt ?? null;
        // Naturezas: split com valores (uma linha por natureza); sem split, a
        // natureza única do título (legado).
        const natLinhas = (detalhe.naturezas ?? []).filter((l) => l.naturezaFinanceira);
        const rotuloNat = (n: { codigo?: string | null; nome: string }) => `${n.codigo ? `${n.codigo} ` : ""}${n.nome}`;
        // Ordem lógica: identificação → datas → valores → classificação → origem.
        const campos: TituloCampo[] = [
          // ── Identificação ────────────────────────────────────────────────
          ...(nomeEmpresa ? [{ label: "Empresa", valor: nomeEmpresa }] : []),
          { label: "Fornecedor", valor: renderFornecedor(detalhe, "font-medium") },
          { label: "Descrição", valor: detalhe.descricao || "—", full: true },
          { label: "Parcela", valor: detalhe.parcelaTotal && detalhe.parcelaTotal > 1 ? `${detalhe.parcelaNumero ?? 1}/${detalhe.parcelaTotal}` : "Única" },
          ...(detalhe.notaFiscal ? [{ label: "Nota Fiscal", valor: detalhe.notaFiscal }] : []),
          ...(detalhe.formaPagamentoPrevista ? [{ label: "Forma prevista", valor: detalhe.formaPagamentoPrevista.nome }] : []),
          // ── Datas ────────────────────────────────────────────────────────
          ...(emissao ? [{ label: "Emissão", valor: formatDate(emissao) }] : []),
          ...(detalhe.dataCompetencia ? [{ label: "Competência", valor: formatDate(detalhe.dataCompetencia) }] : []),
          { label: "Vencimento", valor: <span className={isVencida(detalhe.dataVencimento, detalhe.dataPagamento) ? "text-danger font-medium" : undefined}>{detalhe.dataVencimento ? formatDate(detalhe.dataVencimento) : "A combinar"}</span> },
          // (sem campo "Pagamento" aqui: a data já aparece na linha do grupo Pagamento)
          // ── Valores ──────────────────────────────────────────────────────
          { label: "Valor original", valor: formatBRL(vo) },
          { label: "Pago", valor: formatBRL(vp) },
          { label: "Saldo", valor: <span className="font-medium">{formatBRL(vo - vp)}</span> },
          ...(vJuros > 0 ? [{ label: "Juros", valor: formatBRL(vJuros) }] : []),
          ...(vMulta > 0 ? [{ label: "Multa", valor: formatBRL(vMulta) }] : []),
          ...(vTaxa > 0 ? [{ label: taxaEhDesconto ? "Desconto" : "Taxa retida", valor: formatBRL(vTaxa) }] : []),
          // ── Classificação ────────────────────────────────────────────────
          // TES e Centro de custo — SOMENTE LEITURA (definidos no material, não aqui).
          { label: "TES (origem)", valor: <span className="text-muted-foreground">{tesEcentroDoTitulo(detalhe).tes}</span> },
          { label: "Centro de custo", valor: <span className="text-muted-foreground">{tesEcentroDoTitulo(detalhe).centro}</span> },
          // TODAS as linhas da classificação: o rateio editável + os ENCARGOS
          // que foram por dentro (juros/multa/taxa nas naturezas travadas) —
          // espelho do que o razão gerencial grava.
          ...(() => {
            const buscaChave = (ch: string) => taxaNaturezas.find((n) => n.sistemaChave === ch) ?? null;
            const natTaxaSel = taxaEhDesconto ? descontoNatureza : (taxaNaturezas.find((n) => n.id === detalhe.taxaNaturezaId) ?? buscaChave("tarifa-bancaria"));
            const rotSis = (n: TaxaNaturezaOpt | null, fb: string) => (n ? rotuloNatureza(n) : fb);
            const linhas = [
              ...natLinhas.map((l) => ({ rot: rotuloNat(l.naturezaFinanceira!), det: l.detalhamento ?? null, valor: decimalToNumber(l.valor), auto: false })),
              ...(natLinhas.length === 0 && detalhe.naturezaFinanceira ? [{ rot: rotuloNat(detalhe.naturezaFinanceira), det: null, valor: vo, auto: false }] : []),
              ...(vJuros > 0 ? [{ rot: rotSis(buscaChave("juros-pagos"), "Juros pagos"), det: "juros da baixa", valor: vJuros, auto: true }] : []),
              ...(vMulta > 0 ? [{ rot: rotSis(buscaChave("multa-paga"), "Multas pagas"), det: "multa da baixa", valor: vMulta, auto: true }] : []),
              ...(vTaxa > 0 ? [{ rot: rotSis(natTaxaSel, taxaEhDesconto ? "Descontos obtidos" : "Taxa retida"), det: taxaEhDesconto ? "desconto da baixa" : "taxa/tarifa retida", valor: vTaxa, auto: true }] : []),
            ];
            if (linhas.length === 0) return [];
            return [{
              label: linhas.length > 1 ? "Classificação" : "Natureza", full: true,
              valor: (
                <div className="space-y-0.5">
                  {linhas.map((l, i) => (
                    <div key={i} className="flex items-baseline justify-between gap-3">
                      <span className={cn("min-w-0 truncate", l.auto && "text-muted-foreground")}>
                        {l.rot}
                        {l.det ? <span className="text-muted-foreground"> · {l.det}</span> : null}
                      </span>
                      <span className={cn("shrink-0 font-medium tabular-nums", l.auto && "text-muted-foreground")}>{formatBRL(l.valor)}</span>
                    </div>
                  ))}
                </div>
              ),
            }];
          })(),
          // PAGAMENTO em linhas (como foi pago): data · forma · conta — valor.
          ...(detalhe.lancamentos && detalhe.lancamentos.length > 0
            ? [{
                label: "Pagamento", full: true,
                valor: (
                  <div className="space-y-1">
                    {detalhe.lancamentos.map((l) => {
                      const forma = l.descricao?.match(/\(([^)]+)\)\s*$/)?.[1] ?? null;
                      return (
                        <div key={l.id} className="flex items-center gap-3 rounded-md bg-muted px-2.5 py-1.5 text-sm">
                          <span className="text-muted-foreground whitespace-nowrap">
                            {l.dataLancamento ? formatDate(l.dataLancamento) : "—"}{forma ? ` · ${forma}` : ""}
                          </span>
                          <span className="flex-1 truncate">{l.contaBancaria?.nome ?? "—"}</span>
                          <span className="font-medium tabular-nums">{formatBRL(decimalToNumber(l.valor))}</span>
                        </div>
                      );
                    })}
                  </div>
                ),
              }]
            : (contas.length ? [{ label: "Conta", valor: contas.map((c) => c.nome).join(" + ") }] : [])),
          // ── Origem ───────────────────────────────────────────────────────
          // Compra: UM link "Compra PC-0430" (+ NF) — abre a aba Pagamentos.
          { label: "Origem", valor: org.ref
            ? <OrigemCompraRef o={org} onOpen={(href) => { setDetalhe(null); router.push(href); }} />
            : org.label },
          ...(detalhe.observacoes ? [{ label: "Observações", valor: detalhe.observacoes, full: true }] : []),
        ];
        const podeEstornar = detalhe.status === "PAGA" || detalhe.status === "PARCIAL";
        const acoes: TituloAcao[] = [
          ...(podePagar ? [{ label: "Pagar", tone: "primary" as const, icon: <Wallet className="w-4 h-4" />, onClick: () => abrir(detalhe) }] : []),
          ...(podeEstornar ? [{ label: "Reabrir", tone: "danger" as const, icon: <RotateCcw className="w-4 h-4" />, onClick: () => { const r = detalhe; setDetalhe(null); estornar(r); } }] : []),
          ...(podeVincularDe(detalhe) && !detalhe.conferencia
            ? [{ label: "Vincular a compra", icon: <Link2 className="w-4 h-4" />, onClick: () => { const r = detalhe; setDetalhe(null); setVincular(r); } }]
            : []),
          ...(isAdmin ? [{ label: "Editar", icon: <Pencil className="w-4 h-4" />, onClick: () => { const r = detalhe; setDetalhe(null); setEditar(r); } }] : []),
        ];
        // Popup fora da tela de CP: "Abrir em aba" leva ao título no Contas a Pagar.
        const abrirEmAba: TituloAcao[] = soDetalhe?.onAbrirEmAba
          ? [{ label: "Abrir em aba", tone: "outline", icon: <ExternalLink className="w-4 h-4" />, onClick: soDetalhe.onAbrirEmAba }]
          : [];
        // Modo grupo: título de outra empresa → toda ação pede a troca de empresa.
        const acoesGuardadas = acoes.map((a) => ({ ...a, onClick: comGuardaEmpresa(detalhe, a.onClick) }));
        return (
          <TituloDetalhesDialog
            open={!!detalhe}
            onOpenChange={(o) => !o && setDetalhe(null)}
            numero={detalhe.numero}
            status={detalhe.status}
            campos={campos}
            acoes={[...abrirEmAba, ...acoesGuardadas]}
            anexosApiBase={`/api/contas-pagar/${detalhe.id}/anexos`}
            criadoPor={detalhe.criadoPor}
            atualizadoPor={detalhe.atualizadoPor}
          />
        );
      })()}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Registrar Pagamento</DialogTitle>
            {selected && <p className="text-sm text-muted-foreground">{selected.numero}{selected.fornecedor ? ` · ${selected.fornecedor.razaoSocial}` : ""} — Saldo: {formatBRL(decimalToNumber(selected.valorOriginal) - decimalToNumber(selected.valorPago))}</p>}
          </DialogHeader>
          {/* Classificação de origem (somente leitura) — o financeiro vê, não edita. */}
          {selected && (() => { const o = tesEcentroDoTitulo(selected); const org = origemPagar(selected); return (
            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs grid grid-cols-3 gap-2">
              <div><span className="block text-[10px] uppercase tracking-wide text-muted-foreground/70">Origem</span><span className="text-foreground">{org.label}{org.ref ? ` · ${org.ref}` : ""}</span></div>
              <div><span className="block text-[10px] uppercase tracking-wide text-muted-foreground/70">TES</span><span className="text-foreground">{o.tes}</span></div>
              <div><span className="block text-[10px] uppercase tracking-wide text-muted-foreground/70">Centro de custo</span><span className="text-foreground">{o.centro}</span></div>
            </div>
          ); })()}
          {selected && (
            <PagamentoTituloForm
              key={selected.id}
              valorVazio={abrirParcial}
              titulo={{
                id: selected.id,
                numero: selected.numero,
                valorOriginal: decimalToNumber(selected.valorOriginal),
                valorPago: decimalToNumber(selected.valorPago),
                formaPagamentoPrevista: selected.formaPagamentoPrevista ?? null,
                naturezas: (selected.naturezas ?? []).map((n) => ({ naturezaFinanceiraId: n.naturezaFinanceiraId, detalhamento: n.detalhamento, valor: decimalToNumber(n.valor) })),
                naturezaFinanceiraId: selected.naturezaFinanceiraId ?? null,
                centroCustoId: selected.centroCustoId ?? null,
              }}
              formas={formas}
              contas={contasBanco}
              naturezas={naturezasOpts}
              onNaturezaCriada={(n) => setNaturezasOpts((prev) => [...prev, n])}
              centros={centros}
              taxaNaturezas={taxaNaturezas}
              descontoNatureza={descontoNatureza}
              onPago={() => { setSelected(null); atualizar(); }}
              onCancelar={() => setSelected(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Pagamento em lote dos títulos selecionados. */}
      {loteAberto && (
        <PagamentoLoteDialog
          titulos={titulosLote}
          formas={formas}
          contas={contasBanco}
          onClose={() => setLoteAberto(false)}
          onConcluido={() => { setSelIds([]); atualizar(); }}
        />
      )}

      {/* Edição do título em pop-up (mesma tela). Título AVULSO (sem material/folha)
          pode editar o centro de custo; título de material não. */}
      <EditarTituloDialog
        tipo="pagar"
        titulo={editar ? { ...editar, fornecedorId: editar.fornecedor?.id ?? null } : null}
        permiteCentro={!!editar && !editar.pedidoCompra && !editar.folhaId}
        origemInfo={editar ? (() => {
          const o = tesEcentroDoTitulo(editar);
          const org = origemPagar(editar);
          return { origem: `${org.label}${org.ref ? ` · ${org.ref}` : ""}`, tes: o.tes, centro: o.centro };
        })() : null}
        lancamentosPagamento={(editar?.lancamentos ?? []).map((l) => ({
          id: l.id, valor: decimalToNumber(l.valor), dataLancamento: l.dataLancamento,
          descricao: l.descricao, contaBancariaId: l.contaBancaria?.id ?? null, contaNome: l.contaBancaria?.nome ?? null,
        }))}
        onOpenChange={(o) => !o && setEditar(null)}
        onSaved={() => atualizar()}
      />

      {/* Vincular título manual à entrada de uma compra. */}
      {vincular && (
        <VincularDeDialog
          titulo={vincular}
          onClose={() => setVincular(null)}
          onVinculado={() => { setVincular(null); atualizar(); }}
        />
      )}
    </>
  );
}

// ── Modal: vincular título manual a uma compra (entrada) ─────────────────────
// Lista entradas concluídas SEM título (rota candidatas-cp), pré-filtradas pelo
// fornecedor do título; valor divergente é aviso, não bloqueio — a validação
// dura (empresa, fornecedor, duplicidade) fica no servidor.
type DeCandidata = {
  id: string; numero: string; numeroNF: string | null; dtEmissao: string | null;
  status: string; fornecedor: { id: string; razaoSocial: string; nomeFantasia: string | null } | null;
  pedido: string | null; numeroCompra: string | null; valor: number;
};

function VincularDeDialog({ titulo, onClose, onVinculado }: {
  titulo: ContaRow; onClose: () => void; onVinculado: () => void;
}) {
  const [busca, setBusca] = useState("");
  const [rows, setRows] = useState<DeCandidata[] | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const saldoTitulo = decimalToNumber(titulo.valorOriginal);

  useEffect(() => {
    let vivo = true;
    const params = new URLSearchParams();
    if (titulo.fornecedor?.id) params.set("fornecedorId", titulo.fornecedor.id);
    if (busca.trim()) params.set("search", busca.trim());
    const t = setTimeout(() => {
      fetch(`/api/suprimentos/conferencias/candidatas-cp?${params.toString()}`)
        .then((r) => r.json())
        .then((j) => { if (vivo) setRows(j.data ?? []); })
        .catch(() => { if (vivo) setRows([]); });
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [busca, titulo.fornecedor?.id]);

  async function vincular(de: DeCandidata) {
    setSalvando(de.id); setErro(null);
    const res = await fetch(`/api/contas-pagar/${titulo.id}/vincular-de`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conferenciaId: de.id }),
    });
    if (!res.ok) { setErro((await res.json()).error ?? "Erro ao vincular"); setSalvando(null); return; }
    onVinculado();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-info" /> Vincular {titulo.numero} a uma compra (entrada)
          </DialogTitle>
        </DialogHeader>
        <p className="text-xs text-muted-foreground -mt-2">
          Compras com entrada concluída e sem título vinculado{titulo.fornecedor ? <> do fornecedor <b>{titulo.fornecedor.razaoSocial}</b></> : null}.
          Ao vincular, a provisão contábil do título passa a ser a entrada da compra (sem crédito em dobro ao fornecedor).
        </p>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Buscar por número da compra, NF ou fornecedor…" value={busca} onChange={(e) => setBusca(e.target.value)} className="pl-9" />
        </div>
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <div className="max-h-80 overflow-y-auto rounded-lg border border-border divide-y divide-border">
          {rows === null ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma compra com entrada sem título encontrada.</p>
          ) : rows.map((de) => {
            const difere = Math.abs(de.valor - saldoTitulo) > 0.005;
            return (
              <button
                key={de.id}
                type="button"
                disabled={salvando !== null}
                onClick={() => vincular(de)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-muted transition-colors disabled:opacity-60"
              >
                <span className="shrink-0 w-28 text-xs">
                  <span className="block text-[10px] text-muted-foreground">Compra</span>
                  <span className="block font-mono text-info">{de.numeroCompra ?? de.pedido ?? de.numero}</span>
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm truncate">{de.fornecedor?.nomeFantasia || de.fornecedor?.razaoSocial || "—"}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {de.numeroNF ? `NF ${de.numeroNF} · ` : ""}{de.dtEmissao ? formatDate(de.dtEmissao) : "—"}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-medium tabular-nums">{formatBRL(de.valor)}</span>
                  {difere && (
                    <span className="block text-[10px] font-medium text-amber-600 dark:text-amber-400">difere do título ({formatBRL(saldoTitulo)})</span>
                  )}
                </span>
                {salvando === de.id && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Referência de origem "Compra PC-0430" (+ selo antecipado + NF) — clicável
// quando há link. Usada na coluna Origem e no detalhe do título.
function OrigemCompraRef({ o, onOpen, compact }: { o: OrigemPagar; onOpen: (href: string) => void; compact?: boolean }) {
  const conteudo = (
    <>
      {!compact && o.href && <ExternalLink className="w-3.5 h-3.5" />}
      {/* O nº PC-xxxx já diz que é compra — o rótulo só aparece sem número. */}
      {o.ref ? <span className="font-mono">{o.ref}</span> : <span className={compact ? undefined : "font-medium"}>{o.label}</span>}
    </>
  );
  return (
    <span className={cn("inline-flex items-center gap-1.5", compact && "text-xs")}>
      {o.href ? (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpen(o.href!); }}
          className="inline-flex items-center gap-1 text-info hover:underline"
          title={o.label === "Compra" ? "Abrir a compra (aba Pagamentos)" : `Abrir ${o.label.toLowerCase()} ${o.ref ?? ""}`.trim()}
        >
          {conteudo}
        </button>
      ) : (
        <span className="inline-flex items-center gap-1 text-muted-foreground">{conteudo}</span>
      )}
      {o.antecipado && (
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground" title="Pagamento antecipado">antecipado</span>
      )}
      {o.nf && <span className="text-muted-foreground">· NF {o.nf}</span>}
    </span>
  );
}
