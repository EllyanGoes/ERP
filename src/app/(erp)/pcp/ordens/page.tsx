"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import { useTabTitle } from "@/lib/tabs-context";
import { useSession } from "@/lib/session-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Plus, RefreshCw, Factory, CheckCircle2, Workflow, Loader2, X, Boxes, PackageCheck, Printer, Pencil, CalendarDays, LayoutGrid, List, Trash2, Calculator, MapPin, Search, Columns3, CircleDashed } from "lucide-react";
import ChaoView from "@/components/pcp/chao/ChaoView";
import Dica from "@/components/shared/Dica";
import FiltroPeriodo, { type DateRange } from "@/components/shared/FiltroPeriodo";
import { useFilterBar, FilterBarToggle, FilterBarChips, CHIP_TRIGGER, type FiltroChip } from "@/components/shared/FilterBar";
import { corArea, iconeArea } from "@/lib/pcp/area-visual";

type FluxoOpt = { id: string; nome: string; versaoAtivaId: string | null };
type Area = { nodeId: string; sequencia: number; nome: string; centroTrabalho: string | null; estadoSaida: string | null; fromEstado: string | null; isPrimeira: boolean; produtoSaidaId: string | null; produtos: Produto[] };
type Unidade = { id: string; sigla: string; isPrincipal?: boolean; fator?: number };
type Produto = { id: string; codigo: string; descricao: string; unidades: Unidade[] };
type LinhaOP = { itemId: string; quantidade: string; unidadeId: string };
type NovoOP = { linhas: LinhaOP[]; inicio: string; fim: string; responsavelId: string; equipeIds?: string[]; observacao: string; planoTransporte?: CargaVagaoRow[] | null; editId?: string | null; editNumero?: string; editCriadoPor?: string | null; editResponsavelNome?: string | null; editConcluida?: boolean;
  // Correção do APONTAMENTO (aba "Apontamento" da edição de OP concluída): real na
  // unidade da linha e perda em peças, por produto — reapontados após o estorno.
  apReais?: Record<string, string>; apPerdas?: Record<string, string>; apVagoes?: string; apVagonetas?: string;
  apPaletes?: Record<string, string>; apPcPlt?: Record<string, string> };
type ProdutoOP = { itemId: string; codigo: string; descricao: string; planejada: string | number; real: string | number | null; perda?: string | number | null; unidade: string | null; unidadeId: string | null; pecasPorUnidade?: number; pecasPorPalete?: number | null };
type BoardOP = { id: string; numero: string; status: string; dia?: string; areaNome?: string; areaNodeId?: string; quantidade: string | number; unidade: string | null; produto: string | null; produtoCodigo: string | null; etapaStatus: string; vagoes?: number | null; vagonetas?: number | null; responsavel: string | null; responsavelColaboradorId: string | null; equipe?: { id: string; nome: string }[]; criadoPor: string | null; observacao: string | null; planoTransporte?: PlanoVagaoSalvo[] | null; inicioPrevisto: string | null; fimPrevisto: string | null; produtos: ProdutoOP[] };
// Plano de transporte como sai do banco (números) — vira CargaVagaoRow (strings) na edição.
type PlanoVagaoSalvo = { veiculo: "VAGAO" | "VAGONETA"; nVagoes: number; cargas: { itemId: string; pecas: number }[] };
// Linha do popup de AJUSTE de saldo (inventário): saldo TOTAL do sistema em peças-base
// e a contagem física. No WIP a contagem vem das LINHAS DE VAGÃO (cheio/meiado, como a
// calculadora de perda) + `pecas` avulsas por produto; no ACABADO é `veiculos` (nº de
// paletes) + `pecas` avulsas.
type AjusteLinha = { produtoItemId: string; descricao: string; saldoSistema: number; pecasPorPalete: number | null; veiculos: string; pecas: string };
type AjusteWip = { estado: string; linhas: AjusteLinha[] | null; rows: CargaVagaoRow[]; data: string; obs: string };
type EstoqueLinha = { itemId: string | null; produtoItemId?: string | null; pecasPorPalete?: number | null; descricao: string; unidade: string | null; saldoTotal: number; locais: { localNome: string; saldo: number }[] };
type ConsumoLinha = { itemId: string | null; descricao: string; unidade: string | null; consumo: number; gerenciavel: boolean; saldo: number | null; local?: string | null; suficiente: boolean;
  // Unidade em que o chão aponta o consumo (ex.: CONCHADA) — fator alt→base.
  unidadeConsumo?: { unidadeId: string; sigla: string; fator: number } | null };
// Linha da calculadora de perda: nº de vagões/vagonetas e a carga (peças) por produto
// daquele tipo de vagão. Cheio = 1 produto; meiado = 2+ produtos.
type CargaVagaoRow = { veiculo: "VAGAO" | "VAGONETA"; nVagoes: string; cargas: { itemId: string; pecas: string }[] };

const ESTADO_LABEL: Record<string, string> = { UMIDO: "úmido", SECO: "seco", QUEIMADO: "queimado", ACABADO: "acabado" };
// Unidade padrão de um produto na OP: no Embalar (saída ACABADO) o padrão é o
// PALETE (PLT); nas demais etapas, a 1ª unidade (principal). Cai p/ a 1ª se não houver PLT.
function unidadePadrao(area: Area | null | undefined, prod: Produto | undefined): string {
  if (!prod) return "";
  if (area?.estadoSaida === "ACABADO") {
    const plt = prod.unidades.find((u) => u.sigla.toUpperCase() === "PLT");
    if (plt) return plt.id;
  }
  return prod.unidades[0]?.id ?? "";
}
const ETAPA_STATUS: Record<string, string> = { PENDENTE: "bg-muted text-muted-foreground", EM_EXECUCAO: "bg-warning/15 text-warning", CONCLUIDA: "bg-success/15 text-success" };
const hoje = () => new Date().toISOString().slice(0, 10);
// Quantidade da linha p/ EXIBIÇÃO: em unidade física (PLT etc., fator > 1) o
// número arredonda PARA CIMA — palete parcial conta como palete.
const fmtQtdLinha = (p: ProdutoOP) => {
  const v = Number(p.planejada) || 0;
  return (p.pecasPorUnidade ?? 1) > 1 ? Math.ceil(v).toLocaleString("pt-BR") : fmtQtd(v);
};
// ISO → valor de <input type="datetime-local"> em hora local ("YYYY-MM-DDTHH:mm").
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); if (isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
// <input datetime-local> ("YYYY-MM-DDTHH:mm", sem fuso) → ISO ABSOLUTO (com Z).
// new Date(local) interpreta na hora do NAVEGADOR (a do usuário); .toISOString()
// fixa o instante UTC correto — sem isso o servidor (UTC) parseava como UTC e a
// hora "andava" o offset ao reler.
const localInputToIso = (v: string): string | null => {
  if (!v?.trim()) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
};
// Quantidades digitadas são pt-BR: "." é MILHAR e "," é DECIMAL ("1.740" → 1740;
// "19,5" → 19.5). Number() cru lia "5.354" como 5,354 e rejeitava vírgula — foi o
// que gerou apontamentos milhares de vezes maiores no Embalar.
const numBR = (v: string | number | null | undefined): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (v == null || !String(v).trim()) return 0;
  const n = Number(String(v).trim().replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
// Número → string de input pt-BR (vírgula decimal, SEM ponto de milhar — inequívoco).
const fmtQtd = (v: string | number | null | undefined): string => {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3, useGrouping: false });
};

