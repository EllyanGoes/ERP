"use client";

// ── Cobranças Asaas ──────────────────────────────────────────────────────────
// Todas as cobranças enviadas à Asaas (empresa ativa ou grupo) em uma tela:
// situação da cobrança e da NFS-e, links, erros. Clicar na linha abre o painel
// do título (enviar/atualizar/cancelar/reemitir). "Gerar agora" roda a rotina
// diária dos contratos na hora.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import DataTable from "@/components/shared/DataTable";
import EmpresaTag from "@/components/shared/EmpresaTag";
import FiltroPeriodo from "@/components/shared/FiltroPeriodo";
import SelectMenu from "@/components/shared/SelectMenu";
import CobrancaAsaasPainel from "@/components/financeiro/CobrancaAsaasPainel";
import NovaCobrancaAsaas from "@/components/financeiro/NovaCobrancaAsaas";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useFilterBar, FilterBarToggle, FilterBarChips, CHIP_TRIGGER, type FiltroChip } from "@/components/shared/FilterBar";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useSession } from "@/lib/session-context";
import { useTabTitle } from "@/lib/tabs-context";
import { ROTULO_NFSE, ROTULO_STATUS } from "@/lib/asaas/api";
import { formatBRL, formatDate, cn } from "@/lib/utils";
import { Search, ListFilter, FileText, RefreshCw, Loader2, Zap, ExternalLink, AlertTriangle, Settings, Plus } from "lucide-react";

type Linha = {
  id: string; empresaId: string; contaReceberId: string; titulo: string; tituloStatus: string; descricao: string;
  cliente: string | null; clienteEmail: string | null; contrato: { id: string; numero: string; titulo: string } | null;
  vencimento: string | null; valor: number; valorLiquido: number | null; status: string; billingType: string | null; pagoEm: string | null;
  linkFatura: string | null; linkBoleto: string | null; erro: string | null;
  nfseStatus: string | null; nfseNumero: string | null; nfsePdfUrl: string | null; nfseErro: string | null; criadaEm: string;
};
type Integracao = { empresaId: string; ativo: boolean; temChave: boolean; webhook: boolean };

// Grupos de situação (filtro e blocos de totais).
type Grupo = "TODAS" | "AGUARDANDO" | "VENCIDA" | "RECEBIDA" | "ERRO" | "CANCELADA";
const grupoDe = (l: Linha): Exclude<Grupo, "TODAS"> =>
  ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(l.status) ? "RECEBIDA"
  : l.status === "OVERDUE" ? "VENCIDA"
  : l.status === "ERRO" ? "ERRO"
  : l.status === "DELETED" || l.status.startsWith("REFUND") || l.status.startsWith("CHARGEBACK") ? "CANCELADA"
  : "AGUARDANDO";
const ROTULO_GRUPO: Record<Grupo, string> = { TODAS: "Todas", AGUARDANDO: "Aguardando pagamento", VENCIDA: "Vencidas", RECEBIDA: "Recebidas", ERRO: "Com erro", CANCELADA: "Canceladas/estornadas" };
type FiltroNota = "TODAS" | "EMITIDA" | "ERRO" | "PENDENTE" | "SEM";
const ROTULO_NOTA: Record<FiltroNota, string> = { TODAS: "NFS-e: todas", EMITIDA: "Emitida", ERRO: "Com erro", PENDENTE: "Em processamento", SEM: "Sem nota" };
const notaDe = (l: Linha): Exclude<FiltroNota, "TODAS"> =>
  !l.nfseStatus ? "SEM" : l.nfseStatus === "AUTHORIZED" ? "EMITIDA" : l.nfseStatus === "ERROR" ? "ERRO" : "PENDENTE";
const FORMA: Record<string, string> = { UNDEFINED: "A escolher", PIX: "Pix", BOLETO: "Boleto", CREDIT_CARD: "Cartão crédito", DEBIT_CARD: "Cartão débito", TRANSFER: "Transferência" };

const tom = (g: Exclude<Grupo, "TODAS">) =>
  g === "RECEBIDA" ? "bg-success/15 text-success" : g === "VENCIDA" || g === "ERRO" ? "bg-danger/15 text-danger" : g === "CANCELADA" ? "bg-muted text-muted-foreground" : "bg-info/15 text-info";

const inicioMes = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };
const fimMes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10); };

