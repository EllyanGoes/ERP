"use client";

// ── Assinaturas ──────────────────────────────────────────────────────────────
// Cobranças recorrentes (SaaS, manutenção) = contratos de RECEITA de valor fixo
// com a cobrança automática pela Asaas. Mostra o valor mensal, a próxima
// cobrança (quando nasce, vencimento, competência), a última e o histórico.
// Editar aqui mexe só nas regras de cobrança; valor muda por aditivo no contrato.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import DataTable from "@/components/shared/DataTable";
import EmpresaTag from "@/components/shared/EmpresaTag";
import SelectMenu from "@/components/shared/SelectMenu";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import DatePicker from "@/components/shared/DatePicker";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useSession } from "@/lib/session-context";
import { useTabTitle } from "@/lib/tabs-context";
import { ROTULO_NFSE, ROTULO_STATUS } from "@/lib/asaas/api";
import { formatBRL, formatDate, cn } from "@/lib/utils";
import { Search, Plus, RefreshCw, Loader2, Zap, Pause, Play, ExternalLink, FileText, Pencil, AlertTriangle } from "lucide-react";

type Hist = {
  id: string; numero: string; status: string; vencimento: string | null; competencia: string | null; valor: number; pago: number;
  cobranca: string | null; nfse: string | null; nfseNumero: string | null; linkFatura: string | null; linkBoleto: string | null; nfsePdfUrl: string | null;
};
type Assinatura = {
  id: string; empresaId: string; numero: string; titulo: string; status: string;
  cliente: { id: string; nome: string; razaoSocial: string; email: string | null; emailsCobranca: string | null; cpfCnpj: string | null } | null;
  valor: number; periodicidade: string; valorMensal: number; inicio: string; fim: string | null;
  diaVencimento: number | null; cobrancaDiaEmissao: number | null; cobrancaForma: string; cobrancaCompetencia: string;
  cobrancaDescricaoNfse: string | null; cobrancaEmitirNfse: boolean; cobrancaServicoNfse: string | null; cobrancaAutomatica: boolean;
  proxima: { vencimento: string; geracao: string; competencia: string; geraHoje: boolean } | null;
  ultima: { id: string; numero: string; status: string; vencimento: string | null; cobranca: string | null; nfse: string | null; nfseNumero: string | null } | null;
  historico: Hist[];
  totais: { cobrancas: number; recebido: number; emAberto: number };
};
type ServicoOp = { chave: string; nome: string; iss: number; padrao: boolean };
type Cliente = { id: string; razaoSocial: string; nomeFantasia: string | null; cpfCnpj: string | null; email: string | null };

const FORMA: Record<string, string> = { BOLETO: "Boleto (+ Pix)", PIX: "Pix", UNDEFINED: "Cliente escolhe" };
const PERIODO: Record<string, string> = { MENSAL: "mensal", BIMESTRAL: "bimestral", TRIMESTRAL: "trimestral", SEMESTRAL: "semestral", ANUAL: "anual" };
type Situacao = "ATIVAS" | "PAUSADAS" | "ENCERRADAS" | "TODAS";
const ROTULO_SIT: Record<Situacao, string> = { ATIVAS: "Ativas", PAUSADAS: "Pausadas", ENCERRADAS: "Encerradas", TODAS: "Todas" };
const vigente = (a: Assinatura) => a.status === "VIGENTE" || a.status === "EM_RENOVACAO";
const situacao = (a: Assinatura): Exclude<Situacao, "TODAS"> => (!vigente(a) ? "ENCERRADAS" : a.cobrancaAutomatica ? "ATIVAS" : "PAUSADAS");
const DESCR_PADRAO = "Referente a {titulo} competência de {competencia}";

