"use client";

// ── Notas fiscais Asaas ──────────────────────────────────────────────────────
// Todas as NFS-e da Asaas (empresa ativa ou grupo), lidas ao vivo — inclusive
// as avulsas feitas direto na Asaas. Mostra o motivo da rejeição por extenso,
// PDF/XML e, quando a nota é de um título do ERP, abre o painel da cobrança
// (reemitir, atualizar, cancelar).
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import DataTable from "@/components/shared/DataTable";
import EmpresaTag from "@/components/shared/EmpresaTag";
import FiltroPeriodo from "@/components/shared/FiltroPeriodo";
import CobrancaAsaasPainel from "@/components/financeiro/CobrancaAsaasPainel";
import ArquivoViewer, { type ArquivoVisualizavel } from "@/components/shared/ArquivoViewer";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useSession } from "@/lib/session-context";
import { useTabTitle } from "@/lib/tabs-context";
import { ROTULO_NFSE } from "@/lib/asaas/api";
import { formatBRL, formatDate, cn } from "@/lib/utils";
import { Search, FileText, FileCode, RefreshCw, AlertTriangle, Settings } from "lucide-react";

type Linha = {
  id: string; empresaId: string; numero: string | null; status: string; erro: string | null; valor: number;
  descricao: string; servico: string | null; emissao: string | null; criadaEm: string | null;
  pdfUrl: string | null; xmlUrl: string | null; fiscalId: string | null; cliente: string | null; clienteId: string | null;
  titulo: { contaReceberId: string; numero: string; status: string; atual: boolean; contrato: { id: string; numero: string; titulo: string } | null } | null;
};

type Grupo = "TODAS" | "EMITIDA" | "PROCESSANDO" | "ERRO" | "CANCELADA";
const grupoDe = (l: Linha): Exclude<Grupo, "TODAS"> =>
  l.status === "AUTHORIZED" ? "EMITIDA"
  : l.status === "ERROR" ? "ERRO"
  : l.status === "CANCELED" ? "CANCELADA"
  : "PROCESSANDO";
const ROTULO_GRUPO: Record<Exclude<Grupo, "TODAS">, string> = { EMITIDA: "Emitidas", PROCESSANDO: "Em processamento", ERRO: "Com erro", CANCELADA: "Canceladas" };
const tom = (g: Exclude<Grupo, "TODAS">) =>
  g === "EMITIDA" ? "bg-success/15 text-success" : g === "ERRO" ? "bg-danger/15 text-danger" : g === "CANCELADA" ? "bg-muted text-muted-foreground" : "bg-info/15 text-info";

const inicioMes = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };
const fimMes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10); };