export default function CobrancasAsaasPage() {
  useTabTitle("Cobranças Asaas");
  const { user } = useSession();
  const isAdmin = user?.perfil === "ADMIN";
  const [periodo, setPeriodo] = usePersistedState<{ de: string; ate: string }>("financeiro:cobrancas-asaas:periodo", { de: "", ate: "" });
  const de = periodo.de || inicioMes();
  const ate = periodo.ate || periodo.de || fimMes();
  const [busca, setBusca] = usePersistedState("financeiro:cobrancas-asaas:busca", "");
  const [grupo, setGrupo] = usePersistedState<Grupo>("financeiro:cobrancas-asaas:grupo", "TODAS");
  const [nota, setNota] = usePersistedState<FiltroNota>("financeiro:cobrancas-asaas:nota", "TODAS");
  const bar = useFilterBar("financeiro:cobrancas-asaas:filtros", ["situacao", "nota"]);

  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [integ, setInteg] = useState<Integracao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [detalhe, setDetalhe] = useState<Linha | null>(null);
  const [gerando, setGerando] = useState(false);
  const [nova, setNova] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const j = await fetch(`/api/financeiro/cobrancas-asaas?de=${de}&ate=${ate}`).then((r) => r.json());
      setLinhas(j.data ?? []);
      setInteg(j.integracao ?? []);
    } finally { setCarregando(false); }
  }, [de, ate]);
  useEffect(() => { carregar(); }, [carregar]);

  async function gerarAgora() {
    setGerando(true); setAviso(null);
    try {
      const r = await fetch("/api/financeiro/cobrancas-asaas/gerar", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setAviso({ tipo: "erro", texto: j.error ?? "Falha ao gerar" }); return; }
      const res = (j.data ?? []) as { gerados: { erro?: string }[]; avisos: string[] }[];
      const gerados = res.flatMap((x) => x.gerados);
      const erros = gerados.filter((g) => g.erro).length;
      const avisos = res.flatMap((x) => x.avisos);
      setAviso({
        tipo: erros ? "erro" : "ok",
        texto: res.length === 0
          ? "Nenhuma empresa do escopo com a Asaas ativa."
          : `${gerados.length} cobrança(s) gerada(s)${erros ? `, ${erros} com erro` : ""}${gerados.length === 0 ? " — nenhum contrato vence dentro da antecedência" : ""}.${avisos.length ? ` Avisos: ${avisos.join("; ")}` : ""}`,
      });
      await carregar();
    } finally { setGerando(false); }
  }

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return linhas.filter((l) => {
      if (grupo !== "TODAS" && grupoDe(l) !== grupo) return false;
      if (nota !== "TODAS" && notaDe(l) !== nota) return false;
      if (!q) return true;
      return [l.titulo, l.cliente, l.descricao, l.contrato?.numero, l.nfseNumero].some((v) => (v ?? "").toLowerCase().includes(q));
    });
  }, [linhas, busca, grupo, nota]);

  // Totais do período (imunes aos filtros de situação/nota — clicáveis como no CP).
  const totais = useMemo(() => {
    const t: Record<Exclude<Grupo, "TODAS">, { qtd: number; valor: number }> = {
      AGUARDANDO: { qtd: 0, valor: 0 }, VENCIDA: { qtd: 0, valor: 0 }, RECEBIDA: { qtd: 0, valor: 0 }, ERRO: { qtd: 0, valor: 0 }, CANCELADA: { qtd: 0, valor: 0 },
    };
    for (const l of linhas) { const g = grupoDe(l); t[g].qtd++; t[g].valor += g === "RECEBIDA" ? (l.valorLiquido ?? l.valor) : l.valor; }
    return t;
  }, [linhas]);
  const notasComErro = linhas.filter((l) => notaDe(l) === "ERRO").length;

  const chips: FiltroChip[] = [
    {
      key: "situacao", label: "Situação", icon: <ListFilter className="w-3.5 h-3.5" />,
      ativo: grupo !== "TODAS", limpar: () => setGrupo("TODAS"),
      render: () => (
        <SelectMenu value={grupo} onChange={(v) => setGrupo(v as Grupo)} triggerClassName={cn(CHIP_TRIGGER, "border border-border bg-card")}
          options={(Object.keys(ROTULO_GRUPO) as Grupo[]).map((k) => ({ value: k, label: k === "TODAS" ? "Situação: todas" : ROTULO_GRUPO[k] }))} />
      ),
    },
    {
      key: "nota", label: "NFS-e", icon: <FileText className="w-3.5 h-3.5" />,
      ativo: nota !== "TODAS", limpar: () => setNota("TODAS"),
      render: () => (
        <SelectMenu value={nota} onChange={(v) => setNota(v as FiltroNota)} triggerClassName={cn(CHIP_TRIGGER, "border border-border bg-card")}
          options={(Object.keys(ROTULO_NOTA) as FiltroNota[]).map((k) => ({ value: k, label: ROTULO_NOTA[k] }))} />
      ),
    },
  ];

  const colunas: ColumnDef<Linha>[] = [
    { id: "titulo", header: "Título / Cliente", accessorFn: (l) => l.cliente ?? "", cell: ({ row }) => {
      const l = row.original;
      return (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <EmpresaTag empresaId={l.empresaId} />
            <span className="font-mono text-xs font-semibold text-info">{l.titulo}</span>
            <span className="font-medium text-foreground truncate">{l.cliente ?? "—"}</span>
          </div>
          <p className="text-xs text-muted-foreground truncate max-w-md" title={l.descricao}>{l.descricao}</p>
        </div>
      );
    } },
    { id: "contrato", header: "Contrato", accessorFn: (l) => l.contrato?.numero ?? "", cell: ({ row }) => {
      const c = row.original.contrato;
      return c ? (
        <Link href={`/contratos/${c.id}`} onClick={(e) => e.stopPropagation()} className="font-mono text-xs text-info hover:underline" title={c.titulo}>{c.numero}</Link>
      ) : <span className="text-xs text-muted-foreground">avulsa</span>;
    } },
    { id: "vencimento", header: "Vencimento", accessorFn: (l) => l.vencimento ?? "", cell: ({ row }) => (
      <span className={cn("tabular-nums text-sm", grupoDe(row.original) === "VENCIDA" && "text-danger font-medium")}>{row.original.vencimento ? formatDate(row.original.vencimento) : "—"}</span>
    ) },
    { id: "valor", header: "Valor", accessorFn: (l) => l.valor, meta: { className: "text-right" }, cell: ({ row }) => (
      <div className="text-right tabular-nums">
        <p>{formatBRL(row.original.valor)}</p>
        {row.original.valorLiquido != null && grupoDe(row.original) === "RECEBIDA" && (
          <p className="text-[11px] text-muted-foreground">líquido {formatBRL(row.original.valorLiquido)}</p>
        )}
      </div>
    ) },
    { id: "status", header: "Cobrança", accessorFn: (l) => grupoDe(l), cell: ({ row }) => {
      const l = row.original;
      return (
        <div className="space-y-0.5">
          <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap", tom(grupoDe(l)))}>{ROTULO_STATUS[l.status] ?? l.status}</span>
          <p className="text-[11px] text-muted-foreground">
            {l.billingType ? FORMA[l.billingType] ?? l.billingType : ""}{l.pagoEm ? ` · pago ${formatDate(l.pagoEm)}` : ""}
          </p>
          {l.status === "ERRO" && l.erro && <p className="text-[11px] text-danger max-w-[16rem] truncate" title={l.erro}>{l.erro}</p>}
        </div>
      );
    } },
    { id: "nfse", header: "NFS-e", accessorFn: (l) => notaDe(l), cell: ({ row }) => {
      const l = row.original;
      if (!l.nfseStatus) return <span className="text-xs text-muted-foreground">—</span>;
      const n = notaDe(l);
      return (
        <div className="space-y-0.5">
          <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap", n === "EMITIDA" ? "bg-success/15 text-success" : n === "ERRO" ? "bg-danger/15 text-danger" : "bg-muted text-muted-foreground")}>
            {l.nfseNumero ? `nº ${l.nfseNumero} · ` : ""}{ROTULO_NFSE[l.nfseStatus] ?? l.nfseStatus}
          </span>
          {n === "ERRO" && l.nfseErro && <p className="text-[11px] text-danger max-w-[16rem] truncate" title={l.nfseErro}>{l.nfseErro}</p>}
        </div>
      );
    } },
    { id: "links", header: "Links", enableSorting: false, cell: ({ row }) => {
      const l = row.original;
      const a = "inline-flex items-center gap-1 text-xs text-info hover:underline";
      return (
        <div className="flex flex-col gap-0.5" onClick={(e) => e.stopPropagation()}>
          {l.linkFatura && <a href={l.linkFatura} target="_blank" rel="noreferrer" className={a} data-sem-popup><ExternalLink className="w-3 h-3" /> Fatura</a>}
          {l.nfsePdfUrl && <a href={l.nfsePdfUrl} target="_blank" rel="noreferrer" className={a} data-sem-popup><FileText className="w-3 h-3" /> Nota</a>}
          {!l.linkFatura && !l.nfsePdfUrl && <span className="text-xs text-muted-foreground">—</span>}
        </div>
      );
    } },
  ];

  const bloco = (g: Exclude<Grupo, "TODAS">, cls: string, ring: string) => (
    <button type="button" onClick={() => setGrupo((cur) => (cur === g ? "TODAS" : g))}
      className={cn("inline-flex items-center gap-2 rounded-lg px-3 py-1.5 transition-shadow cursor-pointer", cls, grupo === g && `ring-2 ${ring}`)}>
      <span className="text-xs font-medium">{ROTULO_GRUPO[g]} · {totais[g].qtd}</span>
      <span className="text-sm font-bold tabular-nums">{formatBRL(totais[g].valor)}</span>
    </button>
  );

  const semIntegracao = !carregando && !integ.some((i) => i.ativo);
  const semWebhook = integ.filter((i) => i.ativo && !i.webhook);

  return (
    <div>
      <div className="px-8 pt-4 pb-8 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[14rem] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Buscar título, cliente, contrato ou nº da nota..." value={busca} onChange={(e) => setBusca(e.target.value)} className="pl-9" />
          </div>
          <div className="min-w-[15rem]">
            <FiltroPeriodo rotulo="Vencimento" textoVazio="mês atual" de={periodo.de} ate={periodo.ate} onChange={(d, a) => setPeriodo({ de: d, ate: a })} />
          </div>
          <button onClick={carregar} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted">
            <RefreshCw className={cn("w-4 h-4", carregando && "animate-spin")} /> Atualizar
          </button>
          <div className="flex-1" />
          {isAdmin && (
            <>
              <button onClick={gerarAgora} disabled={gerando || semIntegracao}
                title="Gera agora as parcelas dos contratos de receita que vencem dentro da antecedência e envia à Asaas (a mesma rotina que roda todo dia)"
                className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-foreground hover:bg-muted disabled:opacity-50">
                {gerando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />} Gerar cobranças agora
              </button>
              <Link href="/configuracoes/integracoes/asaas" className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted" title="Configuração da integração">
                <Settings className="w-4 h-4" />
              </Link>
            </>
          )}
          <FilterBarToggle bar={bar} chips={chips} />
          <button onClick={() => setNova(true)} disabled={semIntegracao}
            className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            <Plus className="w-4 h-4" /> Criar cobrança
          </button>
        </div>
        <FilterBarChips bar={bar} chips={chips} />

        {semIntegracao && (
          <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            A integração Asaas não está ativa para a empresa selecionada.
            {isAdmin && <Link href="/configuracoes/integracoes/asaas" className="underline">Configurar</Link>}
          </div>
        )}
        {semWebhook.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Webhook não registrado — pagamentos não baixam sozinhos (use &quot;Atualizar&quot; no título ou registre o webhook na configuração).
          </div>
        )}
        {notasComErro > 0 && (
          <button type="button" onClick={() => setNota(nota === "ERRO" ? "TODAS" : "ERRO")}
            className="flex w-full items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-left text-sm text-danger">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {notasComErro} nota(s) com erro no período — clique para filtrar.
          </button>
        )}
        {aviso && (
          <div className={cn("rounded-lg px-3 py-2 text-sm", aviso.tipo === "ok" ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{aviso.texto}</div>
        )}

        {carregando && linhas.length === 0 ? (
          <p className="px-6 py-10 text-sm text-muted-foreground text-center">Carregando...</p>
        ) : (
          <DataTable
            data={filtradas}
            columns={colunas}
            hideSearch
            columnConfig
            itemLabel="cobrança"
            toolbarLeft={
              <div className="flex flex-wrap items-center gap-2">
                {bloco("AGUARDANDO", "bg-info/10 text-info hover:bg-info/20", "ring-info")}
                {bloco("VENCIDA", "bg-danger/10 text-danger hover:bg-danger/20", "ring-danger")}
                {bloco("RECEBIDA", "bg-success/10 text-success hover:bg-success/20", "ring-success")}
                {totais.ERRO.qtd > 0 && bloco("ERRO", "bg-danger/10 text-danger hover:bg-danger/20", "ring-danger")}
              </div>
            }
            containerClassName="shadow-md rounded-xl"
            headerClassName="bg-muted"
            getRowId={(l) => l.id}
            onRowClick={(l) => setDetalhe(l)}
          />
        )}
      </div>

      <NovaCobrancaAsaas open={nova} onClose={() => setNova(false)} onCriada={(texto, comErro) => { setAviso({ tipo: comErro ? "erro" : "ok", texto }); carregar(); }} />

      <Dialog open={!!detalhe} onOpenChange={(o) => { if (!o) { setDetalhe(null); carregar(); } }}>
        <DialogContent className="w-[min(48rem,calc(100vw-2rem))] sm:max-w-none">
          {detalhe && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="font-mono text-info">{detalhe.titulo}</span>
                  <span className="text-foreground">{detalhe.cliente ?? ""}</span>
                  <EmpresaTag empresaId={detalhe.empresaId} />
                </DialogTitle>
                <p className="text-sm text-muted-foreground">
                  {detalhe.descricao} · vence {detalhe.vencimento ? formatDate(detalhe.vencimento) : "—"} · {formatBRL(detalhe.valor)}
                  {detalhe.clienteEmail ? ` · e-mail ${detalhe.clienteEmail}` : " · cliente sem e-mail"}
                </p>
              </DialogHeader>
              <CobrancaAsaasPainel contaReceberId={detalhe.contaReceberId} statusTitulo={detalhe.tituloStatus} onMudou={carregar} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