export default function OrdensBoardPage() {
  useTabTitle("Fluxo de Produção");
  const router = useRouter();
  const { user } = useSession();

  const [fluxos, setFluxos] = useState<FluxoOpt[]>([]);
  // Filtros persistidos por usuário: sobrevivem à troca de aba do app (o
  // componente remonta) e à volta na sessão seguinte.
  const [fluxoId, setFluxoId] = usePersistedState("pcp-fluxo-id", "");
  const [areas, setAreas] = useState<Area[]>([]);
  const [areaNodeId, setAreaNodeId] = usePersistedState("pcp-area-node", "");
  // PERÍODO (igual ao do relatório): 1º clique = início, 2º = fim; vazio = HOJE.
  // Abre em hoje a cada sessão, mas sobrevive à remontagem dentro da MESMA sessão
  // (sessionStorage) — apontar uma OP / trocar de aba não volta o filtro.
  const [periodo, setPeriodoState] = useState<DateRange>(() => {
    if (typeof window !== "undefined") {
      try {
        const v = window.sessionStorage.getItem("pcp-periodo");
        if (v) return JSON.parse(v) as DateRange;
      } catch { /* ignore */ }
    }
    return { from: "", to: "" };
  });
  const setPeriodo = useCallback((r: DateRange) => {
    setPeriodoState(r);
    try { window.sessionStorage.setItem("pcp-periodo", JSON.stringify(r)); } catch { /* ignore */ }
  }, []);
  // Janela efetiva do BOARD (vazio = hoje). A lista sem período mostra tudo.
  const data = periodo.from || hoje();
  const dataFim = periodo.to || periodo.from || hoje();
  const [ops, setOps] = useState<BoardOP[]>([]);
  // Visão: board (kanban do dia) × lista (OPs da área agrupadas por dia, no mês).
  const [vista, setVista] = usePersistedState<"board" | "lista" | "fluxo">("pcp-vista", "board");
  // Busca de OPs (número, produto, responsável, observação) — filtra board e lista.
  const [busca, setBusca] = useState("");
  const filtrarOps = useCallback((list: BoardOP[]): BoardOP[] => {
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const q = norm(busca.trim());
    if (!q) return list;
    return list.filter((o) =>
      norm([o.numero, o.produto, o.produtoCodigo, o.responsavel, o.observacao, o.criadoPor,
        ...o.produtos.flatMap((p) => [p.codigo, p.descricao])].filter(Boolean).join(" ")).includes(q));
  }, [busca]);
  const [soAbertas, setSoAbertas] = usePersistedState("pcp-so-abertas", false);
  // Barra de filtros padrão (shared/FilterBar): funil na toolbar + linha de chips.
  const filterBar = useFilterBar("pcp:ordens:filtros", ["periodo", "soAbertas"]);
  // Lista: segundo agrupamento (dentro do dia) por área, na ordem do fluxo.
  const [agruparArea, setAgruparArea] = usePersistedState("pcp-lista-agrupar-area", false);
  // Lista: agrupar por data (cabeçalho por dia) OU lista corrida com a data em coluna.
  const [agruparData, setAgruparData] = usePersistedState("pcp-lista-agrupar-data", true);
  const [opsLista, setOpsLista] = useState<BoardOP[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [materiais, setMateriais] = useState<EstoqueLinha[] | null>(null);
  const [entradaWip, setEntradaWip] = useState<EstoqueLinha[] | null>(null);
  const [saidaEstoque, setSaidaEstoque] = useState<EstoqueLinha[] | null>(null);
  const [contagem, setContagem] = useState<Record<string, { abertas: number; concluidas: number }>>({});
  const [loading, setLoading] = useState(true);
  const [carregandoOps, setCarregandoOps] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Nova OP
  const [novo, setNovo] = useState<NovoOP | null>(null);
  const [criando, setCriando] = useState(false);
  const [colaboradores, setColaboradores] = useState<{ id: string; nome: string; areasOperacao: string[] }[]>([]);
  const [consumo, setConsumo] = useState<ConsumoLinha[] | null>(null);
  const [carregandoConsumo, setCarregandoConsumo] = useState(false);
  // Ajuste de saldo de WIP (inventário): contagem física por estado → POST ajuste-wip.
  const [ajuste, setAjuste] = useState<AjusteWip | null>(null);
  const [salvandoAjuste, setSalvandoAjuste] = useState(false);
  // Popup "Ajuste": visão geral dos saldos de produção (WIPs + acabado) do fluxo,
  // com o ajuste de saldo (inventário) por estado.
  const [saldoPopup, setSaldoPopup] = useState(false);
  const [saldosWip, setSaldosWip] = useState<Record<string, EstoqueLinha[] | null>>({});
  const ESTADOS_POPUP = ["UMIDO", "SECO", "QUEIMADO", "ACABADO"] as const;
  function abrirSaldoPopup() {
    setSaldoPopup(true);
    setSaldosWip({ UMIDO: null, SECO: null, QUEIMADO: null, ACABADO: null });
    for (const est of ESTADOS_POPUP) {
      fetch(`/api/pcp/ordens/area/estoque-estado?fluxoId=${fluxoId}&estado=${est}`)
        .then((r) => r.json())
        .then((j) => setSaldosWip((s) => ({ ...s, [est]: j.data ?? [] })))
        .catch(() => setSaldosWip((s) => ({ ...s, [est]: [] })));
    }
  }
  // Abre o popup de AJUSTE (inventário) de um estado: carrega os produtos do fluxo
  // com o saldo do sistema (peças-base) — o saldo TOTAL do item (todos os locais),
  // igual ao card do board; a diferença da contagem é aplicada no local do estado
  // (PEP no WIP, Estoque de Produto Acabado no acabado). No WIP a contagem é por
  // LINHAS DE VAGÃO (cheio/meiado, como a calculadora de perda): abre com uma linha
  // "cheia" por produto com a capacidade do cadastro.
  function abrirAjuste(estado: string) {
    setAjuste({ estado, linhas: null, rows: [], data: hoje(), obs: "" });
    setErro(null);
    fetch(`/api/pcp/ordens/area/estoque-estado?fluxoId=${fluxoId}&estado=${estado}`)
      .then((r) => r.json())
      .then((j) => setAjuste((a) => {
        if (!a || a.estado !== estado) return a;
        const linhas = ((j.data ?? []) as EstoqueLinha[])
          .filter((m) => m.produtoItemId)
          .map((m) => ({
            produtoItemId: m.produtoItemId!, descricao: m.descricao, saldoSistema: m.saldoTotal,
            pecasPorPalete: m.pecasPorPalete ?? null, veiculos: "", pecas: "",
          }));
        const veiculo = VEICULO_POR_ESTADO[estado] ?? "VAGAO";
        const rows: CargaVagaoRow[] = estado === "ACABADO" ? [] : linhas.map((l) => ({
          veiculo, nVagoes: "", cargas: [{ itemId: l.produtoItemId, pecas: String(capacidades[l.produtoItemId]?.[veiculo] ?? "") }],
        }));
        return { ...a, linhas, rows: rows.length ? rows : a.rows };
      }))
      .catch(() => setAjuste((a) => a && a.estado === estado ? { ...a, linhas: [] } : a));
  }
  // Peças/palete do acabado (é assim que o pátio conta o PA; o WIP conta por vagões).
  const capAjuste = (l: AjusteLinha, estado: string): number =>
    estado === "ACABADO" ? (l.pecasPorPalete ?? 0) : (capacidades[l.produtoItemId]?.[VEICULO_POR_ESTADO[estado]] ?? 0);
  // Contado nas linhas de vagão, por produto (WIP; vazio no acabado).
  const contadoAjusteRows = (a: AjusteWip): Record<string, number> =>
    a.estado === "ACABADO" ? {} : descarregadoPorProduto(a.rows);
  // Físico (peças-base) de uma linha: ACABADO = nº paletes × pç/palete + avulsas;
  // WIP = soma das linhas de vagão do produto + avulsas.
  const fisicoAjuste = (l: AjusteLinha, a: AjusteWip, cont: Record<string, number>): number =>
    a.estado === "ACABADO"
      ? Math.round(numBR(l.veiculos) * capAjuste(l, a.estado) + numBR(l.pecas))
      : Math.round((cont[l.produtoItemId] ?? 0) + numBR(l.pecas));
  // Linha entra no ajuste se foi contada: apareceu nos vagões OU tem paletes/avulsas
  // digitados (avulsas "0" zera explicitamente).
  const linhaContada = (l: AjusteLinha, cont: Record<string, number>) =>
    (cont[l.produtoItemId] ?? 0) > 0 || l.veiculos.trim() !== "" || l.pecas.trim() !== "";

  // Apontar
  const [apontar, setApontar] = useState<BoardOP | null>(null);
  const [apForm, setApForm] = useState<{ reais: Record<string, string>; perdas: Record<string, string>; paletes: Record<string, string>; pcPlt: Record<string, string>; consumos: Record<string, string>; perda: string; biomassa: string; vagoes: string; vagonetas: string }>({ reais: {}, perdas: {}, paletes: {}, pcPlt: {}, consumos: {}, perda: "", biomassa: "", vagoes: "", vagonetas: "" });
  // Vagões/vagonetas do plano de transporte salvo — default do apontamento (o gráfico
  // do relatório mostra vagões descarregados; sem isso, quem não usa a calculadora
  // de perda apontava com vagões vazios e o dia saía com 0 vagões).
  const vagoesDoPlano = (o: BoardOP, veiculo: "VAGAO" | "VAGONETA"): string => {
    const s = (o.planoTransporte ?? []).filter((r) => r.veiculo === veiculo).reduce((acc, r) => acc + (Number(r.nVagoes) || 0), 0);
    return s > 0 ? String(s) : "";
  };
  // Abre o modal de apontar com o form pré-preenchido (real = planejado; vagões do plano).
  function abrirApontar(o: BoardOP) {
    // Perda obrigatória travava a Preparação/Mistura: nessas áreas SEM estado de
    // WIP (produzem em lote, sem vagão/descarregamento) não existe perda a
    // calcular — pré-preenche 0 (editável) e o botão Apontar já nasce habilitado.
    // No Embalar e demais áreas com WIP a exigência continua (incidente PLT).
    const areaDaOp = (o.areaNodeId ? areas.find((a) => a.nodeId === o.areaNodeId) : null) ?? area;
    const perdaZerada = areaDaOp ? !areaDaOp.estadoSaida : false;
    setApontar(o);
    setApForm({
      reais: Object.fromEntries(o.produtos.map((p) => [p.itemId, Number(p.planejada) ? fmtQtd(p.planejada) : ""])),
      perdas: perdaZerada ? Object.fromEntries(o.produtos.map((p) => [p.itemId, "0"])) : {},
      paletes: {}, consumos: {},
      pcPlt: Object.fromEntries(o.produtos.map((p) => [p.itemId, p.pecasPorPalete ? String(p.pecasPorPalete) : ""])),
      perda: "", biomassa: "",
      vagoes: vagoesDoPlano(o, "VAGAO"), vagonetas: vagoesDoPlano(o, "VAGONETA"),
    });
    setErro(null);
  }
  // Aba do dialog de EDIÇÃO de OP concluída: dados do planejado × correção do apontamento.
  const [abaEd, setAbaEd] = useState<"plan" | "apont">("plan");
  // Busca do seletor de equipe (limpa ao abrir/fechar o dialog).
  const [buscaEquipe, setBuscaEquipe] = useState("");
  const novoAberto = novo != null;
  useEffect(() => { setBuscaEquipe(""); }, [novoAberto]);

  // Apontamento POR PALETE: nº de paletes × pç/palete → quantidade real na
  // unidade da linha (÷ pecasPorUnidade; linha em PLT vira nº de paletes puro).
  function aplicarPorPalete(pr: ProdutoOP, paletesStr: string, pcPltStr: string) {
    setApForm((f) => {
      const next = { ...f, paletes: { ...f.paletes, [pr.itemId]: paletesStr }, pcPlt: { ...f.pcPlt, [pr.itemId]: pcPltStr } };
      const paletes = numBR(paletesStr);
      const pcPlt = numBR(pcPltStr);
      if (paletes > 0 && pcPlt > 0) {
        const totalPecas = paletes * pcPlt;
        const real = Math.round((totalPecas / (pr.pecasPorUnidade && pr.pecasPorUnidade > 0 ? pr.pecasPorUnidade : 1)) * 1000) / 1000;
        next.reais = { ...f.reais, [pr.itemId]: fmtQtd(real) };
      }
      return next;
    });
  }
  // Calculadora de perda (Embalar): linhas de vagão descarregado → descarregado por produto.
  const [calcPerda, setCalcPerda] = useState<{ rows: CargaVagaoRow[] } | null>(null);
  // Planejamento por transporte (Nova OP): mesma calculadora de vagões, mas o total
  // por produto alimenta a quantidade planejada da OP (em vez da perda).
  const [calcPlan, setCalcPlan] = useState<{ rows: CargaVagaoRow[] } | null>(null);
  // Capacidades cadastradas (peças/veículo por produto), de cargas-movimentação.
  const [capacidades, setCapacidades] = useState<Record<string, { VAGONETA?: number; VAGAO?: number }>>({});

  // ESC fecha o pop-up aberto (o de cima primeiro). Modais com formulário em
  // andamento (algo digitado/alterado) pedem confirmação antes de descartar.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (calcPerda) { setCalcPerda(null); return; }
      if (calcPlan) { setCalcPlan(null); return; }
      if (ajuste) {
        const preenchido = (ajuste.linhas ?? []).some((l) => l.veiculos.trim() !== "" || l.pecas.trim() !== "")
          || ajuste.rows.some((r) => r.nVagoes.trim() !== "")
          || ajuste.obs.trim() !== "";
        if (!preenchido || confirm("Fechar o ajuste sem salvar? A contagem será perdida.")) setAjuste(null);
        return;
      }
      if (apontar) {
        const preenchido = Object.values(apForm.perdas).some((v) => String(v).trim() !== "")
          || Object.values(apForm.paletes).some((v) => String(v).trim() !== "")
          || apForm.biomassa.trim() !== "";
        if (!preenchido || confirm("Fechar o apontamento sem salvar? As alterações serão perdidas.")) setApontar(null);
        return;
      }
      if (novo) {
        const preenchido = novo.editId != null
          || novo.linhas.some((l) => String(l.quantidade).trim() !== "")
          || novo.observacao.trim() !== ""
          || (novo.equipeIds?.length ?? 0) > 0;
        if (!preenchido || confirm("Fechar sem salvar? As alterações serão perdidas.")) setNovo(null);
        return;
      }
      if (saldoPopup) { setSaldoPopup(false); return; }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [calcPerda, calcPlan, ajuste, saldoPopup, apontar, novo, apForm]);
  const [apBusy, setApBusy] = useState(false);
  const [consumoAp, setConsumoAp] = useState<ConsumoLinha[] | null>(null);
  const [carregandoConsumoAp, setCarregandoConsumoAp] = useState(false);

  const area = areas.find((a) => a.nodeId === areaNodeId) ?? null;
  // Área do APONTAMENTO em curso: na aba "Todas as áreas" a OP carrega o nodeId da
  // sua etapa — o modal usa o contexto certo SEM trocar de aba.
  const areaAp = (apontar?.areaNodeId ? areas.find((a) => a.nodeId === apontar.areaNodeId) : null) ?? area;
  // OPs do board com os filtros aplicados (busca + "só abertas").
  const opsBoard = filtrarOps(ops.filter((o) => !soAbertas || o.etapaStatus !== "CONCLUIDA"));
  const minSeq = areas.length ? Math.min(...areas.map((a) => a.sequencia)) : 0;
  // Responsáveis elegíveis na área: SÓ quem tem esta etapa nas Áreas de operação.
  // Sem a área marcada, o colaborador não aparece como responsável aqui.
  const colaboradoresDaArea = colaboradores.filter((c) => area != null && c.areasOperacao.includes(area.nome));

  // 1. Fluxos publicados
  useEffect(() => {
    fetch("/api/pcp/fluxos").then((r) => r.json()).then((j) => {
      const pub = (j.data ?? []).filter((f: FluxoOpt) => f.versaoAtivaId);
      setFluxos(pub);
      // Mantém o fluxo persistido se ainda existir; senão cai no primeiro.
      setFluxoId((prev) => (pub.some((f: FluxoOpt) => f.id === prev) ? prev : (pub[0]?.id ?? "")));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  // 2. Abas (áreas) + produtos do fluxo
  useEffect(() => {
    if (!fluxoId) { setAreas([]); return; }
    fetch(`/api/pcp/ordens/area/abas?fluxoId=${fluxoId}`).then((r) => r.json()).then((j) => {
      setAreas(j.areas ?? []);
      setAreaNodeId((prev) => prev === "TODAS" || (j.areas ?? []).some((a: Area) => a.nodeId === prev) ? prev : (j.areas?.[0]?.nodeId ?? ""));
    }).catch(() => { setAreas([]); });
  }, [fluxoId]);

  // 3. OPs da área no dia — ou de TODAS as áreas (uma coluna por etapa).
  const loadOps = useCallback(async () => {
    if (!fluxoId || !areaNodeId) { setOps([]); return; }
    setCarregandoOps(true);
    try {
      if (areaNodeId === "TODAS") {
        const partes = await Promise.all(areas.map(async (a) => {
          const r = await fetch(`/api/pcp/ordens/area/board?fluxoId=${fluxoId}&areaNodeId=${a.nodeId}&from=${data}&to=${dataFim}`);
          const j = await r.json();
          return ((j.data ?? []) as BoardOP[]).map((o) => ({ ...o, areaNome: a.centroTrabalho ?? a.nome, areaNodeId: a.nodeId }));
        }));
        setOps(partes.flat());
      } else {
        const r = await fetch(`/api/pcp/ordens/area/board?fluxoId=${fluxoId}&areaNodeId=${areaNodeId}&from=${data}&to=${dataFim}`);
        const j = await r.json();
        setOps(j.data ?? []);
      }
    } finally { setCarregandoOps(false); }
  }, [fluxoId, areaNodeId, data, dataFim, areas]);
  useEffect(() => { loadOps(); }, [loadOps]);

  // 3b. Visão em LISTA: OPs no MÊS do dia selecionado, agrupadas por dia. Escopo
  // "area" = só a aba atual; "todas" = todas as áreas do fluxo (marca a área em cada OP).
  const loadLista = useCallback(async () => {
    if (!fluxoId) { setOpsLista([]); return; }
    // Escopo segue a ABA (área ou "Todas as áreas"); a janela segue o PERÍODO
    // (vazio = hoje, igual ao board — o rótulo do filtro promete isso).
    const busca = async (nodeId: string, nome?: string): Promise<BoardOP[]> => {
      const r = await fetch(`/api/pcp/ordens/area/board?fluxoId=${fluxoId}&areaNodeId=${nodeId}&from=${data}&to=${dataFim}`);
      const j = await r.json();
      return (j.data ?? []).map((o: BoardOP) => ({ ...o, areaNome: nome, areaNodeId: nodeId }));
    };
    setCarregandoLista(true);
    try {
      if (areaNodeId === "TODAS") {
        const partes = await Promise.all(areas.map((a) => busca(a.nodeId, a.centroTrabalho ?? a.nome)));
        setOpsLista(partes.flat());
      } else {
        if (!areaNodeId) { setOpsLista([]); return; }
        setOpsLista(await busca(areaNodeId));
      }
    } finally { setCarregandoLista(false); }
  }, [fluxoId, areaNodeId, areas, periodo.from, data, dataFim]);
  useEffect(() => { if (vista === "lista") loadLista(); }, [vista, loadLista]);

  // Contagem de OPs por área (abertas/concluídas) no dia — exibida nas abas.
  useEffect(() => {
    if (!fluxoId) { setContagem({}); return; }
    fetch(`/api/pcp/ordens/area/contagem?fluxoId=${fluxoId}&data=${data}`)
      .then((r) => r.json()).then((j) => setContagem(j.data ?? {})).catch(() => setContagem({}));
  }, [fluxoId, data, ops]);

  // Estoque dos 3 cards (materiais de entrada · PEP de entrada · saída). Em callback
  // p/ recarregar em tempo real após apontar/excluir uma OP (o saldo muda na hora).
  const loadEstoque = useCallback(() => {
    // "TODAS as áreas": só as colunas de OP — sem cards de matéria-prima/PEP/PA.
    if (!fluxoId || !areaNodeId || areaNodeId === "TODAS") { setMateriais(null); setEntradaWip(null); setSaidaEstoque(null); return; }
    fetch(`/api/pcp/ordens/area/materiais?fluxoId=${fluxoId}&areaNodeId=${areaNodeId}`)
      .then((r) => r.json()).then((j) => setMateriais(j.data ?? [])).catch(() => setMateriais([]));
    const a = areas.find((x) => x.nodeId === areaNodeId) ?? null;
    if (!a) { setEntradaWip(null); setSaidaEstoque(null); return; }
    if (a.isPrimeira || !a.fromEstado) setEntradaWip([]);
    else {
      fetch(`/api/pcp/ordens/area/estoque-estado?fluxoId=${fluxoId}&estado=${a.fromEstado}`)
        .then((r) => r.json()).then((j) => setEntradaWip(j.data ?? [])).catch(() => setEntradaWip([]));
    }
    if (!a.estadoSaida) setSaidaEstoque([]);
    else {
      fetch(`/api/pcp/ordens/area/estoque-estado?fluxoId=${fluxoId}&estado=${a.estadoSaida}`)
        .then((r) => r.json()).then((j) => setSaidaEstoque(j.data ?? [])).catch(() => setSaidaEstoque([]));
    }
  }, [fluxoId, areaNodeId, areas]);
  useEffect(() => { setMateriais(null); setEntradaWip(null); setSaidaEstoque(null); loadEstoque(); }, [loadEstoque]);

  // Colaboradores (responsável pela OP)
  useEffect(() => {
    fetch("/api/empresa/colaboradores?daEmpresaAtiva=1&ativo=true")
      .then((r) => r.json())
      .then((j) => setColaboradores(Array.isArray(j) ? j.map((c: { id: string; nome: string; areasOperacao?: string[] }) => ({ id: c.id, nome: c.nome, areasOperacao: c.areasOperacao ?? [] })) : []))
      .catch(() => setColaboradores([]));
  }, []);

  // Consumo previsto do estoque conforme os produtos/quantidades/unidades da Nova OP (debounce).
  useEffect(() => {
    if (!novo || !fluxoId || !areaNodeId) { setConsumo(null); return; }
    const produtos = novo.linhas
      .filter((l) => l.itemId && numBR(l.quantidade) > 0)
      .map((l) => ({ itemId: l.itemId, quantidade: numBR(l.quantidade), unidadeId: l.unidadeId || null }));
    if (!produtos.length) { setConsumo(null); return; }
    setCarregandoConsumo(true);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch("/api/pcp/ordens/area/consumo-previsto", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fluxoId, areaNodeId, produtos }), signal: ctrl.signal,
      }).then((r) => r.json()).then((j) => setConsumo(j.data ?? [])).catch(() => {}).finally(() => setCarregandoConsumo(false));
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [novo, fluxoId, areaNodeId]);

  // Consumo previsto ao APONTAR — usa a quantidade REAL informada por produto
  // (padrão = planejado). Na aba "Todas as áreas", a área vem da própria OP.
  useEffect(() => {
    const nodeAp = apontar?.areaNodeId ?? (areaNodeId !== "TODAS" ? areaNodeId : "");
    if (!apontar || !fluxoId || !nodeAp) { setConsumoAp(null); return; }
    const produtos = apontar.produtos
      .map((p) => ({ itemId: p.itemId, quantidade: numBR(apForm.reais[p.itemId] ?? p.planejada), unidadeId: p.unidadeId }))
      .filter((p) => p.itemId && p.quantidade > 0);
    if (!produtos.length) { setConsumoAp(null); return; }
    setCarregandoConsumoAp(true);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch("/api/pcp/ordens/area/consumo-previsto", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fluxoId, areaNodeId: nodeAp, produtos }), signal: ctrl.signal,
      }).then((r) => r.json()).then((j) => setConsumoAp(j.data ?? [])).catch(() => {}).finally(() => setCarregandoConsumoAp(false));
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [apontar, apForm.reais, fluxoId, areaNodeId]);

  // Preparação/Mistura (etapas sem WIP): pré-preenche o CONSUMO REAL com o previsto,
  // na unidade de apontamento (CONCHADA quando cadastrada) — o operador ajusta se
  // consumiu mais ou menos. Não sobrescreve o que o operador já digitou.
  useEffect(() => {
    if (!apontar || !consumoAp || areaAp?.estadoSaida) return;
    setApForm((f) => {
      const consumos = { ...f.consumos };
      let mudou = false;
      for (const c of consumoAp) {
        if (!c.gerenciavel || !c.itemId || consumos[c.itemId] !== undefined) continue;
        const fator = c.unidadeConsumo?.fator ?? 1;
        consumos[c.itemId] = fmtQtd(Math.round((c.consumo / fator) * 1000) / 1000);
        mudou = true;
      }
      return mudou ? { ...f, consumos } : f;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumoAp, apontar, areaAp?.estadoSaida]);

  // Consumo previsto na ABA APONTAMENTO da edição de OP concluída (usa o real corrigido).
  useEffect(() => {
    if (apontar || !novo?.editConcluida || abaEd !== "apont" || !fluxoId || !areaNodeId) return;
    const produtos = novo.linhas
      .filter((l) => l.itemId)
      .map((l) => ({ itemId: l.itemId, quantidade: numBR(novo.apReais?.[l.itemId] ?? l.quantidade), unidadeId: l.unidadeId || null }))
      .filter((p) => p.quantidade > 0);
    if (!produtos.length) { setConsumoAp(null); return; }
    setCarregandoConsumoAp(true);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch("/api/pcp/ordens/area/consumo-previsto", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fluxoId, areaNodeId, produtos }), signal: ctrl.signal,
      }).then((r) => r.json()).then((j) => setConsumoAp(j.data ?? [])).catch(() => {}).finally(() => setCarregandoConsumoAp(false));
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [apontar, novo, abaEd, fluxoId, areaNodeId]);

  // Capacidades cadastradas (peças/veículo por produto) p/ a calculadora de perda.
  useEffect(() => {
    fetch("/api/pcp/cargas-movimentacao").then((r) => r.json()).then((j) => {
      const map: Record<string, { VAGONETA?: number; VAGAO?: number }> = {};
      for (const p of (j?.produtos ?? []) as { itemId: string; capacidades?: { VAGONETA?: number; VAGAO?: number } }[]) {
        if (p.itemId) map[p.itemId] = p.capacidades ?? {};
      }
      setCapacidades(map);
    }).catch(() => {});
  }, []);

  async function criarOp() {
    if (!novo) return;
    const linhas = novo.linhas.filter((l) => l.itemId && numBR(l.quantidade) > 0);
    if (!linhas.length) { setErro("Adicione ao menos um produto com quantidade > 0"); return; }
    // OP já apontada: salvar estorna o apontamento em cascata (estoque, custos,
    // contábil) e REAPONTA com os valores da aba Apontamento (real + perda).
    if (novo.editId && novo.editConcluida) {
      if (!confirm(`A ${novo.editNumero ?? "OP"} já foi APONTADA.\n\nSalvar a correção vai ESTORNAR o apontamento em cascata (movimentos de estoque, custos e lançamentos contábeis revertidos) e REAPONTAR com os valores da aba "Apontamento".\n\nContinuar?`)) return;
    }
    setCriando(true); setErro(null);
    const produtos = linhas.map((l) => ({ itemId: l.itemId, quantidade: numBR(l.quantidade), unidadeId: l.unidadeId || null }));
    try {
      const salvar = (permitirSaldoNegativo: boolean) =>
        novo.editId
          ? fetch(`/api/pcp/ordens/${novo.editId}`, {
              method: "PATCH", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                produtos,
                dataPrevistaInicio: localInputToIso(novo.inicio), dataPrevistaFim: localInputToIso(novo.fim),
                responsavelColaboradorId: novo.responsavelId || null, observacao: novo.observacao || null,
                equipeIds: novo.equipeIds ?? [],
                planoTransporte: novo.planoTransporte ?? null,
                permitirSaldoNegativo,
              }),
            })
          : fetch("/api/pcp/ordens/area", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                fluxoId, areaNodeId, data, produtos,
                dataPrevistaInicio: localInputToIso(novo.inicio) ?? undefined, dataPrevistaFim: localInputToIso(novo.fim) ?? undefined,
                responsavelColaboradorId: novo.responsavelId || undefined, observacao: novo.observacao || undefined,
                equipeIds: novo.equipeIds ?? [],
                planoTransporte: novo.planoTransporte ?? undefined,
              }),
            });
      let r = await salvar(false);
      let j = await r.json();
      // Estorno da edição deixaria saldo negativo (ex.: WIP já consumido adiante):
      // mostra os itens e deixa salvar mesmo assim — mesmo fluxo do apontamento.
      if (r.status === 422 && j?.codigo === "SALDO_NEGATIVO") {
        const linhasNeg = (j.negativos ?? []).map((ng: { descricao?: string | null; itemId: string; saldoAtual: number; saldoDepois: number }) =>
          `• ${ng.descricao ?? ng.itemId}: ${Number(ng.saldoAtual).toLocaleString("pt-BR")} → ${Number(ng.saldoDepois).toLocaleString("pt-BR")}`).join("\n");
        if (!confirm(`O estorno deixa estoque NEGATIVO:\n\n${linhasNeg}\n\nSalvar mesmo assim? (o saldo se ajusta por inventário depois)`)) { setCriando(false); return; }
        r = await salvar(true);
        j = await r.json();
      }
      if (!r.ok) throw new Error(j?.error ?? (novo.editId ? "Erro ao salvar OP" : "Erro ao criar OP"));
      // OP concluída: reaponta com os valores da aba "Apontamento" (real + perda por
      // produto; vagões preservados). Se falhar, a OP fica pendente p/ apontar na mão.
      if (novo.editId && novo.editConcluida) {
        const itens = linhas.map((l) => ({
          itemId: l.itemId,
          quantidadeReal: numBR(novo.apReais?.[l.itemId] ?? l.quantidade),
          qtdPerda: numBR(novo.apPerdas?.[l.itemId] ?? "0"),
        }));
        const reapontar = (permitirSaldoNegativo: boolean) =>
          fetch(`/api/pcp/ordens/${novo.editId}/concluir-area`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itens, vagoes: novo.apVagoes || undefined, vagonetas: novo.apVagonetas || undefined, permitirSaldoNegativo }),
          });
        let r2 = await reapontar(false);
        let j2 = await r2.json();
        if (r2.status === 422 && j2?.codigo === "SALDO_NEGATIVO") {
          const linhasNeg = (j2.negativos ?? []).map((ng: { descricao?: string | null; itemId: string; saldoAtual: number; saldoDepois: number }) =>
            `• ${ng.descricao ?? ng.itemId}: ${Number(ng.saldoAtual).toLocaleString("pt-BR")} → ${Number(ng.saldoDepois).toLocaleString("pt-BR")}`).join("\n");
          if (confirm(`O reapontamento deixa estoque NEGATIVO:\n\n${linhasNeg}\n\nApontar mesmo assim?`)) {
            r2 = await reapontar(true);
            j2 = await r2.json();
          }
        }
        if (!r2.ok) {
          setErro(`Correção salva e apontamento estornado, mas o REAPONTAMENTO falhou: ${j2?.error ?? "erro"}. A OP ficou pendente — aponte manualmente.`);
          await loadOps(); loadEstoque(); if (vista === "lista") await loadLista();
          return;
        }
      }
      setNovo(null);
      await loadOps();
      if (novo.editConcluida) loadEstoque(); // estorno/reapontamento mexem nos saldos dos cards
      if (vista === "lista") await loadLista();
    } catch (e) { setErro(e instanceof Error ? e.message : "Erro"); } finally { setCriando(false); }
  }

  // Abre o modal em modo edição, pré-preenchido com a OP do board.
  function abrirEdicao(o: BoardOP) {
    setNovo({
      editId: o.id, editNumero: o.numero,
      linhas: o.produtos.length
        ? o.produtos.map((p) => ({ itemId: p.itemId, quantidade: Number(p.planejada) ? fmtQtd(p.planejada) : "", unidadeId: p.unidadeId ?? "" }))
        : [{ itemId: area?.produtos[0]?.id ?? "", quantidade: "", unidadeId: unidadePadrao(area, area?.produtos[0]) }],
      inicio: toLocalInput(o.inicioPrevisto), fim: toLocalInput(o.fimPrevisto),
      responsavelId: o.responsavelColaboradorId ?? "", observacao: o.observacao ?? "",
      // Plano de transporte salvo (números do banco) → linhas do dialog (strings).
      planoTransporte: o.planoTransporte?.length
        ? o.planoTransporte.map((r) => ({ veiculo: r.veiculo, nVagoes: String(r.nVagoes), cargas: r.cargas.map((c) => ({ itemId: c.itemId, pecas: String(c.pecas) })) }))
        : null,
      editCriadoPor: o.criadoPor, editResponsavelNome: o.responsavel,
      equipeIds: (o.equipe ?? []).map((e) => e.id),
      editConcluida: o.etapaStatus === "CONCLUIDA",
      // Apontamento gravado (real na unidade da linha + perda em peças) — pré-carrega
      // a aba "Apontamento" p/ corrigir e reapontar após o estorno.
      ...(o.etapaStatus === "CONCLUIDA" ? {
        apReais: Object.fromEntries(o.produtos.map((p) => [p.itemId, Number(p.real ?? p.planejada) ? fmtQtd(p.real ?? p.planejada) : ""])),
        apPerdas: Object.fromEntries(o.produtos.map((p) => [p.itemId, p.perda != null ? fmtQtd(p.perda) : "0"])),
        apVagoes: o.vagoes ? String(o.vagoes) : vagoesDoPlano(o, "VAGAO"),
        apVagonetas: o.vagonetas ? String(o.vagonetas) : vagoesDoPlano(o, "VAGONETA"),
      } : {}),
    });
    setAbaEd("plan");
    setErro(null);
  }

  async function salvarAjusteWip() {
    if (!ajuste?.linhas) return;
    const cont = contadoAjusteRows(ajuste);
    const contadas = ajuste.linhas.filter((l) => linhaContada(l, cont));
    if (contadas.length === 0) { setErro("Informe a contagem de pelo menos um produto (linha vazia não é alterada)"); return; }
    // Diferenças enormes normalmente são erro de digitação (unidade/veículo) — confirma.
    const grandes = contadas.filter((l) => Math.abs(fisicoAjuste(l, ajuste, cont) - l.saldoSistema) >= 100000);
    if (grandes.length > 0) {
      const det = grandes.map((l) => `${l.descricao}: físico ${fisicoAjuste(l, ajuste, cont).toLocaleString("pt-BR")} pç (dif. ${(fisicoAjuste(l, ajuste, cont) - l.saldoSistema).toLocaleString("pt-BR")} pç)`).join("\n");
      if (!confirm(`Diferença muito grande — confira a contagem:\n\n${det}\n\nAplicar mesmo assim?`)) return;
    }
    setSalvandoAjuste(true); setErro(null);
    try {
      const r = await fetch("/api/pcp/ordens/area/ajuste-wip", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          estado: ajuste.estado, data: ajuste.data || null, observacoes: ajuste.obs.trim() || null,
          itens: contadas.map((l) => ({ produtoItemId: l.produtoItemId, saldoFisico: fisicoAjuste(l, ajuste, cont) })),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? "Erro ao aplicar o ajuste");
      setAjuste(null);
      const a = areas.find((x) => x.nodeId === areaNodeId) ?? null;
      if (a?.fromEstado) fetch(`/api/pcp/ordens/area/estoque-estado?fluxoId=${fluxoId}&estado=${a.fromEstado}`).then((r) => r.json()).then((j) => setEntradaWip(j.data ?? []));
      if (a?.estadoSaida) fetch(`/api/pcp/ordens/area/estoque-estado?fluxoId=${fluxoId}&estado=${a.estadoSaida}`).then((r) => r.json()).then((j) => setSaidaEstoque(j.data ?? []));
      if (saldoPopup) abrirSaldoPopup(); // recarrega o popup de saldo, se aberto
    } catch (e) { setErro(e instanceof Error ? e.message : "Erro"); } finally { setSalvandoAjuste(false); }
  }

  async function concluir() {
    if (!apontar) return;
    // Quantidades parseadas em pt-BR (numBR) e enviadas como NÚMERO — o servidor
    // não pode receber "5,354"/"5.354" ambíguo.
    const itens = apontar.produtos.map((p) => {
      const perdaStr = String(apForm.perdas[p.itemId] ?? "").trim();
      return {
        itemId: p.itemId,
        quantidadeReal: numBR(apForm.reais[p.itemId] ?? p.planejada),
        qtdPerda: perdaStr ? numBR(perdaStr) : undefined, // perda por produto (peças)
      };
    });
    if (!itens.some((i) => i.quantidadeReal > 0)) { setErro("Informe a quantidade produzida"); return; }
    // Perda é obrigatória: cada produto precisa ter a perda informada (0 é válido; vazio não).
    if (apontar.produtos.some((p) => !String(apForm.perdas[p.itemId] ?? "").trim())) {
      setErro('Calcular a perda é obrigatório — informe a perda de cada produto (use "Calcular perda" ou digite 0).');
      return;
    }
    // Linha em unidade alternativa (PLT no Embalar): peças digitadas no campo de
    // paletes multiplicam pelo fator (325 pç/palete → milhões no estoque). Real muito
    // acima do planejado exige confirmação com a conversão à vista.
    const suspeitos = apontar.produtos.filter((p) => {
      if ((p.pecasPorUnidade ?? 1) <= 1) return false;
      const real = numBR(apForm.reais[p.itemId] ?? p.planejada);
      const plan = Number(p.planejada) || 0;
      return plan > 0 ? real > plan * 3 : real > 1000;
    });
    if (suspeitos.length) {
      const linhas = suspeitos.map((p) => {
        const real = numBR(apForm.reais[p.itemId] ?? p.planejada);
        const ppu = p.pecasPorUnidade ?? 1;
        return `• ${p.descricao}: ${real.toLocaleString("pt-BR")} ${p.unidade ?? ""} = ${(real * ppu).toLocaleString("pt-BR")} peças (planejado ${Number(p.planejada).toLocaleString("pt-BR")} ${p.unidade ?? ""})`;
      }).join("\n");
      if (!confirm(`Confira a UNIDADE — o real está muito acima do planejado:\n\n${linhas}\n\nSe você contou PEÇAS, use a linha "ou por palete" (nº × pç/palete). Apontar mesmo assim?`)) return;
    }
    // Preparação/Mistura: consumo REAL por insumo, na unidade apontada (CONCHADA etc.)
    // — o servidor converte p/ a base e usa no lugar do previsto da BOM.
    const consumos = areaAp && !areaAp.estadoSaida && consumoAp
      ? consumoAp
          .filter((c) => c.gerenciavel && c.itemId && String(apForm.consumos[c.itemId] ?? "").trim() !== "")
          .map((c) => ({ insumoItemId: c.itemId!, quantidade: numBR(apForm.consumos[c.itemId!]), unidadeId: c.unidadeConsumo?.unidadeId ?? null }))
      : [];
    setApBusy(true); setErro(null);
    try {
      const enviar = (permitirSaldoNegativo: boolean) =>
        fetch(`/api/pcp/ordens/${apontar.id}/concluir-area`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          // qtdPerda (etapa) fica a cargo do servidor (soma das perdas por produto); mantém
          // apForm.perda como fallback p/ etapas sem calculadora (1 produto).
          body: JSON.stringify({ itens, ...(consumos.length ? { consumos } : {}), qtdPerda: apForm.perda.trim() ? numBR(apForm.perda) : undefined, biomassaKg: apForm.biomassa.trim() ? numBR(apForm.biomassa) : undefined, vagoes: apForm.vagoes || undefined, vagonetas: apForm.vagonetas || undefined, permitirSaldoNegativo }),
        });
      let r = await enviar(false);
      let j = await r.json();
      // Estoque insuficiente: mostra o que ficaria negativo e deixa apontar mesmo
      // assim (consumo real aconteceu; o saldo se ajusta por inventário depois).
      if (r.status === 422 && j?.codigo === "SALDO_NEGATIVO") {
        const linhas = (j.negativos ?? []).map((ng: { descricao?: string | null; itemId: string; saldoAtual: number; saldoDepois: number }) =>
          `• ${ng.descricao ?? ng.itemId}: ${Number(ng.saldoAtual).toLocaleString("pt-BR")} → ${Number(ng.saldoDepois).toLocaleString("pt-BR")}`).join("\n");
        if (!confirm(`O apontamento deixa estoque NEGATIVO:\n\n${linhas}\n\nApontar mesmo assim?`)) { setApBusy(false); return; }
        r = await enviar(true);
        j = await r.json();
      }
      if (!r.ok) throw new Error(j?.error ?? "Erro ao apontar");
      setApontar(null);
      await loadOps();
      loadEstoque(); // saldo dos cards (matéria-prima/PEP/saída) muda na hora
      if (vista === "lista") await loadLista();
    } catch (e) { setErro(e instanceof Error ? e.message : "Erro"); } finally { setApBusy(false); }
  }

  // ── Calculadora de perda (Embalar) ───────────────────────────────────────────
  // Serve DOIS contextos: o modal de Apontar (apForm) e a aba "Apontamento" da
  // edição de OP concluída (novo.apReais/apPerdas). O contexto ativo entrega a
  // lista de produtos com o apontado em peças e recebe as perdas calculadas.
  // Peças apontadas de um produto = real (na unidade) × peças por unidade (PLT→peças).
  // Peças são UNIDADES: arredonda para cima (não existe fração de peça).
  function apontadoPecas(p: ProdutoOP): number {
    return Math.ceil(numBR(apForm.reais[p.itemId] ?? p.planejada) * (p.pecasPorUnidade ?? 1));
  }
  // Produtos do contexto ativo da calculadora: {itemId, descricao, apontado em peças}.
  function calcPerdaProdutos(): { itemId: string; descricao: string; ap: number }[] {
    if (apontar) return apontar.produtos.map((p) => ({ itemId: p.itemId, descricao: p.descricao, ap: apontadoPecas(p) }));
    if (novo?.editConcluida && area) {
      return novo.linhas.filter((l) => l.itemId).map((l) => {
        const prod = area.produtos.find((p) => p.id === l.itemId);
        const un = prod?.unidades.find((u) => u.id === l.unidadeId);
        const fator = un?.fator && un.fator > 0 ? un.fator : 1;
        return { itemId: l.itemId, descricao: prod?.descricao ?? l.itemId, ap: Math.ceil(numBR(novo.apReais?.[l.itemId]) * fator) };
      });
    }
    return [];
  }
  // Descarregado (peças) por produto, somando as linhas de vagão (nº × peças/vagão).
  function descarregadoPorProduto(rows: CargaVagaoRow[]): Record<string, number> {
    const acc: Record<string, number> = {};
    for (const row of rows) {
      const n = numBR(row.nVagoes);
      for (const c of row.cargas) {
        const pc = numBR(c.pecas);
        if (c.itemId && n > 0 && pc > 0) acc[c.itemId] = (acc[c.itemId] ?? 0) + n * pc;
      }
    }
    return acc;
  }
  // Abre a calculadora: parte do plano de transporte salvo na OP (o operador só
  // ajusta o nº de vagões descarregados); sem plano, 1 linha "cheia" por produto
  // com a capacidade do cadastro. Funciona no Apontar e na aba Apontamento da edição.
  function abrirCalcPerda() {
    const plano = apontar?.planoTransporte?.length
      ? apontar.planoTransporte.map((r) => ({ veiculo: r.veiculo, nVagoes: String(r.nVagoes), cargas: r.cargas.map((c) => ({ itemId: c.itemId, pecas: String(c.pecas) })) }))
      : (!apontar && novo?.planoTransporte?.length ? novo.planoTransporte.map((r) => ({ ...r, cargas: r.cargas.map((c) => ({ ...c })) })) : null);
    if (plano) { setCalcPerda({ rows: plano }); return; }
    const rows: CargaVagaoRow[] = calcPerdaProdutos().map((p) => ({
      veiculo: "VAGAO", nVagoes: "",
      cargas: [{ itemId: p.itemId, pecas: String(capacidades[p.itemId]?.VAGAO ?? "") }],
    }));
    setCalcPerda({ rows: rows.length ? rows : [{ veiculo: "VAGAO", nVagoes: "", cargas: [{ itemId: "", pecas: "" }] }] });
  }
  // Grava a perda por produto (descarregado − apontado, nunca < 0) e fecha —
  // no apForm (Apontar) ou no novo.apPerdas (aba Apontamento da edição).
  function aplicarCalcPerda() {
    if (!calcPerda) return;
    const desc = descarregadoPorProduto(calcPerda.rows);
    const perdas: Record<string, string> = {};
    for (const p of calcPerdaProdutos()) {
      const d = desc[p.itemId];
      if (d == null) continue;
      perdas[p.itemId] = fmtQtd(Math.max(0, Math.round((d - p.ap) * 1000) / 1000));
    }
    // Total de vagões/vagonetas descarregados (soma o nº de cada linha por tipo).
    const somaVeic = (v: CargaVagaoRow["veiculo"]) =>
      calcPerda.rows.filter((r) => r.veiculo === v).reduce((s, r) => s + numBR(r.nVagoes), 0);
    const vagoes = somaVeic("VAGAO");
    const vagonetas = somaVeic("VAGONETA");
    if (apontar) {
      setApForm((f) => ({ ...f, perdas: { ...f.perdas, ...perdas }, vagoes: vagoes ? String(vagoes) : "", vagonetas: vagonetas ? String(vagonetas) : "" }));
    } else if (novo?.editConcluida) {
      setNovo({ ...novo, apPerdas: { ...(novo.apPerdas ?? {}), ...perdas }, apVagoes: vagoes ? String(vagoes) : "", apVagonetas: vagonetas ? String(vagonetas) : "" });
    }
    setCalcPerda(null);
  }

  // ── Planejamento por transporte (Nova OP) ────────────────────────────────────
  // Abre a calculadora de vagões: 1 linha "cheia" por produto já na OP (ou pelo 1º
  // produto da área), com a capacidade cadastrada como peças/vagão.
  function abrirCalcPlan() {
    if (!novo || !area) return;
    // Plano já salvo na OP (ou aplicado nesta edição): reabre com a configuração.
    if (novo.planoTransporte?.length) {
      setCalcPlan({ rows: novo.planoTransporte.map((r) => ({ ...r, cargas: r.cargas.map((c) => ({ ...c })) })) });
      return;
    }
    const itemIds = Array.from(new Set(novo.linhas.map((l) => l.itemId).filter(Boolean)));
    const base = itemIds.length ? itemIds : (area.produtos[0] ? [area.produtos[0].id] : []);
    const rows: CargaVagaoRow[] = base.map((id) => ({
      veiculo: "VAGAO", nVagoes: "",
      cargas: [{ itemId: id, pecas: String(capacidades[id]?.VAGAO ?? "") }],
    }));
    setCalcPlan({ rows: rows.length ? rows : [{ veiculo: "VAGAO", nVagoes: "", cargas: [{ itemId: "", pecas: "" }] }] });
  }
  // Aplica o total de peças por produto como quantidade planejada da OP, convertendo
  // peças → unidade da linha (÷ fator: PLT→peças/palete; principal = 1). Atualiza a
  // linha existente do produto ou cria uma nova.
  function aplicarCalcPlan() {
    if (!calcPlan || !novo || !area) return;
    const total = descarregadoPorProduto(calcPlan.rows); // peças por produto
    const linhas = [...novo.linhas];
    for (const [itemId, pecas] of Object.entries(total)) {
      const prod = area.produtos.find((p) => p.id === itemId);
      if (!prod) continue;
      const idx = linhas.findIndex((l) => l.itemId === itemId);
      const unidadeId = idx >= 0 ? linhas[idx].unidadeId : unidadePadrao(area, prod);
      const fator = prod.unidades.find((u) => u.id === unidadeId)?.fator;
      const qtd = Math.round((pecas / (fator && fator > 0 ? fator : 1)) * 1000) / 1000;
      // fmtQtd: o campo de quantidade é pt-BR — "5,354" (paletes), nunca "5.354",
      // que o operador lia como cinco mil (era a fonte dos apontamentos gigantes).
      if (idx >= 0) linhas[idx] = { ...linhas[idx], quantidade: fmtQtd(qtd) };
      else linhas.push({ itemId, quantidade: fmtQtd(qtd), unidadeId });
    }
    // Guarda a configuração na OP (persistida no salvar) — só linhas completas.
    const plano = calcPlan.rows.filter((r) => numBR(r.nVagoes) > 0 && r.cargas.some((c) => c.itemId && numBR(c.pecas) > 0));
    setNovo({ ...novo, linhas, planoTransporte: plano.length ? plano : null });
    setCalcPlan(null);
  }

  async function excluirOP(o: BoardOP) {
    const msg = o.etapaStatus === "CONCLUIDA"
      ? `Excluir a OP ${o.numero}?\n\nEla já foi APONTADA: o apontamento será ESTORNADO em cascata (movimentos de estoque, custos e lançamentos contábeis revertidos) antes de excluir. Esta ação é permanente.`
      : `Excluir a OP ${o.numero}? Esta ação é permanente.`;
    if (!confirm(msg)) return;
    setErro(null);
    try {
      let r = await fetch(`/api/pcp/ordens/${o.id}`, { method: "DELETE" });
      let j = await r.json().catch(() => ({}));
      // Estorno da exclusão deixaria saldo negativo (ex.: WIP já consumido adiante):
      // mostra os itens e deixa excluir mesmo assim — mesmo fluxo do apontamento.
      if (r.status === 422 && j?.codigo === "SALDO_NEGATIVO") {
        const linhas = (j.negativos ?? []).map((ng: { descricao?: string | null; itemId: string; saldoAtual: number; saldoDepois: number }) =>
          `• ${ng.descricao ?? ng.itemId}: ${Number(ng.saldoAtual).toLocaleString("pt-BR")} → ${Number(ng.saldoDepois).toLocaleString("pt-BR")}`).join("\n");
        if (!confirm(`O estorno da ${o.numero} deixa estoque NEGATIVO:\n\n${linhas}\n\nExcluir mesmo assim? (o saldo se ajusta por inventário depois)`)) return;
        r = await fetch(`/api/pcp/ordens/${o.id}?permitirSaldoNegativo=1`, { method: "DELETE" });
        j = await r.json().catch(() => ({}));
      }
      if (!r.ok) throw new Error(j?.error ?? "Não foi possível excluir");
      await loadOps();
      loadEstoque();
      if (vista === "lista") await loadLista();
    } catch (e) { setErro(e instanceof Error ? e.message : "Erro"); }
  }

  // Chips da barra de filtros padrão (shared/FilterBar): o funil da toolbar
  // mostra/esconde a linha; filtro ativo mantém o funil azul mesmo escondido.
  const chipsFiltro: FiltroChip[] = [
    {
      key: "periodo", label: "Período",
      icon: <CalendarDays className="w-4 h-4 text-muted-foreground" />,
      ativo: Boolean(periodo.from || periodo.to),
      limpar: () => setPeriodo({ from: "", to: "" }),
      render: () => (
        // Vazio = HOJE (mesma janela do board de sempre).
        <FiltroPeriodo rotulo="Data" textoVazio="hoje" de={periodo.from} ate={periodo.to} onChange={(d, a) => setPeriodo({ from: d || a, to: a || d })} triggerClassName={CHIP_TRIGGER} />
      ),
    },
    {
      key: "soAbertas", label: "Só abertas",
      icon: <CircleDashed className="w-4 h-4 text-muted-foreground" />,
      ativo: soAbertas,
      limpar: () => setSoAbertas(false),
      render: () => (
        <button
          type="button"
          onClick={() => setSoAbertas(!soAbertas)}
          className={cn(
            CHIP_TRIGGER,
            "inline-flex items-center gap-1.5 border font-medium transition-colors whitespace-nowrap",
            soAbertas
              ? "border-blue-300 bg-info/10 text-info"
              : "border-border bg-card text-muted-foreground hover:bg-muted"
          )}
          title="Só abertas (esconde as concluídas)"
        >
          <CircleDashed className="w-3.5 h-3.5" />
          Só abertas
        </button>
      ),
    },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Sem PageHeader (título/subtítulo): a tabela ganha a tela inteira — o botão
          Fluxo de Trabalho mora na barra de filtros. */}
      <div className="flex-1 min-h-0 overflow-y-auto px-8 pt-4 pb-8 space-y-4">
        {erro && <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</div>}

        {/* Fluxo + dia */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[16rem]">
            <label className="block text-xs font-medium text-muted-foreground mb-1">Fluxo de produção</label>
            {loading ? (
              <div className="h-9 flex items-center text-sm text-muted-foreground gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>
            ) : fluxos.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum fluxo publicado. Publique em <strong>Fluxos de Produção</strong>.</p>
            ) : (
              <ComboboxWithCreate value={fluxoId} onChange={setFluxoId} allowNone={false} triggerClassName="h-9 rounded-lg"
                options={fluxos.map((f) => ({ value: f.id, label: f.nome }))} />
            )}
          </div>
          <button onClick={() => { loadOps(); if (vista === "lista") loadLista(); }} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted">
            <RefreshCw className={cn("w-4 h-4", (carregandoOps || carregandoLista) && "animate-spin")} /> Atualizar
          </button>
          {/* Saldos de produção do fluxo (WIPs + acabado) com ajuste (inventário) por estado.
              Guard no handler (não disabled): fluxoId persistido só chega no 1º render do
              cliente e o atributo disabled do SSR ficava PRESO no DOM (mismatch de hidratação). */}
          <button onClick={() => { if (fluxoId) abrirSaldoPopup(); }} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted" title="Saldos de produção + ajuste (inventário)">
            <Calculator className="w-4 h-4" /> Ajuste
          </button>
          {/* Busca de OPs: filtra os cards do board e a lista (número/produto/responsável) */}
          <div className="ml-auto relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar OP, produto…"
              className="h-9 w-52 rounded-lg border border-border bg-card pl-8 pr-7 text-sm focus:outline-none focus:ring-1 focus:ring-cyan-500" />
            {busca && (
              <button type="button" onClick={() => setBusca("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground/60 hover:text-muted-foreground" title="Limpar busca">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {/* Funil: mostra/esconde a linha de chips (filtros seguem ativos). */}
          <FilterBarToggle bar={filterBar} chips={chipsFiltro} />
          {/* Toggle de visão: board (kanban) × lista (por dia) × fluxo de trabalho */}
          <div className="flex rounded-lg border border-border p-0.5 text-xs">
            <button type="button" onClick={() => setVista("board")}
              className={cn("inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors", vista === "board" ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground")}>
              <LayoutGrid className="w-3.5 h-3.5" /> Board
            </button>
            <button type="button" onClick={() => setVista("lista")}
              className={cn("inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors", vista === "lista" ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground")}>
              <List className="w-3.5 h-3.5" /> Lista
            </button>
            <button type="button" onClick={() => setVista("fluxo")}
              className={cn("inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors", vista === "fluxo" ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:text-foreground")}>
              <Workflow className="w-3.5 h-3.5" /> Fluxo
            </button>
          </div>
        </div>
        {/* Linha de CHIPS de filtro (padrão do sistema — shared/FilterBar). */}
        <FilterBarChips bar={filterBar} chips={chipsFiltro} />

        {/* Visão FLUXO DE TRABALHO (editor do chão de fábrica) como 3ª opção do toggle */}
        {vista === "fluxo" && <ChaoView />}

        {/* Abas por área: ÍCONE colorido (nome completo no tooltip) + contagem do dia */}
        {vista !== "fluxo" && areas.length > 0 && (
          <div className="flex gap-0 border-b border-border overflow-x-auto overflow-y-hidden [&::-webkit-scrollbar]:hidden">
            {areas.map((a, i) => {
              const cor = corArea(i); // cor estável da área (mesma da lista)
              const Icone = iconeArea(a.centroTrabalho ?? a.nome);
              const ativa = a.nodeId === areaNodeId;
              return (
              <Dica key={a.nodeId} label={`${a.sequencia} · ${a.centroTrabalho ?? a.nome}`}>
              <button type="button" onClick={() => { setAreaNodeId(a.nodeId); setNovo(null); }}
                className={cn("px-3.5 py-2.5 border-b-2 -mb-px whitespace-nowrap transition-colors inline-flex items-center gap-1.5",
                  ativa ? cn(cor.borda, cor.txt) : "border-transparent hover:bg-muted/60")}>
                <Icone className={cn("w-5 h-5", cor.txt)} />
                {(() => {
                  const c = contagem[a.nodeId];
                  if (!c || c.abertas + c.concluidas === 0) return null;
                  return (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium align-middle" title="OPs abertas · concluídas no dia">
                      <span className="text-cyan-600 dark:text-cyan-400">{c.abertas}</span>
                      <span className="text-muted-foreground/60">/</span>
                      <span className="text-emerald-600 dark:text-emerald-400">{c.concluidas}</span>
                    </span>
                  );
                })()}
              </button>
              </Dica>
              );
            })}
            {/* Aba TODAS AS ÁREAS: uma coluna por etapa, só as OPs (sem PEP/PA) */}
            <Dica label="Todas as áreas — uma coluna por etapa">
            <button type="button" onClick={() => { setAreaNodeId("TODAS"); setNovo(null); }}
              className={cn("px-3.5 py-2.5 border-b-2 -mb-px whitespace-nowrap transition-colors inline-flex items-center gap-1.5",
                areaNodeId === "TODAS" ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:bg-muted/60")}>
              <Columns3 className="w-5 h-5" />
            </button>
            </Dica>
            {/* Agrupamentos como botões-ícone no canto direito da linha das abas
                (o filtro "Só abertas" virou chip na barra de filtros). */}
            <div className="ml-auto flex items-center gap-1 self-center pb-1">
              {vista === "lista" && (
                <span className="text-sm font-medium text-foreground mr-2 whitespace-nowrap">
                  {filtrarOps(opsLista).filter((o) => !soAbertas || o.etapaStatus !== "CONCLUIDA").length} OPs
                </span>
              )}
              {vista === "lista" && (
                <Dica label="Agrupar por data (desligado: data vira coluna)">
                <button type="button" onClick={() => setAgruparData(!agruparData)}
                  className={cn("rounded-lg border p-1.5 transition-colors", agruparData ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:bg-muted")}>
                  <CalendarDays className="w-4 h-4" />
                </button>
                </Dica>
              )}
              {vista === "lista" && areaNodeId === "TODAS" && (
                <Dica label="Agrupar por área (dentro do dia)">
                <button type="button" onClick={() => setAgruparArea(!agruparArea)}
                  className={cn("rounded-lg border p-1.5 transition-colors", agruparArea ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:bg-muted")}>
                  <Factory className="w-4 h-4" />
                </button>
                </Dica>
              )}
              {/* Nova OP da área selecionada, direto na linha das abas */}
              {area && (
                <button onClick={() => { setNovo({ linhas: [{ itemId: area.produtos[0]?.id ?? "", quantidade: "", unidadeId: unidadePadrao(area, area.produtos[0]) }], inicio: `${data}T07:00`, fim: `${data}T19:00`, responsavelId: "", observacao: "" }); setErro(null); }}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-700">
                  <Plus className="w-3.5 h-3.5" /> Nova OP
                </button>
              )}
            </div>
          </div>
        )}

        {/* Board TODAS AS ÁREAS: uma coluna de OPs por etapa — sem PEP/PA/matéria-prima.
            Altura fixa até o fim da tela: a barra de rolagem horizontal fica embaixo. */}
        {areaNodeId === "TODAS" && vista === "board" && (
          <div className="flex gap-3 overflow-x-auto items-start h-[calc(100vh-11.5rem)]">
            {areas.map((a, i) => {
              const cor = corArea(i);
              const nomeA = a.centroTrabalho ?? a.nome;
              const opsA = filtrarOps(ops.filter((o) => o.areaNome === nomeA && (!soAbertas || o.etapaStatus !== "CONCLUIDA")));
              return (
                <div key={a.nodeId} className="w-72 shrink-0 rounded-xl border border-border bg-muted/20 flex flex-col min-h-[10rem] max-h-full">
                  <div className={cn("flex items-center justify-between gap-2 px-3 py-2 border-b border-border rounded-t-xl", cor.chip)}>
                    <p className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5 min-w-0">
                      <span className={cn("inline-block w-2 h-2 rounded-full shrink-0", cor.dot)} />
                      <span className="truncate">{nomeA}</span>
                      <span className="text-[10px] font-medium opacity-70">{opsA.length}</span>
                    </p>
                    <button title={`Nova OP — ${nomeA}`}
                      onClick={() => { setAreaNodeId(a.nodeId); setNovo({ linhas: [{ itemId: a.produtos[0]?.id ?? "", quantidade: "", unidadeId: unidadePadrao(a, a.produtos[0]) }], inicio: `${data}T07:00`, fim: `${data}T19:00`, responsavelId: "", observacao: "" }); setErro(null); }}
                      className="shrink-0 inline-flex items-center rounded-lg bg-cyan-600 p-1 text-white hover:bg-cyan-700">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-2 space-y-2 overflow-y-auto flex-1">
                    {carregandoOps ? (
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5 p-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…</p>
                    ) : opsA.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground p-1">Sem OP no dia.</p>
                    ) : (
                      opsA.map((o) => (
                        <CardOP key={o.id} o={o} podeExcluirConcluida={user?.perfil === "ADMIN"}
                          onAbrir={(id) => router.push(`/pcp/ordens/${id}`)}
                          onEditar={(op) => { setAreaNodeId(a.nodeId); abrirEdicao(op); }}
                          onExcluir={excluirOP}
                          onApontar={abrirApontar} />
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* LISTA: o escopo segue a ABA (área selecionada ou "Todas as áreas"). */}
        {vista === "lista" && (area || areaNodeId === "TODAS") && (
          <ListaPorDia
            ops={filtrarOps(opsLista)}
            carregando={carregandoLista}
            escopo={areaNodeId === "TODAS" ? "todas" : "area"}
            soAbertas={soAbertas}
            agruparArea={agruparArea}
            agruparData={agruparData}
            ordemAreas={areas.map((a) => a.centroTrabalho ?? a.nome)}
            onAbrir={(id) => router.push(`/pcp/ordens/${id}`)}
            onEditar={(o) => abrirEdicao(o)}
            onExcluir={(o) => excluirOP(o)}
            onApontar={(o) => abrirApontar(o)}
          />
        )}

        {area && vista === "board" && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
              {/* Coluna 1 — ENTRADA (matéria-prima ou PEP da etapa anterior) */}
              <ColBoard cor="amber" titulo={area.sequencia === minSeq ? "Matéria-prima" : "PEP de entrada"} icon={<Boxes className="w-3.5 h-3.5" />}>
                {area.isPrimeira ? (
                  <EstoqueLista linhas={materiais} vazio="Sem materiais na engenharia desta fase." />
                ) : (
                  <>
                    <EstoqueLista linhas={entradaWip} estado={area.fromEstado} capacidades={capacidades} vazio="Sem PEP de entrada em estoque." />
                    <EstoqueLista linhas={materiais} vazio="" />
                  </>
                )}
              </ColBoard>

              {/* Coluna 2 — ORDENS DE PRODUÇÃO */}
              <ColBoard cor="cyan" titulo="Ordens de Produção" icon={<Factory className="w-3.5 h-3.5" />}
                acao={
                  <button onClick={() => { setNovo({ linhas: [{ itemId: area.produtos[0]?.id ?? "", quantidade: "", unidadeId: unidadePadrao(area, area.produtos[0]) }], inicio: `${data}T07:00`, fim: `${data}T19:00`, responsavelId: "", observacao: "" }); setErro(null); }}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-700">
                    <Plus className="w-3.5 h-3.5" /> Nova OP
                  </button>
                }>
                {carregandoOps ? (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5 p-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…</p>
                ) : ops.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <Factory className="w-6 h-6 text-cyan-400 mb-1.5" />
                    <p className="text-xs text-muted-foreground">Nenhuma OP hoje. Crie em &quot;Nova OP&quot;.</p>
                  </div>
                ) : opsBoard.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-8 text-center">Nenhuma OP encontrada para &quot;{busca}&quot;.</p>
                ) : (
                  opsBoard.map((o) => (
                    <CardOP key={o.id} o={o} podeExcluirConcluida={user?.perfil === "ADMIN"}
                      onAbrir={(id) => router.push(`/pcp/ordens/${id}`)} onEditar={abrirEdicao} onExcluir={excluirOP} onApontar={abrirApontar} />
                  ))
                )}
              </ColBoard>

              {/* Coluna 3 — SAÍDA (PEP que a etapa gera, ou o produto produzido) */}
              <ColBoard cor="emerald" titulo={area.estadoSaida === "ACABADO" ? "Produto acabado" : area.estadoSaida ? "PEP de saída" : "Saída"} icon={<PackageCheck className="w-3.5 h-3.5" />}
                acao={area.estadoSaida ? (
                  <button onClick={() => abrirAjuste(area.estadoSaida!)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-800 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30" title="Ajustar saldo (inventário)">
                    <Calculator className="w-3 h-3" /> Ajuste
                  </button>
                ) : undefined}>
                {area.estadoSaida ? (
                  <EstoqueLista linhas={saidaEstoque} estado={area.estadoSaida} capacidades={capacidades} vazio="Sem produção ainda." />
                ) : (() => {
                  // Área sem estado de WIP: a saída é o(s) produto(s) produzido(s) — vem das OPs do dia.
                  const prods = Array.from(new Map(ops.map((o) => [o.produtoCodigo ?? o.produto ?? o.id, o])).values());
                  if (prods.length === 0) return <p className="text-xs text-muted-foreground p-1">A saída aparece ao criar uma OP nesta etapa.</p>;
                  return prods.map((o) => (
                    <div key={o.id} className="rounded-lg border border-border bg-card px-3 py-2 text-xs">
                      <p className="text-foreground font-medium truncate">{o.produto ?? "—"}</p>
                      <p className="text-[11px] text-muted-foreground">{o.produtoCodigo ? `${o.produtoCodigo} · ` : ""}Produto</p>
                    </div>
                  ));
                })()}
              </ColBoard>
            </div>
          </>
        )}
      </div>

      {/* Modal Nova OP — multi-produto, prazos, responsável */}
      {novo && area && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setNovo(null)}>
          <div className="w-full max-w-4xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">{novo.editId ? <Pencil className="w-5 h-5 text-cyan-600" /> : <Plus className="w-5 h-5 text-cyan-600" />} {novo.editId ? `Editar OP ${novo.editNumero ?? ""}` : `Nova OP — ${area.centroTrabalho ?? area.nome}`}</h2>
            {novo.editConcluida && (
              <p className="mt-2 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                Esta OP já foi <b>apontada</b>. Ao salvar, o apontamento é <b>estornado em cascata</b> (estoque, custos e contábil revertidos) e <b>reapontado</b> com os valores da aba <b>Apontamento</b>.
              </p>
            )}
            {/* Abas da edição de OP concluída: dados planejados × correção do apontamento */}
            {novo.editConcluida && (
              <div className="mt-3 flex gap-0 border-b border-border">
                {([["plan", "Planejado"], ["apont", "Apontamento"]] as const).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setAbaEd(k)}
                    className={cn("px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
                      abaEd === k ? "border-cyan-600 text-cyan-700 dark:text-cyan-400" : "border-transparent text-muted-foreground hover:text-foreground")}>
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            {area.produtos.length === 0 ? (
              <p className="text-sm text-muted-foreground mt-3">Esta etapa não tem produto configurado. Defina o produto de saída da operação no editor do fluxo.</p>
            ) : novo.editConcluida && abaEd === "apont" ? (
              <>
                {/* ── ABA APONTAMENTO: mesma visualização do modal de Apontar (Plan./Real/Perda,
                    por palete, calculadora de vagões e consumo previsto) — reapontado ao salvar. ── */}
                <div className="mt-4 flex flex-col lg:flex-row gap-4">
                <div className="flex-1 min-w-0 space-y-3">
                  <div className="rounded-lg border border-border overflow-hidden">
                    <div className="grid grid-cols-[1fr_3.5rem_4rem_4.75rem] gap-2 px-3 py-1.5 bg-muted text-[11px] font-semibold text-muted-foreground uppercase">
                      <span>Produto</span><span className="text-right">Plan.</span><span className="text-right">Real</span><span className="text-right">Perda *</span>
                    </div>
                    {novo.linhas.filter((l) => l.itemId).map((l) => {
                      const prod = area.produtos.find((p) => p.id === l.itemId);
                      const un = prod?.unidades.find((u) => u.id === l.unidadeId);
                      const fator = un?.fator && un.fator > 0 ? un.fator : 1;
                      const realPc = Math.ceil(numBR(novo.apReais?.[l.itemId]) * fator);
                      const perdaPc = numBR(novo.apPerdas?.[l.itemId]);
                      const pct = realPc > 0 && perdaPc > 0 ? `${(perdaPc / realPc * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : null;
                      const pcPltCad = prod?.unidades.find((u) => u.sigla.toUpperCase() === "PLT")?.fator ?? null;
                      const paletesStr = novo.apPaletes?.[l.itemId] ?? "";
                      const pcPltStr = novo.apPcPlt?.[l.itemId] ?? (pcPltCad ? String(pcPltCad) : "");
                      const totPecas = numBR(paletesStr) * numBR(pcPltStr);
                      // Apontamento POR PALETE: nº × pç/palete → real na unidade da linha.
                      const porPalete = (pal: string, pp: string) => {
                        const tp = numBR(pal) * numBR(pp);
                        setNovo({
                          ...novo,
                          apPaletes: { ...(novo.apPaletes ?? {}), [l.itemId]: pal },
                          apPcPlt: { ...(novo.apPcPlt ?? {}), [l.itemId]: pp },
                          ...(tp > 0 ? { apReais: { ...(novo.apReais ?? {}), [l.itemId]: fmtQtd(Math.round((tp / fator) * 1000) / 1000) } } : {}),
                        });
                      };
                      return (
                        <div key={l.itemId} className="border-t border-border/60">
                          <div className="grid grid-cols-[1fr_3.5rem_4rem_4.75rem] gap-2 px-3 py-1.5 items-center">
                            <span className="text-xs text-foreground truncate">{prod?.descricao ?? l.itemId}{un ? <span className="text-muted-foreground"> ({un.sigla})</span> : null}</span>
                            <span className="text-xs text-muted-foreground text-right tabular-nums">{l.quantidade || "—"}</span>
                            <div className="flex flex-col items-end">
                              <input inputMode="decimal" value={novo.apReais?.[l.itemId] ?? ""}
                                onChange={(e) => setNovo({ ...novo, apReais: { ...(novo.apReais ?? {}), [l.itemId]: e.target.value } })}
                                className="h-8 w-full rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                              {fator > 1 && realPc > 0 && <span className="text-[10px] text-muted-foreground tabular-nums leading-tight">= {realPc.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} pç</span>}
                            </div>
                            <div className="flex flex-col items-end">
                              <input inputMode="decimal" title="Perda em peças" value={novo.apPerdas?.[l.itemId] ?? ""}
                                onChange={(e) => setNovo({ ...novo, apPerdas: { ...(novo.apPerdas ?? {}), [l.itemId]: e.target.value } })}
                                className="h-8 w-full rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-amber-500" />
                              {pct && <span className="text-[10px] text-amber-600 tabular-nums leading-tight">{pct}</span>}
                            </div>
                          </div>
                          {/* Apontar POR PALETE: nº × pç/palete calcula o Real automaticamente. */}
                          <div className="flex items-center gap-1.5 px-3 pb-1.5 text-[11px] text-muted-foreground">
                            <span>ou por palete:</span>
                            <input inputMode="numeric" placeholder="nº" value={paletesStr} onChange={(e) => porPalete(e.target.value, pcPltStr)} className="h-6 w-14 rounded border border-border px-1.5 text-[11px] text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                            <span>×</span>
                            <input inputMode="numeric" placeholder="pç/plt" title="Peças por palete (do cadastro; editável)" value={pcPltStr} onChange={(e) => porPalete(paletesStr, e.target.value)} className="h-6 w-16 rounded border border-border px-1.5 text-[11px] text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                            <span>pç/palete</span>
                            {totPecas > 0 && <span className="text-emerald-600 font-medium tabular-nums">= {totPecas.toLocaleString("pt-BR")} pç</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-end gap-3 flex-wrap">
                    <button type="button" onClick={abrirCalcPerda} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-500/20">
                      <Calculator className="w-3.5 h-3.5" /> Calcular perda
                    </button>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Vagões descarregados</label>
                      <input inputMode="numeric" value={novo.apVagoes ?? ""} onChange={(e) => setNovo({ ...novo, apVagoes: e.target.value })}
                        className="h-9 w-28 rounded-lg border border-border px-3 text-sm text-right tabular-nums bg-card" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Vagonetas</label>
                      <input inputMode="numeric" value={novo.apVagonetas ?? ""} onChange={(e) => setNovo({ ...novo, apVagonetas: e.target.value })}
                        className="h-9 w-28 rounded-lg border border-border px-3 text-sm text-right tabular-nums bg-card" />
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">Perda em peças · % sobre o real apontado. Produtos/quantidades planejadas ficam na aba Planejado.</p>
                </div>
                <div className="lg:w-72 shrink-0">
                  <ConsumoEstoque consumo={consumoAp} carregando={carregandoConsumoAp} />
                </div>
                </div>
                <div className="mt-5 flex items-center justify-end gap-2">
                  <button onClick={() => setNovo(null)} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
                  <button onClick={criarOp} disabled={criando} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-cyan-700 disabled:opacity-50">
                    {criando ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Salvar
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mt-4 flex flex-col lg:flex-row gap-5">
                <div className="flex-1 min-w-0">
                <div className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-3 items-start">
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Número</label>
                      <div className="h-9 flex items-center px-3 rounded-lg border border-dashed border-border text-sm text-muted-foreground">automático</div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Emissão</label>
                      <div className="h-9 flex items-center px-3 rounded-lg border border-border bg-muted/40 text-sm tabular-nums">{new Date(`${data}T00:00:00`).toLocaleDateString("pt-BR")}</div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Responsável</label>
                    <ComboboxWithCreate value={novo.responsavelId} onChange={(v) => setNovo({ ...novo, responsavelId: v })} allowNone triggerClassName="h-9 rounded-lg" placeholder="—" menuMinWidth={340}
                      options={(() => {
                        // Inclui o responsável já salvo mesmo que ele não atue na etapa (senão o nome some ao editar).
                        const opts = colaboradoresDaArea.map((c) => ({ value: c.id, label: c.nome }));
                        if (novo.responsavelId && !opts.some((o) => o.value === novo.responsavelId)) {
                          const c = colaboradores.find((x) => x.id === novo.responsavelId);
                          opts.unshift({ value: novo.responsavelId, label: c?.nome ?? novo.editResponsavelNome ?? "Responsável atual" });
                        }
                        return opts;
                      })()} />
                    {area && (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {colaboradoresDaArea.length === 0
                          ? <>Nenhum colaborador marcado para <b>{area.nome}</b>. Marque a etapa em Colaboradores → Áreas de operação.</>
                          : <>Mostrando só quem atua em <b>{area.nome}</b> (definido em Colaboradores → Áreas de operação).</>}
                      </p>
                    )}
                    {/* Equipe do dia: a OP é do DIA com todas as pessoas da produção (não uma
                        OP por pessoa). Muita gente passa pelo setor → só os SELECIONADOS viram
                        chips; os demais entram por busca ou pelo atalho "todos da etapa". */}
                    <div className="mt-2">
                      {(() => {
                        const selIds = novo.equipeIds ?? [];
                        const nomeDe = (id: string) => colaboradores.find((c) => c.id === id)?.nome ?? id;
                        const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
                        const candidatos = colaboradoresDaArea.filter((c) => !selIds.includes(c.id));
                        const filtrados = buscaEquipe.trim()
                          ? candidatos.filter((c) => norm(c.nome).includes(norm(buscaEquipe.trim())))
                          : candidatos;
                        const mostrarLista = buscaEquipe.trim() !== "" || candidatos.length <= 8;
                        return (
                          <>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-xs font-medium text-muted-foreground">
                                Equipe do dia{selIds.length > 0 ? <span className="text-cyan-600"> · {selIds.length} pessoa(s)</span> : null}
                              </label>
                              <div className="flex items-center gap-2 text-[11px]">
                                {candidatos.length > 0 && (
                                  <button type="button" className="text-cyan-600 hover:underline"
                                    onClick={() => setNovo({ ...novo, equipeIds: Array.from(new Set([...selIds, ...colaboradoresDaArea.map((c) => c.id)])) })}>
                                    + todos da etapa ({colaboradoresDaArea.length})
                                  </button>
                                )}
                                {selIds.length > 0 && (
                                  <button type="button" className="text-muted-foreground hover:underline" onClick={() => setNovo({ ...novo, equipeIds: [] })}>limpar</button>
                                )}
                              </div>
                            </div>
                            {selIds.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mb-1.5 max-h-20 overflow-y-auto">
                                {selIds.map((id) => (
                                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-cyan-600 text-white pl-2 pr-1 py-0.5 text-[11px]">
                                    {nomeDe(id)}
                                    <button type="button" title="Remover da equipe"
                                      onClick={() => setNovo({ ...novo, equipeIds: selIds.filter((x) => x !== id) })}
                                      className="rounded-full hover:bg-cyan-700 p-0.5"><X className="w-3 h-3" /></button>
                                  </span>
                                ))}
                              </div>
                            )}
                            {colaboradoresDaArea.length === 0 ? (
                              <p className="text-[11px] text-muted-foreground">Nenhum colaborador da etapa.</p>
                            ) : (
                              <>
                                <input value={buscaEquipe} onChange={(e) => setBuscaEquipe(e.target.value)}
                                  placeholder={`Buscar colaborador… (${candidatos.length} disponíveis)`}
                                  className="h-8 w-full rounded-lg border border-border px-2.5 text-xs bg-card focus:outline-none focus:ring-1 focus:ring-cyan-500" />
                                {mostrarLista && filtrados.length > 0 && (
                                  <div className="mt-1 max-h-28 overflow-y-auto rounded-lg border border-border divide-y divide-border/60">
                                    {filtrados.slice(0, 30).map((c) => (
                                      <button key={c.id} type="button"
                                        onClick={() => { setNovo({ ...novo, equipeIds: [...selIds, c.id] }); setBuscaEquipe(""); }}
                                        className="w-full text-left px-2.5 py-1.5 text-xs text-foreground hover:bg-muted">
                                        + {c.nome}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {buscaEquipe.trim() !== "" && filtrados.length === 0 && (
                                  <p className="mt-1 text-[11px] text-muted-foreground">Ninguém encontrado para “{buscaEquipe}”.</p>
                                )}
                              </>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {(() => {
                  // Edição: mostra quem programou (gravado); sem isso, cai no usuário logado.
                  const quem = (novo.editId ? novo.editCriadoPor : null) ?? user?.nome;
                  return quem ? <p className="mt-2 text-[11px] text-muted-foreground">Programado por: <b className="text-foreground">{quem}</b></p> : null;
                })()}

                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Início previsto</label>
                    <input type="datetime-local" value={novo.inicio} onChange={(e) => setNovo({ ...novo, inicio: e.target.value })} className="w-full h-9 rounded-lg border border-border px-3 text-sm bg-card" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Fim previsto</label>
                    <input type="datetime-local" value={novo.fim} onChange={(e) => setNovo({ ...novo, fim: e.target.value })} className="w-full h-9 rounded-lg border border-border px-3 text-sm bg-card" />
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Produtos *</label>
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={abrirCalcPlan}
                        className="inline-flex items-center gap-1 text-xs text-amber-600 hover:text-amber-700"><Calculator className="w-3.5 h-3.5" /> Por transporte</button>
                      <button onClick={() => setNovo({ ...novo, linhas: [...novo.linhas, { itemId: area.produtos[0]?.id ?? "", quantidade: "", unidadeId: unidadePadrao(area, area.produtos[0]) }] })}
                        className="inline-flex items-center gap-1 text-xs text-cyan-600 hover:text-cyan-700"><Plus className="w-3.5 h-3.5" /> Adicionar produto</button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {novo.linhas.map((l, i) => {
                      const prod = area.produtos.find((p) => p.id === l.itemId);
                      return (
                        <div key={i} className="grid grid-cols-[1fr_5rem_4.5rem_1.75rem] gap-2 items-center">
                          <ComboboxWithCreate value={l.itemId} onChange={(v) => { const un = unidadePadrao(area, area.produtos.find((p) => p.id === v)); setNovo({ ...novo, linhas: novo.linhas.map((x, j) => j === i ? { ...x, itemId: v, unidadeId: un } : x) }); }} allowNone={false} triggerClassName="h-9 rounded-lg"
                            options={area.produtos.map((p) => ({ value: p.id, label: `${p.codigo} · ${p.descricao}` }))} />
                          <input inputMode="decimal" value={l.quantidade} onChange={(e) => setNovo({ ...novo, linhas: novo.linhas.map((x, j) => j === i ? { ...x, quantidade: e.target.value } : x) })} placeholder="qtd" className="h-9 rounded-lg border border-border px-2 text-sm text-right tabular-nums bg-card" />
                          <select value={l.unidadeId} onChange={(e) => setNovo({ ...novo, linhas: novo.linhas.map((x, j) => j === i ? { ...x, unidadeId: e.target.value } : x) })} className="h-9 rounded-lg border border-border px-1.5 text-sm bg-card">
                            {(prod?.unidades ?? []).map((u) => <option key={u.id} value={u.id}>{u.sigla}</option>)}
                          </select>
                          <button onClick={() => novo.linhas.length > 1 && setNovo({ ...novo, linhas: novo.linhas.filter((_, j) => j !== i) })} className="text-muted-foreground hover:text-danger flex justify-center" title="Remover"><X className="w-4 h-4" /></button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-3">
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Observação</label>
                  <input value={novo.observacao} onChange={(e) => setNovo({ ...novo, observacao: e.target.value })} className="w-full h-9 rounded-lg border border-border px-3 text-sm bg-card" placeholder="opcional" />
                </div>
                </div>

                {/* Coluna direita — consumo previsto do estoque */}
                <div className="lg:w-80 shrink-0">
                  <ConsumoEstoque consumo={consumo} carregando={carregandoConsumo} />
                </div>
                </div>

                <div className="mt-5 flex items-center justify-end gap-2">
                  <button onClick={() => setNovo(null)} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
                  <button onClick={criarOp} disabled={criando} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-cyan-700 disabled:opacity-50">
                    {criando ? <RefreshCw className="w-4 h-4 animate-spin" /> : novo.editId ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {novo.editId ? "Salvar" : "Criar OP"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal apontar */}
      {apontar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setApontar(null)}>
          <div className="w-full max-w-4xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-600" /> Apontar {apontar.numero}</h2>
            <p className="text-xs text-muted-foreground mt-1">Área {areaAp?.centroTrabalho ?? areaAp?.nome}. Informe a quantidade <b>real</b> produzida por produto (padrão = planejado).</p>
            <div className="mt-4 flex flex-col lg:flex-row gap-4">
            <div className="flex-1 min-w-0 space-y-3">
              <div className="rounded-lg border border-border overflow-hidden">
                <div className="grid grid-cols-[1fr_3.5rem_4rem_4.75rem] gap-2 px-3 py-1.5 bg-muted text-[11px] font-semibold text-muted-foreground uppercase">
                  <span>Produto</span><span className="text-right">Plan.</span><span className="text-right">Real</span><span className="text-right">Perda *</span>
                </div>
                {apontar.produtos.map((pr) => {
                  const perdaPc = numBR(apForm.perdas[pr.itemId]);
                  const ap = apontadoPecas(pr); // % de perda sobre o APONTADO REAL
                  const pct = ap > 0 && perdaPc > 0 ? `${(perdaPc / ap * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : null;
                  const paletesStr = apForm.paletes[pr.itemId] ?? "";
                  const pcPltStr = apForm.pcPlt[pr.itemId] ?? "";
                  const totPecas = numBR(paletesStr) * numBR(pcPltStr);
                  return (
                    <div key={pr.itemId} className="border-t border-border/60">
                    <div className="grid grid-cols-[1fr_3.5rem_4rem_4.75rem] gap-2 px-3 py-1.5 items-center">
                      <span className="text-xs text-foreground truncate">{pr.descricao}{pr.unidade ? <span className="text-muted-foreground"> ({pr.unidade})</span> : null}</span>
                      <span className="text-xs text-muted-foreground text-right tabular-nums">{fmtQtd(pr.planejada)}</span>
                      <div className="flex flex-col items-end">
                        <input inputMode="decimal" value={apForm.reais[pr.itemId] ?? ""} onChange={(e) => setApForm((p) => ({ ...p, reais: { ...p.reais, [pr.itemId]: e.target.value } }))} className="h-8 w-full rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                        {/* Linha em PLT/alternativa: mostra o equivalente em peças p/ o operador
                            perceber quando digitou peças num campo de paletes. */}
                        {(pr.pecasPorUnidade ?? 1) > 1 && numBR(apForm.reais[pr.itemId]) > 0 && (
                          <span className="text-[10px] text-muted-foreground tabular-nums leading-tight">= {Math.ceil(numBR(apForm.reais[pr.itemId]) * (pr.pecasPorUnidade ?? 1)).toLocaleString("pt-BR")} pç</span>
                        )}
                      </div>
                      <div className="flex flex-col items-end">
                        <input inputMode="decimal" title="Perda em peças" value={apForm.perdas[pr.itemId] ?? ""} onChange={(e) => setApForm((p) => ({ ...p, perdas: { ...p.perdas, [pr.itemId]: e.target.value } }))} className="h-8 w-full rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-amber-500" />
                        {pct && <span className="text-[10px] text-amber-600 tabular-nums leading-tight">{pct}</span>}
                      </div>
                    </div>
                    {/* Apontar POR PALETE: nº × pç/palete calcula o Real automaticamente. */}
                    <div className="flex items-center gap-1.5 px-3 pb-1.5 text-[11px] text-muted-foreground">
                      <span>ou por palete:</span>
                      <input inputMode="numeric" placeholder="nº" value={paletesStr} onChange={(e) => aplicarPorPalete(pr, e.target.value, pcPltStr)} className="h-6 w-14 rounded border border-border px-1.5 text-[11px] text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                      <span>×</span>
                      <input inputMode="numeric" placeholder="pç/plt" title="Peças por palete (do cadastro; editável)" value={pcPltStr} onChange={(e) => aplicarPorPalete(pr, paletesStr, e.target.value)} className="h-6 w-16 rounded border border-border px-1.5 text-[11px] text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                      <span>pç/palete</span>
                      {totPecas > 0 && <span className="text-emerald-600 font-medium tabular-nums">= {totPecas.toLocaleString("pt-BR")} pç</span>}
                    </div>
                    </div>
                  );
                })}
              </div>
              {/* Preparação/Mistura (sem WIP): aponta o CONSUMO REAL por insumo, na
                  unidade do chão (CONCHADA) — pré-preenchido com o previsto da BOM. */}
              {areaAp && !areaAp.estadoSaida && (consumoAp?.some((c) => c.gerenciavel && c.itemId) ?? false) && (
                <div className="rounded-lg border border-border overflow-hidden">
                  <div className="grid grid-cols-[1fr_9rem] gap-2 px-3 py-1.5 bg-muted text-[11px] font-semibold text-muted-foreground uppercase">
                    <span>Consumo real</span><span className="text-right">Quantidade</span>
                  </div>
                  {consumoAp!.filter((c) => c.gerenciavel && c.itemId).map((c) => {
                    const fator = c.unidadeConsumo?.fator ?? 1;
                    const sigla = c.unidadeConsumo?.sigla ?? c.unidade ?? "";
                    const digitado = numBR(apForm.consumos[c.itemId!] ?? "");
                    const emBase = Math.round(digitado * fator * 1000) / 1000;
                    const previstoAlt = Math.round((c.consumo / fator) * 1000) / 1000;
                    return (
                      <div key={c.itemId} className="grid grid-cols-[1fr_9rem] gap-2 px-3 py-1.5 items-center border-t border-border/60">
                        <span className="text-xs text-foreground truncate">{c.descricao}
                          <span className="block text-[10px] text-muted-foreground">previsto {previstoAlt.toLocaleString("pt-BR")} {sigla}{c.unidadeConsumo ? ` (${c.consumo.toLocaleString("pt-BR")} ${c.unidade ?? ""})` : ""}</span>
                        </span>
                        <div className="flex flex-col items-end">
                          <div className="flex items-center gap-1 w-full">
                            <input inputMode="decimal" value={apForm.consumos[c.itemId!] ?? ""}
                              onChange={(e) => setApForm((f) => ({ ...f, consumos: { ...f.consumos, [c.itemId!]: e.target.value } }))}
                              className="h-8 w-full rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card focus:outline-none focus:ring-1 focus:ring-cyan-500" />
                            <span className="text-[10px] text-muted-foreground shrink-0 w-16 truncate">{sigla}</span>
                          </div>
                          {c.unidadeConsumo && digitado > 0 && <span className="text-[10px] text-muted-foreground tabular-nums leading-tight">= {emBase.toLocaleString("pt-BR")} {c.unidade ?? ""}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex items-end gap-3">
                <button type="button" onClick={abrirCalcPerda} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-500/20">
                  <Calculator className="w-3.5 h-3.5" /> Calcular perda
                </button>
                {areaAp?.estadoSaida === "QUEIMADO" && (
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Biomassa (kg)</label>
                    <input inputMode="decimal" value={apForm.biomassa} onChange={(e) => setApForm((p) => ({ ...p, biomassa: e.target.value }))} className="w-full rounded-lg border border-border px-3 py-2 text-sm bg-card text-right tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                  </div>
                )}
              </div>
            </div>
            <div className="lg:w-72 shrink-0">
              <ConsumoEstoque consumo={consumoAp} carregando={carregandoConsumoAp} />
            </div>
            </div>
            <div className="mt-5 flex items-center justify-between gap-2">
              {apontar.produtos.some((p) => !String(apForm.perdas[p.itemId] ?? "").trim())
                ? <span className="text-xs text-amber-600 dark:text-amber-400">Calcular a perda é obrigatório (use &quot;Calcular perda&quot; ou digite 0).</span>
                : <span />}
              <div className="flex items-center gap-2">
              <button onClick={() => setApontar(null)} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
              <button onClick={concluir} disabled={apBusy || apontar.produtos.some((p) => !String(apForm.perdas[p.itemId] ?? "").trim())}
                title={apontar.produtos.some((p) => !String(apForm.perdas[p.itemId] ?? "").trim()) ? "Calcular a perda é obrigatório (use \"Calcular perda\" ou digite 0)" : undefined}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed">
                {apBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Apontar
              </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Calculadora de perda — vagões descarregados (descarregado − apontado, por produto) */}
      {calcPerda && (apontar || (novo?.editConcluida && area)) && (() => {
        const ctxProds = calcPerdaProdutos(); // Apontar OU aba Apontamento da edição
        const desc = descarregadoPorProduto(calcPerda.rows);
        const setRows = (rows: CargaVagaoRow[]) => setCalcPerda({ rows });
        const upRow = (i: number, patch: Partial<CargaVagaoRow>) => setRows(calcPerda.rows.map((r, j) => j === i ? { ...r, ...patch } : r));
        const upCarga = (i: number, k: number, patch: Partial<{ itemId: string; pecas: string }>) =>
          upRow(i, { cargas: calcPerda.rows[i].cargas.map((c, m) => m === k ? { ...c, ...patch } : c) });
        return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setCalcPerda(null)}>
          <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><Calculator className="w-5 h-5 text-amber-600" /> Calcular perda — vagões descarregados</h2>
            <p className="text-xs text-muted-foreground mt-1">Defina a carga dos vagões descarregados. <b>Cheio</b> = 1 produto; <b>meiado</b> = adicione mais de um produto. Perda = descarregado − apontado, por produto.</p>
            <div className="mt-4 space-y-2">
              {calcPerda.rows.map((row, i) => (
                <div key={i} className="rounded-lg border border-border p-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <select value={row.veiculo} onChange={(e) => upRow(i, { veiculo: e.target.value as "VAGAO" | "VAGONETA" })} className="h-8 rounded-md border border-border px-1.5 text-xs bg-card">
                      <option value="VAGAO">Vagão</option><option value="VAGONETA">Vagoneta</option>
                    </select>
                    <input inputMode="numeric" placeholder="nº" value={row.nVagoes} onChange={(e) => upRow(i, { nVagoes: e.target.value })} className="h-8 w-20 rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card" />
                    <span className="text-xs text-muted-foreground">vagões, cada um com:</span>
                    <div className="flex-1" />
                    {calcPerda.rows.length > 1 && <button type="button" onClick={() => setRows(calcPerda.rows.filter((_, j) => j !== i))} className="text-muted-foreground/60 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>}
                  </div>
                  {row.cargas.map((c, k) => (
                    <div key={k} className="flex items-center gap-2 pl-1">
                      <select value={c.itemId} onChange={(e) => { const id = e.target.value; const cap = capacidades[id]?.[row.veiculo]; upCarga(i, k, { itemId: id, ...(!c.pecas && cap != null ? { pecas: String(cap) } : {}) }); }} className="h-8 flex-1 min-w-0 rounded-md border border-border px-1.5 text-xs bg-card">
                        <option value="">Produto…</option>
                        {ctxProds.map((p) => <option key={p.itemId} value={p.itemId}>{p.descricao}</option>)}
                      </select>
                      <input inputMode="numeric" placeholder="peças/vagão" value={c.pecas} onChange={(e) => upCarga(i, k, { pecas: e.target.value })} className="h-8 w-28 rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card" />
                      {row.cargas.length > 1 && <button type="button" onClick={() => upRow(i, { cargas: row.cargas.filter((_, m) => m !== k) })} className="text-muted-foreground/60 hover:text-red-500"><X className="w-3.5 h-3.5" /></button>}
                    </div>
                  ))}
                  <button type="button" onClick={() => upRow(i, { cargas: [...row.cargas, { itemId: "", pecas: "" }] })} className="text-[11px] text-amber-600 hover:underline pl-1">+ produto (meiado)</button>
                </div>
              ))}
              <button type="button" onClick={() => setRows([...calcPerda.rows, { veiculo: "VAGAO", nVagoes: "", cargas: [{ itemId: "", pecas: "" }] }])} className="inline-flex items-center gap-1 text-xs text-cyan-600 hover:underline"><Plus className="w-3.5 h-3.5" /> Adicionar vagão</button>
            </div>
            <div className="mt-4 rounded-lg border border-border overflow-hidden">
              <div className="grid grid-cols-[1fr_5rem_5rem_5rem_3.5rem] gap-2 px-3 py-1.5 bg-muted text-[11px] font-semibold text-muted-foreground uppercase">
                <span>Produto</span><span className="text-right">Descarreg.</span><span className="text-right">Apontado</span><span className="text-right">Perda</span><span className="text-right">%</span>
              </div>
              {ctxProds.map((p) => {
                const d = desc[p.itemId] ?? 0;
                const ap = p.ap;
                const perda = Math.max(0, Math.round((d - ap) * 1000) / 1000);
                // % de perda sobre o APONTADO REAL, não sobre o descarregado/planejado.
                const pct = ap > 0 && perda > 0 ? `${(perda / ap * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—";
                return (
                  <div key={p.itemId} className="grid grid-cols-[1fr_5rem_5rem_5rem_3.5rem] gap-2 px-3 py-1.5 items-center border-t border-border/60 text-xs tabular-nums">
                    <span className="text-foreground truncate">{p.descricao}</span>
                    <span className="text-right text-muted-foreground">{d.toLocaleString("pt-BR")}</span>
                    <span className="text-right text-muted-foreground">{ap.toLocaleString("pt-BR")}</span>
                    <span className="text-right font-medium text-amber-600">{perda.toLocaleString("pt-BR")}</span>
                    <span className="text-right text-amber-600">{pct}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button onClick={() => setCalcPerda(null)} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
              <button onClick={aplicarCalcPerda} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-amber-700">
                <CheckCircle2 className="w-4 h-4" /> Aplicar perda
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Planejamento por transporte — vagões carregados → quantidade planejada da OP */}
      {calcPlan && novo && area && (() => {
        const total = descarregadoPorProduto(calcPlan.rows);
        const setRows = (rows: CargaVagaoRow[]) => setCalcPlan({ rows });
        const upRow = (i: number, patch: Partial<CargaVagaoRow>) => setRows(calcPlan.rows.map((r, j) => j === i ? { ...r, ...patch } : r));
        const upCarga = (i: number, k: number, patch: Partial<{ itemId: string; pecas: string }>) =>
          upRow(i, { cargas: calcPlan.rows[i].cargas.map((c, m) => m === k ? { ...c, ...patch } : c) });
        // Produtos que apareceram na calculadora (preserva ordem de inserção).
        const itensPreview = Array.from(new Set(calcPlan.rows.flatMap((r) => r.cargas.map((c) => c.itemId)).filter(Boolean)));
        return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={() => setCalcPlan(null)}>
          <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><Calculator className="w-5 h-5 text-amber-600" /> Planejar por transporte</h2>
            <p className="text-xs text-muted-foreground mt-1">Defina a carga dos vagões/vagonetas. <b>Cheio</b> = 1 produto; <b>meiado</b> = adicione mais de um produto. O total (nº × peças/vagão) vira a quantidade planejada da OP.</p>
            <div className="mt-4 space-y-2">
              {calcPlan.rows.map((row, i) => (
                <div key={i} className="rounded-lg border border-border p-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <select value={row.veiculo} onChange={(e) => upRow(i, { veiculo: e.target.value as "VAGAO" | "VAGONETA" })} className="h-8 rounded-md border border-border px-1.5 text-xs bg-card">
                      <option value="VAGAO">Vagão</option><option value="VAGONETA">Vagoneta</option>
                    </select>
                    <input inputMode="numeric" placeholder="nº" value={row.nVagoes} onChange={(e) => upRow(i, { nVagoes: e.target.value })} className="h-8 w-20 rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card" />
                    <span className="text-xs text-muted-foreground">vagões, cada um com:</span>
                    <div className="flex-1" />
                    {calcPlan.rows.length > 1 && <button type="button" onClick={() => setRows(calcPlan.rows.filter((_, j) => j !== i))} className="text-muted-foreground/60 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>}
                  </div>
                  {row.cargas.map((c, k) => (
                    <div key={k} className="flex items-center gap-2 pl-1">
                      <select value={c.itemId} onChange={(e) => { const id = e.target.value; const cap = capacidades[id]?.[row.veiculo]; upCarga(i, k, { itemId: id, ...(!c.pecas && cap != null ? { pecas: String(cap) } : {}) }); }} className="h-8 flex-1 min-w-0 rounded-md border border-border px-1.5 text-xs bg-card">
                        <option value="">Produto…</option>
                        {area.produtos.map((p) => <option key={p.id} value={p.id}>{p.codigo} · {p.descricao}</option>)}
                      </select>
                      <input inputMode="numeric" placeholder="peças/vagão" value={c.pecas} onChange={(e) => upCarga(i, k, { pecas: e.target.value })} className="h-8 w-28 rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card" />
                      {row.cargas.length > 1 && <button type="button" onClick={() => upRow(i, { cargas: row.cargas.filter((_, m) => m !== k) })} className="text-muted-foreground/60 hover:text-red-500"><X className="w-3.5 h-3.5" /></button>}
                    </div>
                  ))}
                  <button type="button" onClick={() => upRow(i, { cargas: [...row.cargas, { itemId: "", pecas: "" }] })} className="text-[11px] text-amber-600 hover:underline pl-1">+ produto (meiado)</button>
                </div>
              ))}
              <button type="button" onClick={() => setRows([...calcPlan.rows, { veiculo: "VAGAO", nVagoes: "", cargas: [{ itemId: "", pecas: "" }] }])} className="inline-flex items-center gap-1 text-xs text-cyan-600 hover:underline"><Plus className="w-3.5 h-3.5" /> Adicionar vagão</button>
            </div>
            {itensPreview.length > 0 && (
              <div className="mt-4 rounded-lg border border-border overflow-hidden">
                <div className="grid grid-cols-[1fr_6rem_8rem] gap-2 px-3 py-1.5 bg-muted text-[11px] font-semibold text-muted-foreground uppercase">
                  <span>Produto</span><span className="text-right">Peças</span><span className="text-right">Planejado</span>
                </div>
                {itensPreview.map((itemId) => {
                  const prod = area.produtos.find((p) => p.id === itemId);
                  if (!prod) return null;
                  const pecas = total[itemId] ?? 0;
                  const linha = novo.linhas.find((l) => l.itemId === itemId);
                  const unidadeId = linha?.unidadeId ?? unidadePadrao(area, prod);
                  const un = prod.unidades.find((u) => u.id === unidadeId);
                  const fator = un?.fator && un.fator > 0 ? un.fator : 1;
                  const qtd = Math.round((pecas / fator) * 1000) / 1000;
                  return (
                    <div key={itemId} className="grid grid-cols-[1fr_6rem_8rem] gap-2 px-3 py-1.5 items-center border-t border-border/60 text-xs tabular-nums">
                      <span className="text-foreground truncate">{prod.descricao}</span>
                      <span className="text-right text-muted-foreground">{pecas.toLocaleString("pt-BR")}</span>
                      <span className="text-right font-medium text-cyan-600">{qtd.toLocaleString("pt-BR")} {un?.sigla ?? ""}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-5 flex items-center justify-end gap-2">
              <button onClick={() => setCalcPlan(null)} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
              <button onClick={aplicarCalcPlan} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-cyan-700">
                <CheckCircle2 className="w-4 h-4" /> Aplicar planejamento
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Popup Ajuste — saldos de produção do fluxo por estado (WIPs + acabado), contados no veículo do pátio */}
      {saldoPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSaldoPopup(false)}>
          <div className="w-full max-w-6xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><Boxes className="w-5 h-5 text-amber-600" /> Saldo de produção</h2>
              <button onClick={() => setSaldoPopup(false)} className="text-muted-foreground hover:text-foreground text-sm">Fechar ✕</button>
            </div>
            <p className="text-xs text-muted-foreground mt-1">Produto em processo e acabado por estado, contado como no pátio (vagonetas/vagões/paletes + sobras). O ajuste de saldo (inventário) é lançado pelo botão de cada estado.</p>
            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
              {ESTADOS_POPUP.map((est) => (
                <div key={est} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{ESTADO_LABEL[est] ?? est}</p>
                    <button onClick={() => abrirAjuste(est)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 dark:border-amber-500/40 px-2 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30" title="Ajustar saldo (inventário)">
                      <Calculator className="w-3 h-3" /> Ajuste
                    </button>
                  </div>
                  <div className="space-y-2">
                    <EstoqueLista linhas={saldosWip[est] ?? null} estado={est} capacidades={capacidades} nomeCompleto vazio="Sem saldo neste estado." />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal AJUSTE de saldo (inventário): contagem física por produto (WIP ou acabado) */}
      {ajuste && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setAjuste(null)}>
          <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2"><Calculator className="w-5 h-5 text-amber-600" /> Ajuste de saldo — {ajuste.estado === "ACABADO" ? "Produto acabado" : `PEP ${ESTADO_LABEL[ajuste.estado] ?? ajuste.estado}`}</h2>
            <p className="text-xs text-muted-foreground mt-1">
              {ajuste.estado === "ACABADO"
                ? "Contagem física (inventário) por palete. Linhas não preenchidas não são alteradas; digite 0 para zerar."
                : <>Contagem física (inventário) pelos vagões do pátio: <b>cheio</b> = 1 produto; <b>meiado</b> = adicione mais de um produto. Sobras fora de vagão entram em <b>Avulsas</b>. Produto sem contagem não é alterado; digite 0 nas avulsas para zerar.</>}
              {" "}O ajuste gera um inventário rastreável em Suprimentos.
            </p>
            {ajuste.linhas === null ? (
              <p className="mt-4 text-xs text-muted-foreground flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando saldos…</p>
            ) : ajuste.linhas.length === 0 ? (
              <p className="mt-4 text-xs text-muted-foreground">Nenhum produto neste fluxo.</p>
            ) : ajuste.estado === "ACABADO" ? (
              /* ACABADO: contagem POR PALETE (nº × pç/palete) + peças avulsas. */
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border">
                      <th className="py-1.5 pr-2 font-medium">Produto</th>
                      <th className="py-1.5 px-2 font-medium text-right">Sistema</th>
                      <th className="py-1.5 px-2 font-medium text-center" colSpan={2}>Contagem</th>
                      <th className="py-1.5 px-2 font-medium text-right">Físico (pç)</th>
                      <th className="py-1.5 pl-2 font-medium text-right">Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ajuste.linhas.map((l, i) => {
                      const cap = capAjuste(l, ajuste.estado);
                      const cheios = cap > 0 ? Math.trunc(l.saldoSistema / cap) : 0;
                      const sobra = cap > 0 ? l.saldoSistema - cheios * cap : 0;
                      const contada = linhaContada(l, {});
                      const fisico = fisicoAjuste(l, ajuste, {});
                      const diff = fisico - l.saldoSistema;
                      const setLinha = (patch: Partial<AjusteLinha>) =>
                        setAjuste((a) => a && { ...a, linhas: a.linhas!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                      return (
                        <tr key={l.produtoItemId} className="border-b border-border/60">
                          <td className="py-2 pr-2 text-foreground font-medium">{l.descricao}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-muted-foreground whitespace-nowrap">
                            {l.saldoSistema.toLocaleString("pt-BR")} pç
                            {cap > 0 && <span className="block text-[10px]">{cheios.toLocaleString("pt-BR")} {cheios === 1 ? "palete" : "paletes"}{sobra !== 0 ? ` + ${sobra.toLocaleString("pt-BR")} pç` : ""}</span>}
                          </td>
                          {cap > 0 ? (
                            <td className="py-2 px-2">
                              <div className="flex items-center gap-1">
                                <input inputMode="decimal" value={l.veiculos} onChange={(e) => setLinha({ veiculos: e.target.value })} placeholder="nº"
                                  className="w-14 h-8 rounded-lg border border-border px-2 text-xs bg-card text-right tabular-nums" />
                                <span className="text-[10px] text-muted-foreground whitespace-nowrap">paletes ({cap.toLocaleString("pt-BR")}/palete)</span>
                              </div>
                            </td>
                          ) : (
                            <td className="py-2 px-2 text-[10px] text-muted-foreground">sem pç/palete cadastrado</td>
                          )}
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-1">
                              <input inputMode="decimal" value={l.pecas} onChange={(e) => setLinha({ pecas: e.target.value })} placeholder="pç"
                                className="w-20 h-8 rounded-lg border border-border px-2 text-xs bg-card text-right tabular-nums" />
                              <span className="text-[10px] text-muted-foreground">pç</span>
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{contada ? fisico.toLocaleString("pt-BR") : "—"}</td>
                          <td className={cn("py-2 pl-2 text-right tabular-nums font-medium whitespace-nowrap", !contada ? "text-muted-foreground" : diff > 0 ? "text-success" : diff < 0 ? "text-destructive" : "text-muted-foreground")}>
                            {contada ? `${diff > 0 ? "+" : ""}${diff.toLocaleString("pt-BR")}` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (() => {
              /* WIP: contagem POR VAGÃO como a calculadora de perda — linhas de
                 vagão/vagoneta (cheio = 1 produto; meiado = 2+) + avulsas por produto. */
              const cont = contadoAjusteRows(ajuste);
              const setRows = (rows: CargaVagaoRow[]) => setAjuste((a) => a && { ...a, rows });
              const upRow = (i: number, patch: Partial<CargaVagaoRow>) => setRows(ajuste.rows.map((r, j) => j === i ? { ...r, ...patch } : r));
              const upCarga = (i: number, k: number, patch: Partial<{ itemId: string; pecas: string }>) =>
                upRow(i, { cargas: ajuste.rows[i].cargas.map((c, m) => m === k ? { ...c, ...patch } : c) });
              const veiculoPadrao = VEICULO_POR_ESTADO[ajuste.estado] ?? "VAGAO";
              return (
                <>
                  <div className="mt-4 space-y-2">
                    {ajuste.rows.map((row, i) => (
                      <div key={i} className="rounded-lg border border-border p-2.5 space-y-2">
                        <div className="flex items-center gap-2">
                          <select value={row.veiculo} onChange={(e) => upRow(i, { veiculo: e.target.value as "VAGAO" | "VAGONETA" })} className="h-8 rounded-md border border-border px-1.5 text-xs bg-card">
                            <option value="VAGAO">Vagão</option><option value="VAGONETA">Vagoneta</option>
                          </select>
                          <input inputMode="numeric" placeholder="nº" value={row.nVagoes} onChange={(e) => upRow(i, { nVagoes: e.target.value })} className="h-8 w-20 rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card" />
                          <span className="text-xs text-muted-foreground">{row.veiculo === "VAGONETA" ? "vagonetas" : "vagões"}, cada um com:</span>
                          <div className="flex-1" />
                          {ajuste.rows.length > 1 && <button type="button" onClick={() => setRows(ajuste.rows.filter((_, j) => j !== i))} className="text-muted-foreground/60 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>}
                        </div>
                        {row.cargas.map((c, k) => (
                          <div key={k} className="flex items-center gap-2 pl-1">
                            <select value={c.itemId} onChange={(e) => { const id = e.target.value; const cap = capacidades[id]?.[row.veiculo]; upCarga(i, k, { itemId: id, ...(!c.pecas && cap != null ? { pecas: String(cap) } : {}) }); }} className="h-8 flex-1 min-w-0 rounded-md border border-border px-1.5 text-xs bg-card">
                              <option value="">Produto…</option>
                              {ajuste.linhas!.map((p) => <option key={p.produtoItemId} value={p.produtoItemId}>{p.descricao}</option>)}
                            </select>
                            <input inputMode="numeric" placeholder="peças/vagão" value={c.pecas} onChange={(e) => upCarga(i, k, { pecas: e.target.value })} className="h-8 w-28 rounded-md border border-border px-2 text-xs text-right tabular-nums bg-card" />
                            {row.cargas.length > 1 && <button type="button" onClick={() => upRow(i, { cargas: row.cargas.filter((_, m) => m !== k) })} className="text-muted-foreground/60 hover:text-red-500"><X className="w-3.5 h-3.5" /></button>}
                          </div>
                        ))}
                        <button type="button" onClick={() => upRow(i, { cargas: [...row.cargas, { itemId: "", pecas: "" }] })} className="text-[11px] text-amber-600 hover:underline pl-1">+ produto (meiado)</button>
                      </div>
                    ))}
                    <button type="button" onClick={() => setRows([...ajuste.rows, { veiculo: veiculoPadrao, nVagoes: "", cargas: [{ itemId: "", pecas: "" }] }])} className="inline-flex items-center gap-1 text-xs text-cyan-600 hover:underline"><Plus className="w-3.5 h-3.5" /> Adicionar vagão</button>
                  </div>
                  <div className="mt-4 rounded-lg border border-border overflow-hidden">
                    <div className="grid grid-cols-[1fr_6rem_5rem_5.5rem_5rem_5rem] gap-2 px-3 py-1.5 bg-muted text-[11px] font-semibold text-muted-foreground uppercase">
                      <span>Produto</span><span className="text-right">Sistema</span><span className="text-right">Vagões</span><span className="text-right">Avulsas</span><span className="text-right">Físico</span><span className="text-right">Diferença</span>
                    </div>
                    {ajuste.linhas.map((l, i) => {
                      const cap = capAjuste(l, ajuste.estado);
                      const cheios = cap > 0 ? Math.trunc(l.saldoSistema / cap) : 0;
                      const sobra = cap > 0 ? l.saldoSistema - cheios * cap : 0;
                      const contada = linhaContada(l, cont);
                      const fisico = fisicoAjuste(l, ajuste, cont);
                      const diff = fisico - l.saldoSistema;
                      const setLinha = (patch: Partial<AjusteLinha>) =>
                        setAjuste((a) => a && { ...a, linhas: a.linhas!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                      return (
                        <div key={l.produtoItemId} className="grid grid-cols-[1fr_6rem_5rem_5.5rem_5rem_5rem] gap-2 px-3 py-1.5 items-center border-t border-border/60 text-xs tabular-nums">
                          <span className="text-foreground truncate" title={l.descricao}>{l.descricao}</span>
                          <span className="text-right text-muted-foreground whitespace-nowrap">
                            {l.saldoSistema.toLocaleString("pt-BR")} pç
                            {cap > 0 && <span className="block text-[10px]">{cheios.toLocaleString("pt-BR")} {VEICULO_LABEL[veiculoPadrao][Math.abs(cheios) === 1 ? 0 : 1]}{sobra !== 0 ? ` + ${sobra.toLocaleString("pt-BR")} pç` : ""}</span>}
                          </span>
                          <span className="text-right text-muted-foreground">{(cont[l.produtoItemId] ?? 0) > 0 ? (cont[l.produtoItemId] ?? 0).toLocaleString("pt-BR") : "—"}</span>
                          <input inputMode="decimal" value={l.pecas} onChange={(e) => setLinha({ pecas: e.target.value })} placeholder="pç"
                            className="h-7 w-full rounded-md border border-border px-1.5 text-xs bg-card text-right tabular-nums" />
                          <span className="text-right">{contada ? fisico.toLocaleString("pt-BR") : "—"}</span>
                          <span className={cn("text-right font-medium", !contada ? "text-muted-foreground" : diff > 0 ? "text-success" : diff < 0 ? "text-destructive" : "text-muted-foreground")}>
                            {contada ? `${diff > 0 ? "+" : ""}${diff.toLocaleString("pt-BR")}` : "—"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Data da contagem</label>
                <DatePicker value={ajuste.data} onChange={(v) => setAjuste((a) => a && { ...a, data: v })} className="w-full" />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Observações</label>
                <input value={ajuste.obs} onChange={(e) => setAjuste((a) => a && { ...a, obs: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border px-3 text-sm bg-card" placeholder="Motivo do ajuste (opcional)" />
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button onClick={() => setAjuste(null)} className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">Cancelar</button>
              <button onClick={salvarAjusteWip} disabled={salvandoAjuste || ajuste.linhas === null} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50">
                {salvandoAjuste ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Aplicar ajuste
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Visão em LISTA: OPs agrupadas por dia (cabeçalho de data + linhas); com
// "Agrupar por área" ligado, empilha um 2º agrupamento por área dentro do dia.
function ListaPorDia({ ops, carregando, escopo, soAbertas, agruparArea, agruparData, ordemAreas, onAbrir, onEditar, onExcluir, onApontar }: {
  ops: BoardOP[]; carregando: boolean;
  escopo: "area" | "todas"; // segue a ABA selecionada (área ou "Todas as áreas")
  soAbertas: boolean; agruparArea: boolean; agruparData: boolean; ordemAreas: string[];
  onAbrir: (id: string) => void; onEditar: (o: BoardOP) => void; onExcluir: (o: BoardOP) => void; onApontar: (o: BoardOP) => void;
}) {
  // Excluir OP concluída é só para ADMIN (o servidor estorna o apontamento em cascata).
  const { user } = useSession();
  const perfilAdmin = user?.perfil === "ADMIN";
  const fmtDiaTitulo = (dia: string) => {
    const d = new Date(`${dia}T12:00:00`);
    return d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
  };
  const visiveis = soAbertas ? ops.filter((o) => o.etapaStatus !== "CONCLUIDA") : ops;
  // Agrupado por data: cabeçalho por dia (mais recente primeiro). Sem agrupar:
  // lista corrida ordenada por dia desc, com a DATA como coluna em cada linha.
  const grupos: [string | null, BoardOP[]][] = agruparData
    ? (() => {
        const m = new Map<string, BoardOP[]>();
        for (const o of visiveis) { const k = o.dia ?? "—"; (m.get(k) ?? m.set(k, []).get(k)!).push(o); }
        return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0])) as [string | null, BoardOP[]][];
      })()
    : [[null, [...visiveis].sort((a, b) => (b.dia ?? "").localeCompare(a.dia ?? "") || b.numero.localeCompare(a.numero))]];
  const fmtDiaCurto = (dia?: string) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : "—");

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Contador e Nova OP moram na linha das abas. */}
      {/* Cabeçalho das COLUNAS (larguras casadas com as linhas) */}
      {!carregando && visiveis.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-1.5 border-b border-border bg-muted/60 text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
          {!agruparData && <span className="w-12 shrink-0">Data</span>}
          <span className="w-20 shrink-0">OP</span>
          {escopo === "todas" && !agruparArea && <span className="hidden sm:block w-32 shrink-0 text-center">Área</span>}
          <span className="flex-1 min-w-0">Produto</span>
          <span className="w-44 shrink-0">Quantidade</span>
          <span className="hidden lg:block w-44 shrink-0">Responsável</span>
          <span className="hidden lg:block w-14 shrink-0">Equipe</span>
          <span className="hidden xl:block w-28 shrink-0">Período</span>
          <span className="w-24 shrink-0">Status</span>
          <span className="w-40 shrink-0" />
        </div>
      )}
      {carregando ? (
        <p className="text-xs text-muted-foreground flex items-center gap-1.5 p-4"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…</p>
      ) : visiveis.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <Factory className="w-6 h-6 text-cyan-400 mb-1.5" />
          <p className="text-xs text-muted-foreground">{soAbertas ? "Nenhuma OP aberta." : "Nenhuma OP."}</p>
        </div>
      ) : grupos.map(([dia, lista]) => {
        // 2º agrupamento (opcional): por área dentro do dia, na ordem do fluxo.
        const subgrupos: [string | null, BoardOP[]][] = agruparArea && escopo === "todas"
          ? (() => {
              const m = new Map<string, BoardOP[]>();
              for (const o of lista) { const k = o.areaNome ?? "—"; (m.get(k) ?? m.set(k, []).get(k)!).push(o); }
              const pos = (nome: string) => { const i = ordemAreas.indexOf(nome); return i === -1 ? 999 : i; };
              return Array.from(m.entries()).sort((a, b) => pos(a[0]) - pos(b[0])).map(([k, v]) => [k, v] as [string, BoardOP[]]);
            })()
          : [[null, lista]];
        return (
        <div key={dia ?? "_corrida"}>
          {dia !== null && (
            <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-1.5 bg-muted/70 border-b border-border text-xs font-semibold text-muted-foreground capitalize">
              <span>{dia === "—" ? "Sem data" : fmtDiaTitulo(dia)}</span>
              <span className="text-[10px] font-medium text-muted-foreground/70">{lista.length} OP{lista.length === 1 ? "" : "s"}</span>
            </div>
          )}
          {subgrupos.map(([areaNome, opsArea]) => {
          const corSub = areaNome !== null ? corArea(ordemAreas.indexOf(areaNome)) : null;
          return (
          <div key={areaNome ?? "_"}>
          {areaNome !== null && corSub && (
            <div className={cn("flex items-center justify-between px-4 py-1 border-b border-border/60 text-[11px] font-semibold", corSub.chip)}>
              <span className="inline-flex items-center gap-1.5"><span className={cn("inline-block w-2 h-2 rounded-full", corSub.dot)} /> {areaNome === "—" ? "Sem área" : areaNome}</span>
              <span className="text-[10px] font-medium text-muted-foreground/70">{opsArea.length} OP{opsArea.length === 1 ? "" : "s"}</span>
            </div>
          )}
          {opsArea.map((o) => {
            const concl = o.etapaStatus === "CONCLUIDA";
            const qtdTxt = o.produtos.length > 1
              ? o.produtos.map((p) => `${fmtQtdLinha(p)}${p.unidade ? ` ${p.unidade}` : ""}`).join(" · ")
              : `${o.produtos[0] ? fmtQtdLinha(o.produtos[0]) : fmtQtd(Number(o.quantidade))} ${o.produtos[0]?.unidade ?? o.unidade ?? ""}`.trim();
            return (
              // COLUNAS de verdade (larguras fixas alinhadas ao cabeçalho) — nada amontoado.
              <div key={o.id} className="flex items-center gap-3 px-4 py-2 border-b border-border/50 hover:bg-muted/40 text-sm">
                {dia === null && <span className="w-12 shrink-0 text-[11px] tabular-nums text-muted-foreground">{fmtDiaCurto(o.dia)}</span>}
                <button onClick={() => onAbrir(o.id)} className="font-mono text-[11px] text-muted-foreground hover:text-cyan-600 w-20 shrink-0 text-left">{o.numero}</button>
                {escopo === "todas" && areaNome === null && (
                  <span className={cn("hidden sm:inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium shrink-0 w-32 justify-center truncate", o.areaNome ? corArea(ordemAreas.indexOf(o.areaNome)).chip : "bg-muted text-muted-foreground")} title={o.areaNome ?? "—"}>{o.areaNome ?? "—"}</span>
                )}
                <span className="min-w-0 flex-1 text-foreground font-medium truncate">{o.produtos.length > 1 ? `${o.produtos.length} produtos` : (o.produto ?? "—")}</span>
                <span className="w-44 shrink-0 text-[11px] text-muted-foreground tabular-nums truncate" title={qtdTxt}>{qtdTxt}</span>
                <span className="hidden lg:block w-44 shrink-0 text-[11px] text-muted-foreground truncate" title={o.responsavel ?? undefined}>{o.responsavel ? `👤 ${o.responsavel}` : "—"}</span>
                <span className="hidden lg:block w-14 shrink-0 text-[11px] text-muted-foreground" title={(o.equipe ?? []).map((e) => e.nome).join(", ") || undefined}>{(o.equipe?.length ?? 0) > 0 ? `👥 ${o.equipe!.length}` : "—"}</span>
                <span className="hidden xl:block w-28 shrink-0 text-[11px] text-muted-foreground tabular-nums">
                  {(() => {
                    // Período previsto da OP: "07:00 - 19:00".
                    const hh = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : null);
                    const ini = hh(o.inicioPrevisto), fim = hh(o.fimPrevisto);
                    return ini && fim ? `${ini} - ${fim}` : (fim ?? ini ?? "—");
                  })()}
                </span>
                <span className="w-24 shrink-0 flex justify-start">
                  <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium", ETAPA_STATUS[o.etapaStatus] ?? "bg-muted")}>
                    {concl ? "concluída" : o.etapaStatus === "EM_EXECUCAO" ? "em execução" : "pendente"}
                  </span>
                </span>
                <div className="flex items-center justify-end gap-1.5 shrink-0 w-40">
                  <button onClick={() => onEditar(o)} className="text-muted-foreground hover:text-cyan-600" title={concl ? "Corrigir OP (estorna o apontamento)" : "Editar OP"}><Pencil className="w-3.5 h-3.5" /></button>
                  <Link href={`/pcp/ordens/${o.id}/imprimir`} className="text-muted-foreground hover:text-cyan-600" title="Imprimir OP"><Printer className="w-3.5 h-3.5" /></Link>
                  {(!concl || perfilAdmin) && <button onClick={() => onExcluir(o)} className="text-muted-foreground hover:text-danger" title={concl ? "Excluir OP (admin — estorna o apontamento)" : "Excluir OP"}><Trash2 className="w-3.5 h-3.5" /></button>}
                  {!concl && (
                    <button onClick={() => onApontar(o)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700">
                      <CheckCircle2 className="w-3 h-3" /> Apontar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          </div>
          );
          })}
        </div>
        );
      })}
    </div>
  );
}

// Card de OP do board — reusado na coluna da área e na visão "Todas as áreas".
function CardOP({ o, podeExcluirConcluida, onAbrir, onEditar, onExcluir, onApontar }: {
  o: BoardOP; podeExcluirConcluida: boolean;
  onAbrir: (id: string) => void; onEditar: (o: BoardOP) => void; onExcluir: (o: BoardOP) => void; onApontar: (o: BoardOP) => void;
}) {
  const concl = o.etapaStatus === "CONCLUIDA";
  return (
    <div className={cn("rounded-lg border bg-card p-2.5", concl ? "border-success/30" : "border-border")}>
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => onAbrir(o.id)} className="font-mono text-[11px] text-muted-foreground hover:text-cyan-600">{o.numero}</button>
        <div className="flex items-center gap-1.5 shrink-0">
          <button onClick={(e) => { e.stopPropagation(); onEditar(o); }} className="text-muted-foreground hover:text-cyan-600" title={concl ? "Corrigir OP (estorna o apontamento)" : "Editar OP"}><Pencil className="w-3.5 h-3.5" /></button>
          <Link href={`/pcp/ordens/${o.id}/imprimir`} onClick={(e) => e.stopPropagation()} className="text-muted-foreground hover:text-cyan-600" title="Imprimir OP"><Printer className="w-3.5 h-3.5" /></Link>
          {(!concl || podeExcluirConcluida) && <button onClick={(e) => { e.stopPropagation(); onExcluir(o); }} className="text-muted-foreground hover:text-danger" title={concl ? "Excluir OP (admin — estorna o apontamento)" : "Excluir OP"}><Trash2 className="w-3.5 h-3.5" /></button>}
          <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium", ETAPA_STATUS[o.etapaStatus] ?? "bg-muted")}>
            {o.etapaStatus === "CONCLUIDA" ? "concluída" : o.etapaStatus === "EM_EXECUCAO" ? "em execução" : "pendente"}
          </span>
        </div>
      </div>
      {o.produtos.length > 1 ? (
        <p className="text-sm font-medium text-foreground mt-1 truncate">{o.produtos.length} produtos</p>
      ) : (
        <p className="text-sm font-medium text-foreground mt-1 truncate">{o.produto ?? "—"}</p>
      )}
      <p className="text-[11px] text-muted-foreground">
        {o.produtos.length > 1
          ? o.produtos.map((p) => `${fmtQtdLinha(p)}${p.unidade ? ` ${p.unidade}` : ""}`).join(" · ")
          : `${o.produtos[0] ? fmtQtdLinha(o.produtos[0]) : fmtQtd(Number(o.quantidade))} ${o.produtos[0]?.unidade ?? o.unidade ?? ""}`}
      </p>
      {(o.responsavel || o.fimPrevisto || (o.equipe?.length ?? 0) > 0) && (
        <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
          {o.responsavel && <span>👤 {o.responsavel}</span>}
          {(o.equipe?.length ?? 0) > 0 && <span title={o.equipe!.map((e) => e.nome).join(", ")}>{o.responsavel ? " · " : ""}👥 {o.equipe!.length} pessoa(s)</span>}
          {(o.responsavel || (o.equipe?.length ?? 0) > 0) && o.fimPrevisto && " · "}
          {o.fimPrevisto && <span>até {new Date(o.fimPrevisto).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
        </p>
      )}
      {o.criadoPor && <p className="text-[10px] text-muted-foreground/70 truncate">Programado: {o.criadoPor}</p>}
      {!concl && (
        <button onClick={() => onApontar(o)}
          className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5" /> Apontar / Concluir
        </button>
      )}
    </div>
  );
}

// Coluna do board (Entrada / OPs / Saída), cada uma com a sua cor.
const COR_BOARD: Record<string, { topo: string; titulo: string; head: string }> = {
  amber:   { topo: "border-t-amber-400",   titulo: "text-amber-700 dark:text-amber-400",     head: "bg-amber-50/50 dark:bg-amber-950/20" },
  cyan:    { topo: "border-t-cyan-500",    titulo: "text-cyan-700 dark:text-cyan-400",       head: "bg-cyan-50/50 dark:bg-cyan-950/20" },
  emerald: { topo: "border-t-emerald-500", titulo: "text-emerald-700 dark:text-emerald-400", head: "bg-emerald-50/50 dark:bg-emerald-950/20" },
};
function ColBoard({ titulo, icon, acao, cor = "cyan", children }: { titulo: string; icon?: React.ReactNode; acao?: React.ReactNode; cor?: "amber" | "cyan" | "emerald"; children: React.ReactNode }) {
  const c = COR_BOARD[cor] ?? COR_BOARD.cyan;
  return (
    <div className={cn("rounded-xl border border-border border-t-2 bg-muted/20 flex flex-col min-h-[10rem]", c.topo)}>
      <div className={cn("flex items-center justify-between gap-2 px-3 py-2 border-b border-border rounded-t-[10px]", c.head)}>
        <p className={cn("text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5 min-w-0", c.titulo)}>
          {icon}<span className="truncate">{titulo}</span>
        </p>
        {acao}
      </div>
      <div className="p-2 space-y-2 overflow-y-auto max-h-[calc(100vh-22rem)]">{children}</div>
    </div>
  );
}

// Tabela de consumo previsto do estoque (reusada na criação e no apontamento da OP).
function ConsumoEstoque({ consumo, carregando }: { consumo: ConsumoLinha[] | null; carregando: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-muted/20 overflow-hidden">
      <div className="px-3 py-2 border-b border-border bg-cyan-50/50 dark:bg-cyan-950/20 flex items-center gap-1.5">
        <Boxes className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400" />
        <p className="text-xs font-semibold uppercase tracking-wide text-cyan-700 dark:text-cyan-400">Consumo previsto do estoque</p>
      </div>
      <div className="p-2 max-h-[60vh] overflow-y-auto">
        {carregando && (!consumo || consumo.length === 0) ? (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 p-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Calculando…</p>
        ) : !consumo || consumo.length === 0 ? (
          <p className="text-xs text-muted-foreground p-1">Escolha produto e quantidade para ver o consumo.</p>
        ) : (
          <div className="space-y-1.5">
            {consumo.map((c, i) => (
              <div key={c.itemId ?? i} className={cn("rounded-lg border px-2.5 py-1.5 text-xs bg-card", !c.gerenciavel ? "border-border/60 opacity-70" : c.suficiente ? "border-border" : "border-warning/50 bg-warning/10")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-foreground font-medium truncate">{c.descricao}</span>
                  <span className="tabular-nums shrink-0 text-foreground">{c.consumo.toLocaleString("pt-BR")}{c.unidade ? <span className="text-muted-foreground ml-0.5">{c.unidade}</span> : null}</span>
                </div>
                {c.gerenciavel ? (
                  <>
                    <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px]">
                      <span className={c.suficiente ? "text-success" : "text-warning"}>{c.suficiente ? "✓ suficiente" : "⚠ insuficiente"}</span>
                      <span className="text-muted-foreground tabular-nums">saldo {(c.saldo ?? 0).toLocaleString("pt-BR")}{c.unidade ? ` ${c.unidade}` : ""}</span>
                    </div>
                    {c.local && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground flex items-center gap-1 truncate" title={`Consome do estoque: ${c.local}`}>
                        <MapPin className="w-3 h-3 shrink-0 text-cyan-600 dark:text-cyan-400" /> {c.local}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">não controla estoque</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Lista de saldos de estoque (matéria-prima / PEP / PA), aberta por local.
// `estado` (opcional) adiciona uma tag de estado WIP no produto (só PEP têm estado).
// Veículo em que cada estado de WIP fisicamente circula — é assim que o pátio conta:
// úmido nas VAGONETAS (conformação→secagem), seco/queimado nos VAGÕES, acabado em PALETES.
const VEICULO_POR_ESTADO: Record<string, "VAGONETA" | "VAGAO"> = { UMIDO: "VAGONETA", SECO: "VAGAO", QUEIMADO: "VAGAO" };
const VEICULO_LABEL: Record<string, [string, string]> = { VAGONETA: ["vagoneta", "vagonetas"], VAGAO: ["vagão", "vagões"] };

function EstoqueLista({ linhas, vazio, estado, capacidades, nomeCompleto }: { linhas: EstoqueLinha[] | null; vazio: string; estado?: string | null; capacidades?: Record<string, { VAGONETA?: number; VAGAO?: number }>; nomeCompleto?: boolean }) {
  if (linhas === null) return <p className="text-xs text-muted-foreground flex items-center gap-1.5 p-1"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…</p>;
  if (linhas.length === 0) return vazio ? <p className="text-xs text-muted-foreground p-1">{vazio}</p> : null;
  const veiculo = estado ? VEICULO_POR_ESTADO[estado] : undefined;
  const acabado = estado === "ACABADO";
  // Decomposição física do saldo: veículos COMPLETOS (1 produto, capacidade do
  // cadastro) + sobra em peças. As sobras de 2+ produtos viram o "meiado" no rodapé.
  const fisico = (m: EstoqueLinha): { cheios: number; sobra: number; cap: number } | null => {
    if (!veiculo || !m.produtoItemId) return null;
    const cap = capacidades?.[m.produtoItemId]?.[veiculo];
    if (!cap || cap <= 0) return null;
    const cheios = Math.trunc(m.saldoTotal / cap);
    return { cheios, sobra: Math.round((m.saldoTotal - cheios * cap) * 1000) / 1000, cap };
  };
  const sobras = veiculo
    ? linhas.map((m) => ({ m, f: fisico(m) })).filter((x) => x.f && x.f.sobra > 0)
    : [];
  return (
    <>
      {linhas.map((m) => {
        const f = fisico(m);
        const paletes = acabado && m.pecasPorPalete && m.pecasPorPalete > 0 ? Math.ceil(m.saldoTotal / m.pecasPorPalete) : null;
        return (
        <div key={m.itemId ?? m.descricao} className={cn("rounded-lg border px-3 py-2 text-xs bg-card", m.saldoTotal > 0 ? "border-border" : "border-warning/40 bg-warning/10")}>
          <div className={cn("flex justify-between gap-2", nomeCompleto ? "items-start" : "items-center")}>
            <span className={cn("flex gap-1.5 min-w-0", nomeCompleto ? "flex-wrap items-start" : "items-center")}>
              <span className={cn("text-foreground font-medium", nomeCompleto ? "break-words leading-snug" : "truncate")}>{m.descricao}</span>
              {estado && <span className="shrink-0 inline-flex items-center rounded bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 px-1.5 text-[9px] font-semibold uppercase tracking-wide">{ESTADO_LABEL[estado] ?? estado}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-right">
              {/* Acabado: gerencia-se por PALETE (como é contado no estoque). */}
              {paletes != null ? (
                <>
                  <b className={m.saldoTotal > 0 ? "text-foreground" : "text-warning"}>{paletes.toLocaleString("pt-BR")}</b>
                  <span className="text-muted-foreground ml-1">PLT</span>
                  <span className="block text-[10px] text-muted-foreground">{m.saldoTotal.toLocaleString("pt-BR")} pç</span>
                </>
              ) : f ? (
                <>
                  <b className={m.saldoTotal > 0 ? "text-foreground" : "text-warning"}>{f.cheios.toLocaleString("pt-BR")}</b>
                  <span className="text-muted-foreground ml-1">{VEICULO_LABEL[veiculo!][Math.abs(f.cheios) === 1 ? 0 : 1]}</span>
                  <span className="block text-[10px] text-muted-foreground">
                    {f.sobra !== 0 ? `+ ${f.sobra.toLocaleString("pt-BR")} pç · ` : ""}{m.saldoTotal.toLocaleString("pt-BR")} pç ({f.cap.toLocaleString("pt-BR")}/{VEICULO_LABEL[veiculo!][0]})
                  </span>
                </>
              ) : (
                <>
                  <b className={m.saldoTotal > 0 ? "text-foreground" : "text-warning"}>{m.saldoTotal.toLocaleString("pt-BR")}</b>
                  {m.unidade && <span className="text-muted-foreground ml-1">{m.unidade}</span>}
                </>
              )}
            </span>
          </div>
          {m.locais.length > 0 ? (
            <div className="mt-1 space-y-0.5">
              {m.locais.map((l, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="truncate">{l.localNome}</span>
                  <span className="tabular-nums shrink-0">{l.saldo.toLocaleString("pt-BR")}{m.unidade ? ` ${m.unidade}` : ""}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-warning">Sem saldo</p>
          )}
        </div>
        );
      })}
      {/* Sobras que não fecham veículo: fisicamente andam juntas num MEIADO (2+ materiais). */}
      {sobras.length >= 2 && veiculo && (
        <div className="rounded-lg border border-dashed border-violet-300 dark:border-violet-500/40 bg-violet-50/50 dark:bg-violet-500/10 px-3 py-2 text-[11px] text-violet-700 dark:text-violet-300">
          <b>{VEICULO_LABEL[veiculo][0].charAt(0).toUpperCase() + VEICULO_LABEL[veiculo][0].slice(1)} meiado</b> (sobras):{" "}
          {sobras.map((x) => `${x.f!.sobra.toLocaleString("pt-BR")} pç ${x.m.descricao}`).join(" · ")}
        </div>
      )}
    </>
  );
}