export default function NotasAsaasPage() {
  useTabTitle("Notas fiscais Asaas");
  const { user } = useSession();
  const isAdmin = user?.perfil === "ADMIN";
  const [periodo, setPeriodo] = usePersistedState<{ de: string; ate: string }>("financeiro:notas-asaas:periodo", { de: "", ate: "" });
  const de = periodo.de || inicioMes();
  const ate = periodo.ate || periodo.de || fimMes();
  const [busca, setBusca] = usePersistedState("financeiro:notas-asaas:busca", "");
  const [grupo, setGrupo] = usePersistedState<Grupo>("financeiro:notas-asaas:grupo", "TODAS");

  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [erros, setErros] = useState<{ empresaId: string; erro: string }[]>([]);
  const [semIntegracao, setSemIntegracao] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [detalhe, setDetalhe] = useState<Linha | null>(null);
  const [pdf, setPdf] = useState<ArquivoVisualizavel | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const j = await fetch(`/api/financeiro/notas-asaas?de=${de}&ate=${ate}`).then((r) => r.json());
      setLinhas(j.data ?? []);
      setErros(j.erros ?? []);
      setSemIntegracao((j.integracoes ?? 0) === 0);
    } finally { setCarregando(false); }
  }, [de, ate]);
  useEffect(() => { carregar(); }, [carregar]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return linhas.filter((l) => {
      if (grupo !== "TODAS" && grupoDe(l) !== grupo) return false;
      if (!q) return true;
      return [l.numero, l.cliente, l.descricao, l.titulo?.numero, l.titulo?.contrato?.numero].some((v) => (v ?? "").toLowerCase().includes(q));
    });
  }, [linhas, busca, grupo]);

  const totais = useMemo(() => {
    const t: Record<Exclude<Grupo, "TODAS">, { qtd: number; valor: number }> = {
      EMITIDA: { qtd: 0, valor: 0 }, PROCESSANDO: { qtd: 0, valor: 0 }, ERRO: { qtd: 0, valor: 0 }, CANCELADA: { qtd: 0, valor: 0 },
    };
    for (const l of linhas) { const g = grupoDe(l); t[g].qtd++; t[g].valor += l.valor; }
    return t;
  }, [linhas]);

  const colunas: ColumnDef<Linha>[] = [
    { id: "numero", header: "Número", accessorFn: (l) => Number(l.numero ?? 0), cell: ({ row }) => (
      <span className="font-mono text-sm font-semibold text-foreground">{row.original.numero ?? "—"}</span>
    ) },
    { id: "cliente", header: "Cliente / Descrição", accessorFn: (l) => l.cliente ?? "", cell: ({ row }) => {
      const l = row.original;
      return (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <EmpresaTag empresaId={l.empresaId} />
            <span className="font-medium text-foreground truncate">{l.cliente ?? "—"}</span>
          </div>
          <p className="text-xs text-muted-foreground truncate max-w-md" title={l.descricao}>{l.descricao || "Descrição não informada"}</p>
        </div>
      );
    } },
    { id: "titulo", header: "Título", accessorFn: (l) => l.titulo?.numero ?? "", cell: ({ row }) => {
      const t = row.original.titulo;
      if (!t) return <span className="text-xs text-muted-foreground" title="Nota feita direto na Asaas, sem título no ERP">só na Asaas</span>;
      return (
        <div className="space-y-0.5">
          <span className="font-mono text-xs font-semibold text-info">{t.numero}</span>
          {t.contrato && (
            <Link href={`/contratos/${t.contrato.id}`} onClick={(e) => e.stopPropagation()} className="block font-mono text-[11px] text-muted-foreground hover:underline" title={t.contrato.titulo}>{t.contrato.numero}</Link>
          )}
        </div>
      );
    } },
    { id: "valor", header: "Valor", accessorFn: (l) => l.valor, meta: { className: "text-right" }, cell: ({ row }) => (
      <span className="block text-right tabular-nums">{formatBRL(row.original.valor)}</span>
    ) },
    { id: "emissao", header: "Emissão", accessorFn: (l) => l.emissao ?? "", cell: ({ row }) => (
      <span className="tabular-nums text-sm">{row.original.emissao ? formatDate(row.original.emissao) : "—"}</span>
    ) },
    { id: "status", header: "Situação", accessorFn: (l) => grupoDe(l), cell: ({ row }) => {
      const l = row.original;
      return (
        <div className="space-y-0.5 max-w-[22rem]">
          <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap", tom(grupoDe(l)))}>{ROTULO_NFSE[l.status] ?? l.status}</span>
          {l.erro && <p className="text-[11px] leading-snug text-danger whitespace-normal">{l.erro}</p>}
        </div>
      );
    } },
    { id: "arquivos", header: "Arquivos", enableSorting: false, cell: ({ row }) => {
      const l = row.original;
      const a = "inline-flex items-center gap-1 text-xs text-info hover:underline";
      return (
        <div className="flex flex-col gap-0.5" onClick={(e) => e.stopPropagation()}>
          {l.pdfUrl && (
            <button type="button" className={a} onClick={() => setPdf({
              url: l.fiscalId ? `/api/fiscal/notas/${l.fiscalId}/arquivo?tipo=danfe` : l.pdfUrl!,
              nome: `NFSe-${l.numero ?? l.id}.pdf`, tipo: "application/pdf",
            })}><FileText className="w-3 h-3" /> PDF</button>
          )}
          {l.xmlUrl && <a href={l.xmlUrl} target="_blank" rel="noreferrer" className={a} data-sem-popup><FileCode className="w-3 h-3" /> XML</a>}
          {!l.pdfUrl && !l.xmlUrl && <span className="text-xs text-muted-foreground">—</span>}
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

  return (
    <div>
      <div className="px-8 pt-4 pb-8 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[14rem] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Buscar nº da nota, cliente, título ou contrato..." value={busca} onChange={(e) => setBusca(e.target.value)} className="pl-9" />
          </div>
          <div className="min-w-[15rem]">
            <FiltroPeriodo rotulo="Emissão" textoVazio="mês atual" de={periodo.de} ate={periodo.ate} onChange={(d, a) => setPeriodo({ de: d, ate: a })} />
          </div>
          <button onClick={carregar} className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted">
            <RefreshCw className={cn("w-4 h-4", carregando && "animate-spin")} /> Atualizar
          </button>
          <div className="flex-1" />
          {isAdmin && (
            <Link href="/configuracoes/integracoes/asaas" className="h-9 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted" title="Configuração da integração">
              <Settings className="w-4 h-4" />
            </Link>
          )}
        </div>

        {!carregando && semIntegracao && (
          <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            A integração Asaas não está ativa para a empresa selecionada.
            {isAdmin && <Link href="/configuracoes/integracoes/asaas" className="underline">Configurar</Link>}
          </div>
        )}
        {erros.map((e) => (
          <div key={e.empresaId} className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
            <AlertTriangle className="w-4 h-4 shrink-0" /> <EmpresaTag empresaId={e.empresaId} /> Não foi possível ler as notas na Asaas: {e.erro}
          </div>
        ))}

        {carregando && linhas.length === 0 ? (
          <p className="px-6 py-10 text-sm text-muted-foreground text-center">Carregando...</p>
        ) : (
          <DataTable
            data={filtradas}
            columns={colunas}
            hideSearch
            columnConfig
            itemLabel="nota"
            toolbarLeft={
              <div className="flex flex-wrap items-center gap-2">
                {bloco("EMITIDA", "bg-success/10 text-success hover:bg-success/20", "ring-success")}
                {bloco("PROCESSANDO", "bg-info/10 text-info hover:bg-info/20", "ring-info")}
                {totais.ERRO.qtd > 0 && bloco("ERRO", "bg-danger/10 text-danger hover:bg-danger/20", "ring-danger")}
                {totais.CANCELADA.qtd > 0 && bloco("CANCELADA", "bg-muted text-muted-foreground hover:bg-muted/80", "ring-border")}
              </div>
            }
            containerClassName="shadow-md rounded-xl"
            headerClassName="bg-muted"
            getRowId={(l) => l.id}
            onRowClick={(l) => { if (l.titulo?.atual) setDetalhe(l); }}
          />
        )}
      </div>

      {pdf && <ArquivoViewer arquivo={pdf} onClose={() => setPdf(null)} />}

      <Dialog open={!!detalhe} onOpenChange={(o) => { if (!o) { setDetalhe(null); carregar(); } }}>
        <DialogContent className="w-[min(48rem,calc(100vw-2rem))] sm:max-w-none">
          {detalhe?.titulo && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="font-mono text-info">{detalhe.titulo.numero}</span>
                  <span className="text-foreground">{detalhe.cliente ?? ""}</span>
                  <EmpresaTag empresaId={detalhe.empresaId} />
                </DialogTitle>
                <p className="text-sm text-muted-foreground">
                  NFS-e {detalhe.numero ? `nº ${detalhe.numero}` : "sem número"} · {formatBRL(detalhe.valor)}{detalhe.emissao ? ` · emissão ${formatDate(detalhe.emissao)}` : ""}
                </p>
              </DialogHeader>
              <CobrancaAsaasPainel contaReceberId={detalhe.titulo.contaReceberId} statusTitulo={detalhe.titulo.status} onMudou={carregar} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