type Form = {
  clienteId: string; titulo: string; valor: string; periodicidade: string; inicio: string; fim: string;
  diaVencimento: string; cobrancaDiaEmissao: string; cobrancaForma: string; cobrancaCompetencia: string;
  cobrancaDescricaoNfse: string; cobrancaEmitirNfse: boolean; cobrancaServicoNfse: string; emailsCobranca: string;
};
const formVazio = (): Form => ({
  clienteId: "", titulo: "", valor: "", periodicidade: "MENSAL", inicio: new Date().toISOString().slice(0, 10), fim: "",
  diaVencimento: "10", cobrancaDiaEmissao: "1", cobrancaForma: "BOLETO", cobrancaCompetencia: "ANTERIOR",
  cobrancaDescricaoNfse: DESCR_PADRAO, cobrancaEmitirNfse: true, cobrancaServicoNfse: "", emailsCobranca: "",
});

function badgeCobranca(st: string | null) {
  if (!st) return null;
  const pago = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(st);
  const ruim = st === "OVERDUE" || st === "ERRO";
  return (
    <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap", pago ? "bg-success/15 text-success" : ruim ? "bg-danger/15 text-danger" : st === "DELETED" ? "bg-muted text-muted-foreground" : "bg-info/15 text-info")}>
      {ROTULO_STATUS[st] ?? st}
    </span>
  );
}
function badgeNota(st: string | null, numero: string | null) {
  if (!st) return <span className="text-xs text-muted-foreground">sem nota</span>;
  return (
    <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap", st === "AUTHORIZED" ? "bg-success/15 text-success" : st === "ERROR" ? "bg-danger/15 text-danger" : "bg-muted text-muted-foreground")}>
      NFS-e {numero ? `nº ${numero} · ` : ""}{ROTULO_NFSE[st] ?? st}
    </span>
  );
}

