"use client";

// Aba "Notas fiscais" do cliente: NF-e/NFC-e/NFS-e de saída (todas as empresas
// do escopo), lidas ao abrir a aba. NFS-e e notas com PDF abrem no popup de
// visualização (com Baixar); NF-e sem PDF abre o visualizador do Fiscal (DANFE do XML).
import { useCallback, useEffect, useState } from "react";
import EmpresaTag from "@/components/shared/EmpresaTag";
import ArquivoViewer, { type ArquivoVisualizavel } from "@/components/shared/ArquivoViewer";
import DocumentoViewer from "@/components/fiscal/DocumentoViewer";
import { formatBRL, formatDate, cn } from "@/lib/utils";
import { Download, Eye, Loader2, RefreshCw } from "lucide-react";

type Nota = {
  id: string; empresaId: string; modelo: string; serie: number; numero: number | null; status: string;
  dataEmissao: string; vTotal: number; descricao: string; origem: string; temXml: boolean; temPdf: boolean;
};

const MODELO: Record<string, string> = { NFE: "NF-e", NFCE: "NFC-e", NFSE: "NFS-e", CTE: "CT-e", MDFE: "MDF-e" };
const STATUS: Record<string, { label: string; cls: string }> = {
  AUTORIZADA: { label: "Autorizada", cls: "bg-success/15 text-success" },
  CANCELADA: { label: "Cancelada", cls: "bg-muted text-muted-foreground" },
  ENVIANDO: { label: "Enviando", cls: "bg-info/15 text-info" },
  REJEITADA: { label: "Rejeitada", cls: "bg-danger/15 text-danger" },
  DENEGADA: { label: "Denegada", cls: "bg-danger/15 text-danger" },
  ERRO: { label: "Erro", cls: "bg-danger/15 text-danger" },
};

export function useNotasDoCliente(clienteId: string) {
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [erro, setErro] = useState("");
  const carregar = useCallback(async () => {
    setErro("");
    const r = await fetch(`/api/clientes/${clienteId}/notas-fiscais`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Falha ao carregar as notas."); setNotas([]); return; }
    setNotas(j.data ?? []);
  }, [clienteId]);
  useEffect(() => { carregar(); }, [carregar]);
  return { notas, erro, carregar };
}

export default function ClienteNotasFiscais({ notas, erro, carregar }: ReturnType<typeof useNotasDoCliente>) {
  const [pdf, setPdf] = useState<ArquivoVisualizavel | null>(null);
  const [visual, setVisual] = useState<number | null>(null);
  const lista = notas ?? [];
  const danfe = lista.filter((n) => n.modelo !== "NFSE" && n.temXml && !n.temPdf);

  const abrir = (n: Nota) => {
    if (n.temPdf) { setPdf({ url: `/api/fiscal/notas/${n.id}/arquivo?tipo=danfe`, nome: `${n.modelo === "NFSE" ? "NFSe" : "NFe"}-${n.numero ?? ""}.pdf`, tipo: "application/pdf" }); return; }
    const i = danfe.findIndex((x) => x.id === n.id);
    if (i >= 0) setVisual(i);
  };

  if (notas === null) return <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <p className="text-sm text-muted-foreground flex-1">NF-e, NFC-e e NFS-e emitidas para este cliente{erro ? "" : ` · ${lista.length} nota(s)`}</p>
        <button onClick={carregar} className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs text-muted-foreground hover:bg-muted">
          <RefreshCw className="w-3.5 h-3.5" /> Atualizar
        </button>
      </div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      {!erro && lista.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground border border-dashed border-border rounded-xl">
          <p className="font-medium">Nenhuma nota fiscal</p>
        </div>
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Emissão</th>
                <th className="text-left px-4 py-2.5 font-medium">Nota</th>
                <th className="text-left px-4 py-2.5 font-medium">Descrição</th>
                <th className="text-left px-4 py-2.5 font-medium">Situação</th>
                <th className="text-right px-4 py-2.5 font-medium">Valor</th>
                <th className="w-40" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lista.map((n) => {
                const s = STATUS[n.status] ?? { label: n.status, cls: "bg-muted text-muted-foreground" };
                const visualizavel = n.temPdf || danfe.some((x) => x.id === n.id);
                return (
                  <tr key={n.id} className={cn("hover:bg-info/10 transition-colors", visualizavel && "cursor-pointer")} onClick={() => visualizavel && abrir(n)}>
                    <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{formatDate(n.dataEmissao)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <EmpresaTag empresaId={n.empresaId} />
                        <span className="text-[10px] rounded bg-info/15 text-info px-1 py-0.5">{MODELO[n.modelo] ?? n.modelo}</span>
                        <span className="font-medium">{n.numero ?? "—"}</span>
                        {n.numero && <span className="text-xs text-muted-foreground">/ {n.serie}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-foreground max-w-[26rem] truncate" title={n.descricao}>{n.descricao}</td>
                    <td className="px-4 py-2"><span className={cn("text-xs rounded-full px-2 py-0.5", s.cls)}>{s.label}</span></td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatBRL(n.vTotal)}</td>
                    <td className="px-4 py-2" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-2">
                        {visualizavel && (
                          <button onClick={() => abrir(n)} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><Eye className="w-3.5 h-3.5" /> Visualizar</button>
                        )}
                        {n.temXml && (
                          <a href={`/api/fiscal/notas/${n.id}/arquivo?tipo=xml`} className="inline-flex items-center gap-1 text-xs text-info hover:underline" data-sem-popup><Download className="w-3.5 h-3.5" /> XML</a>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {pdf && <ArquivoViewer arquivo={pdf} onClose={() => setPdf(null)} />}
      <DocumentoViewer tipo="emitida" ids={danfe.map((n) => n.id)} indice={visual} onIndice={setVisual} onFechar={() => setVisual(null)} onAlterado={carregar} />
    </div>
  );
}