export default function AssinaturasPage() {
  useTabTitle("Assinaturas");
  const { user } = useSession();
  const isAdmin = user?.perfil === "ADMIN";
  const [busca, setBusca] = usePersistedState("financeiro:assinaturas:busca", "");
  const [sit, setSit] = usePersistedState<Situacao>("financeiro:assinaturas:situacao", "ATIVAS");
  const [lista, setLista] = useState<Assinatura[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [editando, setEditando] = useState<{ id: string | null; form: Form } | null>(null);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [servicosNfse, setServicosNfse] = useState<ServicoOp[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [acao, setAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [avulsa, setAvulsa] = useState<{ vencimento: string; competencia: string } | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const j = await fetch("/api/financeiro/assinaturas").then((r) => r.json());
      setLista(j.data ?? []);
    } finally { setCarregando(false); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { fetch("/api/financeiro/cobrancas-asaas/nova").then((r) => r.json()).then((j) => setServicosNfse(j.data?.integracao?.servicos ?? [])).catch(() => {}); }, []);
  // Vindo do "Nova cobrança → Assinatura": abre o formulário direto.
  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("nova") === "1") abrirForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const detalhe = lista.find((a) => a.id === detalheId) ?? null;

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return lista.filter((a) => (sit === "TODAS" || situacao(a) === sit) && (!q || [a.titulo, a.numero, a.cliente?.nome, a.cliente?.razaoSocial].some((v) => (v ?? "").toLowerCase().includes(q))));
  }, [lista, busca, sit]);

  const kpi = useMemo(() => {
    const ativas = lista.filter((a) => situacao(a) === "ATIVAS");
    return {
      ativas: ativas.length,
      mrr: ativas.reduce((s, a) => s + a.valorMensal, 0),
      pausadas: lista.filter((a) => situacao(a) === "PAUSADAS").length,
      emAberto: lista.reduce((s, a) => s + a.totais.emAberto, 0),
    };
  }, [lista]);

  async function abrirForm(a?: Assinatura) {
    setErroForm(null);
    if (!clientes.length) fetch("/api/financeiro/assinaturas?clientes=1").then((r) => r.json()).then((j) => setClientes(j.data ?? []));
    if (!servicosNfse.length) fetch("/api/financeiro/cobrancas-asaas/nova").then((r) => r.json()).then((j) => setServicosNfse(j.data?.integracao?.servicos ?? []));
    setEditando(a ? {
      id: a.id,
      form: {
        clienteId: a.cliente?.id ?? "", titulo: a.titulo, valor: String(a.valor), periodicidade: a.periodicidade, inicio: a.inicio.slice(0, 10), fim: a.fim?.slice(0, 10) ?? "",
        diaVencimento: String(a.diaVencimento ?? ""), cobrancaDiaEmissao: a.cobrancaDiaEmissao ? String(a.cobrancaDiaEmissao) : "",
        cobrancaForma: a.cobrancaForma, cobrancaCompetencia: a.cobrancaCompetencia,
        cobrancaDescricaoNfse: a.cobrancaDescricaoNfse ?? "", cobrancaEmitirNfse: a.cobrancaEmitirNfse, cobrancaServicoNfse: a.cobrancaServicoNfse ?? "", emailsCobranca: (a.cliente?.emailsCobranca ?? "").replace(/,/g, ", "),
      },
    } : { id: null, form: formVazio() });
  }

  async function salvar() {
    if (!editando) return;
    setSalvando(true); setErroForm(null);
    try {
      const f = editando.form;
      const corpo = editando.id
        ? { titulo: f.titulo, diaVencimento: f.diaVencimento, cobrancaDiaEmissao: f.cobrancaDiaEmissao || null, cobrancaForma: f.cobrancaForma, cobrancaCompetencia: f.cobrancaCompetencia, cobrancaDescricaoNfse: f.cobrancaDescricaoNfse, cobrancaEmitirNfse: f.cobrancaEmitirNfse, cobrancaServicoNfse: f.cobrancaServicoNfse, emailsCobranca: f.emailsCobranca }
        : { ...f, cobrancaDiaEmissao: f.cobrancaDiaEmissao || null };
      const r = await fetch(editando.id ? `/api/financeiro/assinaturas/${editando.id}` : "/api/financeiro/assinaturas", {
        method: editando.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErroForm(j.error ?? "Falha ao salvar"); return; }
      setEditando(null);
      await carregar();
      if (!editando.id && j.data?.id) setDetalheId(j.data.id);
    } finally { setSalvando(false); }
  }

  async function pausar(a: Assinatura) {
    setAcao("pausa");
    try {
      await fetch(`/api/financeiro/assinaturas/${a.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cobrancaAutomatica: !a.cobrancaAutomatica }) });
      await carregar();
    } finally { setAcao(null); }
  }

  async function emitirAvulsa(a: Assinatura) {
    if (!avulsa) return;
    setAcao("avulsa"); setAviso(null);
    try {
      const r = await fetch(`/api/financeiro/assinaturas/${a.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "parcela", ...avulsa }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setAviso({ tipo: "erro", texto: j.error ?? "Falha ao emitir" }); return; }
      const g = (j.data?.[0]?.gerados ?? []) as { titulo: string; erro?: string }[];
      setAviso({ tipo: g.some((x) => x.erro) ? "erro" : "ok", texto: g.map((x) => `${x.titulo}${x.erro ? `: ${x.erro}` : " enviado à Asaas — o cliente recebe por e-mail"}`).join(" · ") });
      setAvulsa(null);
      await carregar();
    } finally { setAcao(null); }
  }

  async function gerar(a: Assinatura) {
    setAcao("gerar"); setAviso(null);
    try {
      const r = await fetch(`/api/financeiro/assinaturas/${a.id}`, { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setAviso({ tipo: "erro", texto: j.error ?? "Falha ao gerar" }); return; }
      const res = (j.data ?? []) as { gerados: { titulo: string; erro?: string }[]; avisos: string[] }[];
      const g = res.flatMap((x) => x.gerados);
      const av = res.flatMap((x) => x.avisos);
      setAviso(res.length === 0
        ? { tipo: "erro", texto: "A integração Asaas não está ativa (ou com a cobrança de contratos desligada) nesta empresa." }
        : g.length === 0
          ? { tipo: "erro", texto: `Nada a gerar hoje — a próxima parcela ainda não chegou na data de emissão ou já foi gerada.${av.length ? ` ${av.join("; ")}` : ""}` }
          : { tipo: g.some((x) => x.erro) ? "erro" : "ok", texto: g.map((x) => `${x.titulo}${x.erro ? `: ${x.erro}` : " enviado à Asaas"}`).join(" · ") });
      await carregar();
    } finally { setAcao(null); }
  }

  const colunas: ColumnDef<Assinatura>[] = [
    { id: "cliente", header: "Cliente / Assinatura", accessorFn: (a) => a.cliente?.nome ?? "", cell: ({ row }) => {
      const a = row.original;
      return (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <EmpresaTag empresaId={a.empresaId} />
            <span className="font-medium text-foreground truncate">{a.cliente?.nome ?? "—"}</span>
          </div>
          <p className="text-xs text-muted-foreground truncate max-w-md"><span className="font-mono">{a.numero}</span> · {a.titulo}</p>
        </div>
      );
    } },
    { id: "valor", header: "Valor", accessorFn: (a) => a.valor, meta: { className: "text-right" }, cell: ({ row }) => (
      <div className="text-right tabular-nums">
        <p className="font-medium">{formatBRL(row.original.valor)}</p>
        <p className="text-[11px] text-muted-foreground">{PERIODO[row.original.periodicidade] ?? row.original.periodicidade}</p>
      </div>
    ) },
    { id: "regra", header: "Cobrança", enableSorting: false, cell: ({ row }) => {
      const a = row.original;
      return (
        <div className="text-xs text-muted-foreground leading-tight">
          <p>{a.cobrancaDiaEmissao ? `emite dia ${a.cobrancaDiaEmissao}` : "emite pela antecedência"} · vence dia {a.diaVencimento ?? "—"}</p>
          <p>{FORMA[a.cobrancaForma] ?? a.cobrancaForma}{a.cobrancaEmitirNfse ? " + NFS-e" : ""}{a.cobrancaCompetencia === "ANTERIOR" ? " · mês anterior" : ""}</p>
        </div>
      );
    } },
    { id: "proxima", header: "Próxima", accessorFn: (a) => a.proxima?.vencimento ?? "9999", cell: ({ row }) => {
      const a = row.original;
      if (situacao(a) === "ENCERRADAS") return <span className="text-xs text-muted-foreground">encerrada</span>;
      if (!a.cobrancaAutomatica) return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-warning/15 text-warning">pausada</span>;
      if (!a.proxima) return <span className="text-xs text-muted-foreground">—</span>;
      return (
        <div className="text-xs leading-tight">
          <p className="tabular-nums">vence {formatDate(a.proxima.vencimento)}</p>
          <p className={cn(a.proxima.geraHoje ? "text-info font-medium" : "text-muted-foreground")}>
            {a.proxima.geraHoje ? "emite hoje" : `emite ${formatDate(a.proxima.geracao)}`} · {a.proxima.competencia}
          </p>
        </div>
      );
    } },
    { id: "ultima", header: "Última", accessorFn: (a) => a.ultima?.vencimento ?? "", cell: ({ row }) => {
      const u = row.original.ultima;
      if (!u) return <span className="text-xs text-muted-foreground">nenhuma ainda</span>;
      return (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5"><span className="font-mono text-[11px] text-info">{u.numero}</span>{badgeCobranca(u.cobranca ?? (u.status === "PAGA" ? "RECEIVED" : null))}</div>
          {badgeNota(u.nfse, u.nfseNumero)}
        </div>
      );
    } },
    { id: "aberto", header: "Em aberto", accessorFn: (a) => a.totais.emAberto, meta: { className: "text-right" }, cell: ({ row }) => (
      <span className={cn("tabular-nums text-sm", row.original.totais.emAberto > 0 ? "text-foreground" : "text-muted-foreground")}>{formatBRL(row.original.totais.emAberto)}</span>
    ) },
  ];

  const f = editando?.form;
  const setF = (p: Partial<Form>) => setEditando((e) => (e ? { ...e, form: { ...e.form, ...p } } : e));
  const exemploNfse = f ? (f.cobrancaDescricaoNfse || DESCR_PADRAO).replace(/\{titulo\}/g, f.titulo || "…").replace(/\{competencia\}/g, "Novembro de 2026").replace(/\{competencia_mm\}/g, "11/2026").replace(/\{cliente\}/g, clientes.find((c) => c.id === f.clienteId)?.razaoSocial ?? "…").replace(/\{contrato\}/g, `CT-… ${f.titulo}`) : "";
  const lbl = "text-xs font-medium text-muted-foreground";

  return (
    <div>
      <div className="px-8 pt-4 pb-8 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[14rem] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Buscar cliente ou assinatura..." value={busca} onChange={(e) => setBusca(e.target.value)} className="pl-9" />
          </div>
          <SelectMenu value={sit} onChange={(v) => setSit(v as Situacao)} options={(Object.keys(ROTULO_SIT) as Situacao[]).map((k) => ({ value: k, label: ROTULO_SIT[k] }))} />
          <button onClick={carregar} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted">
            <RefreshCw className={cn("w-4 h-4", carregando && "animate-spin")} /> Atualizar
          </button>
          <div className="flex-1" />
          <Link href="/financeiro/cobrancas-asaas" className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted">Cobranças</Link>
          <button onClick={() => abrirForm()} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            <Plus className="w-4 h-4" /> Nova assinatura
          </button>
        </div>

        {aviso && !detalhe && (
          <div className={cn("rounded-lg px-3 py-2 text-sm", aviso.tipo === "ok" ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{aviso.texto}</div>
        )}

        {carregando && lista.length === 0 ? (
          <p className="px-6 py-10 text-sm text-muted-foreground text-center">Carregando...</p>
        ) : (
          <DataTable
            data={filtradas}
            columns={colunas}
            hideSearch
            columnConfig
            itemLabel="assinatura"
            toolbarLeft={
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-lg bg-success/10 px-3 py-1.5 text-success"><span className="text-xs font-medium">Receita mensal · {kpi.ativas} ativa(s)</span><span className="text-sm font-bold tabular-nums">{formatBRL(kpi.mrr)}</span></span>
                <span className="inline-flex items-center gap-2 rounded-lg bg-info/10 px-3 py-1.5 text-info"><span className="text-xs font-medium">Em aberto</span><span className="text-sm font-bold tabular-nums">{formatBRL(kpi.emAberto)}</span></span>
                {kpi.pausadas > 0 && <button type="button" onClick={() => setSit("PAUSADAS")} className="inline-flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-1.5 text-warning text-xs font-medium">{kpi.pausadas} pausada(s)</button>}
              </div>
            }
            containerClassName="shadow-md rounded-xl"
            headerClassName="bg-muted"
            getRowId={(a) => a.id}
            onRowClick={(a) => { setAviso(null); setDetalheId(a.id); }}
          />
        )}
      </div>

      {/* ── Detalhe ── */}
      <Dialog open={!!detalhe} onOpenChange={(o) => { if (!o) { setDetalheId(null); setAviso(null); } }}>
        <DialogContent className="w-[min(56rem,calc(100vw-2rem))] sm:max-w-none">
          {detalhe && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="text-foreground">{detalhe.cliente?.nome ?? "—"}</span>
                  <EmpresaTag empresaId={detalhe.empresaId} />
                  <Link href={`/contratos/${detalhe.id}`} className="font-mono text-sm text-info hover:underline">{detalhe.numero}</Link>
                </DialogTitle>
                <p className="text-sm text-muted-foreground">
                  {detalhe.titulo} · {formatBRL(detalhe.valor)} {PERIODO[detalhe.periodicidade]} · desde {formatDate(detalhe.inicio)}{detalhe.fim ? ` até ${formatDate(detalhe.fim)}` : ""}
                  {detalhe.cliente?.email ? ` · envia p/ ${[detalhe.cliente.email, ...(detalhe.cliente.emailsCobranca ? detalhe.cliente.emailsCobranca.split(",") : [])].join(", ")}` : ""}
                </p>
              </DialogHeader>
              {!detalhe.cliente?.email && (
                <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> Cliente sem e-mail — a Asaas não consegue enviar a cobrança. Complete o cadastro do cliente.
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div><p className={lbl}>Emissão</p><p>{detalhe.cobrancaDiaEmissao ? `dia ${detalhe.cobrancaDiaEmissao}` : "pela antecedência"}</p></div>
                <div><p className={lbl}>Vencimento</p><p>dia {detalhe.diaVencimento ?? "—"}</p></div>
                <div><p className={lbl}>Forma</p><p>{FORMA[detalhe.cobrancaForma]}{detalhe.cobrancaEmitirNfse ? " + NFS-e" : ""}</p></div>
                <div><p className={lbl}>Próxima</p><p>{detalhe.proxima && detalhe.cobrancaAutomatica ? `${formatDate(detalhe.proxima.vencimento)} · ${detalhe.proxima.competencia}` : "—"}</p></div>
              </div>
              {detalhe.cobrancaEmitirNfse && (
                <p className="text-xs text-muted-foreground">Texto da nota: <span className="text-foreground">{detalhe.cobrancaDescricaoNfse || "padrão da integração"}</span>{servicosNfse.length > 0 && <> · serviço: <span className="text-foreground">{(servicosNfse.find((x) => x.chave === detalhe.cobrancaServicoNfse) ?? servicosNfse.find((x) => x.padrao))?.nome ?? "padrão"}</span></>}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => abrirForm(detalhe)} className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted"><Pencil className="w-3.5 h-3.5" /> Editar regras</button>
                {vigente(detalhe) && (
                  <button onClick={() => pausar(detalhe)} disabled={!!acao} className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-50">
                    {acao === "pausa" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : detalhe.cobrancaAutomatica ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {detalhe.cobrancaAutomatica ? "Pausar cobrança" : "Retomar cobrança"}
                  </button>
                )}
                {isAdmin && vigente(detalhe) && detalhe.cobrancaAutomatica && (
                  <button onClick={() => gerar(detalhe)} disabled={!!acao} title="Gera agora a parcela cuja data de emissão já chegou (a mesma rotina diária)"
                    className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-50">
                    {acao === "gerar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />} Gerar agora
                  </button>
                )}
              </div>
              {isAdmin && vigente(detalhe) && (
                avulsa ? (
                  <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-2">
                    <div className="space-y-1"><p className={lbl}>Vencimento</p><DatePicker value={avulsa.vencimento} onChange={(v) => setAvulsa({ ...avulsa, vencimento: v })} /></div>
                    <div className="space-y-1"><p className={lbl}>Competência</p>
                      <SelectMenu value={avulsa.competencia} onChange={(v) => setAvulsa({ ...avulsa, competencia: v })}
                        options={Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 3 + i); const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; return { value: v, label: d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) }; })} />
                    </div>
                    <button onClick={() => emitirAvulsa(detalhe)} disabled={!!acao || !avulsa.vencimento} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50">
                      {acao === "avulsa" && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Emitir cobrança + NF
                    </button>
                    <button onClick={() => setAvulsa(null)} className="h-9 rounded-lg border border-border px-3 text-sm hover:bg-muted">Cancelar</button>
                  </div>
                ) : (
                  <button onClick={() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (detalhe.cobrancaCompetencia === "ANTERIOR" ? 1 : 0)); setAvulsa({ vencimento: "", competencia: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` }); }}
                    className="text-xs text-info hover:underline self-start">Emitir uma parcela fora do calendário (mês atrasado, vencimento combinado)…</button>
                )
              )}
              {aviso && <div className={cn("rounded-lg px-3 py-2 text-sm", aviso.tipo === "ok" ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{aviso.texto}</div>}

              <div className="rounded-lg border border-border overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground">
                    <tr><th className="px-3 py-1.5 text-left">Título</th><th className="px-3 py-1.5 text-left">Competência</th><th className="px-3 py-1.5 text-left">Vencimento</th><th className="px-3 py-1.5 text-right">Valor</th><th className="px-3 py-1.5 text-left">Cobrança</th><th className="px-3 py-1.5 text-left">NFS-e</th><th className="px-3 py-1.5" /></tr>
                  </thead>
                  <tbody>
                    {detalhe.historico.length === 0 && <tr><td colSpan={7} className="px-3 py-4 text-center text-xs text-muted-foreground">Nenhuma cobrança gerada ainda.</td></tr>}
                    {detalhe.historico.map((h) => (
                      <tr key={h.id} className="border-t border-border">
                        <td className="px-3 py-1.5 font-mono text-xs text-info">{h.numero}</td>
                        <td className="px-3 py-1.5 text-xs">{h.competencia ? new Date(h.competencia).toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric", timeZone: "UTC" }) : "—"}</td>
                        <td className="px-3 py-1.5 tabular-nums text-xs">{h.vencimento ? formatDate(h.vencimento) : "—"}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{formatBRL(h.valor)}</td>
                        <td className="px-3 py-1.5">{badgeCobranca(h.cobranca ?? (h.status === "PAGA" ? "RECEIVED" : null)) ?? <span className="text-xs text-muted-foreground">{h.status.toLowerCase()}</span>}</td>
                        <td className="px-3 py-1.5">{badgeNota(h.nfse, h.nfseNumero)}</td>
                        <td className="px-3 py-1.5">
                          <div className="flex items-center gap-2">
                            {h.linkFatura && <a href={h.linkFatura} target="_blank" rel="noreferrer" data-sem-popup className="text-info hover:underline inline-flex items-center gap-0.5 text-xs"><ExternalLink className="w-3 h-3" />Fatura</a>}
                            {h.nfsePdfUrl && <a href={h.nfsePdfUrl} target="_blank" rel="noreferrer" data-sem-popup className="text-info hover:underline inline-flex items-center gap-0.5 text-xs"><FileText className="w-3 h-3" />Nota</a>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">Recebido: {formatBRL(detalhe.totais.recebido)} · em aberto: {formatBRL(detalhe.totais.emAberto)} · ações em cada cobrança (cancelar, reemitir nota) na tela <Link href="/financeiro/cobrancas-asaas" className="text-info hover:underline">Cobranças</Link>.</p>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Nova / editar ── */}
      <Dialog open={!!editando} onOpenChange={(o) => { if (!o) setEditando(null); }}>
        <DialogContent className="w-[min(40rem,calc(100vw-2rem))] sm:max-w-none">
          {f && (
            <>
              <DialogHeader><DialogTitle>{editando?.id ? "Editar regras da assinatura" : "Nova assinatura"}</DialogTitle></DialogHeader>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-1">
                  <p className={lbl}>Cliente</p>
                  <ComboboxWithCreate value={f.clienteId} onChange={(v) => setF({ clienteId: v })} disabled={!!editando?.id}
                    placeholder="Selecione o cliente" options={clientes.map((c) => ({ value: c.id, label: c.nomeFantasia || c.razaoSocial, code: c.cpfCnpj ?? undefined }))} />
                  {f.clienteId && !clientes.find((c) => c.id === f.clienteId)?.email && clientes.length > 0 && (
                    <p className="text-[11px] text-warning">Cliente sem e-mail — complete o cadastro para a Asaas enviar a cobrança.</p>
                  )}
                </div>
                <div className="col-span-2 space-y-1">
                  <p className={lbl}>Enviar também para (e-mails extras, separados por vírgula)</p>
                  <Input value={f.emailsCobranca} onChange={(e) => setF({ emailsCobranca: e.target.value })} placeholder="financeiro@cliente.com, contador@cliente.com" />
                  <p className="text-[11px] text-muted-foreground">Além do e-mail do cadastro{clientes.find((c) => c.id === f.clienteId)?.email ? ` (${clientes.find((c) => c.id === f.clienteId)!.email})` : ""}. Vale para todas as cobranças deste cliente.</p>
                </div>
                <div className="col-span-2 space-y-1">
                  <p className={lbl}>Descrição (serviço)</p>
                  <Input value={f.titulo} onChange={(e) => setF({ titulo: e.target.value })} placeholder="ex.: manutenção do site do Turismo" />
                </div>
                <div className="space-y-1">
                  <p className={lbl}>Valor</p>
                  <Input value={f.valor} onChange={(e) => setF({ valor: e.target.value })} disabled={!!editando?.id} inputMode="decimal" placeholder="0,00" />
                  {editando?.id && <p className="text-[11px] text-muted-foreground">Valor muda por aditivo no contrato.</p>}
                </div>
                <div className="space-y-1">
                  <p className={lbl}>Periodicidade</p>
                  <SelectMenu value={f.periodicidade} onChange={(v) => setF({ periodicidade: v })} disabled={!!editando?.id}
                    options={Object.entries(PERIODO).map(([k, v]) => ({ value: k, label: v[0].toUpperCase() + v.slice(1) }))} />
                </div>
                {!editando?.id && (
                  <>
                    <div className="space-y-1"><p className={lbl}>Início</p><DatePicker value={f.inicio} onChange={(v) => setF({ inicio: v })} className="w-full" /></div>
                    <div className="space-y-1"><p className={lbl}>Fim (opcional)</p><DatePicker value={f.fim} onChange={(v) => setF({ fim: v })} className="w-full" /></div>
                  </>
                )}
                <div className="space-y-1">
                  <p className={lbl}>Emite no dia</p>
                  <Input value={f.cobrancaDiaEmissao} onChange={(e) => setF({ cobrancaDiaEmissao: e.target.value.replace(/\D/g, "").slice(0, 2) })} inputMode="numeric" placeholder="antecedência padrão" />
                </div>
                <div className="space-y-1">
                  <p className={lbl}>Vence no dia</p>
                  <Input value={f.diaVencimento} onChange={(e) => setF({ diaVencimento: e.target.value.replace(/\D/g, "").slice(0, 2) })} inputMode="numeric" />
                </div>
                <div className="space-y-1">
                  <p className={lbl}>Forma de pagamento</p>
                  <SelectMenu value={f.cobrancaForma} onChange={(v) => setF({ cobrancaForma: v })} options={Object.entries(FORMA).map(([k, v]) => ({ value: k, label: v }))} />
                </div>
                <div className="space-y-1">
                  <p className={lbl}>Competência</p>
                  <SelectMenu value={f.cobrancaCompetencia} onChange={(v) => setF({ cobrancaCompetencia: v })}
                    options={[{ value: "ANTERIOR", label: "Mês anterior (cobra o mês que passou)" }, { value: "ATUAL", label: "Mês do vencimento" }]} />
                </div>
                <label className="col-span-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={f.cobrancaEmitirNfse} onChange={(e) => setF({ cobrancaEmitirNfse: e.target.checked })} /> Emitir NFS-e junto com a cobrança
                </label>
                {f.cobrancaEmitirNfse && (
                  <div className="col-span-2 space-y-1">
                    <p className={lbl}>Serviço da nota</p>
                    <SelectMenu value={f.cobrancaServicoNfse} onChange={(v) => setF({ cobrancaServicoNfse: v })}
                      options={[{ value: "", label: `Padrão${servicosNfse.find((x) => x.padrao) ? ` — ${servicosNfse.find((x) => x.padrao)!.nome}` : ""}` }, ...servicosNfse.map((x) => ({ value: x.chave, label: `${x.nome} · ISS ${String(x.iss).replace(".", ",")}%` }))]} />
                  </div>
                )}
                {f.cobrancaEmitirNfse && (
                  <div className="col-span-2 space-y-1">
                    <p className={lbl}>Texto da nota</p>
                    <Input value={f.cobrancaDescricaoNfse} onChange={(e) => setF({ cobrancaDescricaoNfse: e.target.value })} placeholder={DESCR_PADRAO} />
                    <p className="text-[11px] text-muted-foreground">Ex.: <span className="text-foreground">{exemploNfse}</span> — variáveis {"{titulo}"}, {"{competencia}"}, {"{competencia_mm}"}, {"{cliente}"}.</p>
                  </div>
                )}
              </div>
              {erroForm && <p className="text-sm text-danger">{erroForm}</p>}
              <div className="flex justify-end gap-2">
                <button onClick={() => setEditando(null)} className="h-9 rounded-lg border border-border px-4 text-sm hover:bg-muted">Cancelar</button>
                <button onClick={salvar} disabled={salvando} className="h-9 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                  {salvando && <Loader2 className="w-4 h-4 animate-spin" />} Salvar
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
