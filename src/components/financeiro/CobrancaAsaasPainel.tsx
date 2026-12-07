"use client";

// Cobrança Asaas do título a receber (no popup de detalhes): situação da
// cobrança e da NFS-e, links (fatura, boleto, nota) e ações. Só aparece quando a
// empresa do título tem a Asaas ativa ou o título já tem cobrança.
import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, RefreshCw, FileText, ExternalLink, XCircle, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { ROTULO_NFSE, ROTULO_STATUS } from "@/lib/asaas/api";

type Cobranca = {
  status: string; billingType: string | null; valor: string; valorLiquido: string | null;
  linkFatura: string | null; linkBoleto: string | null; erro: string | null; pagoEm: string | null;
  nfseStatus: string | null; nfseNumero: string | null; nfsePdfUrl: string | null; nfseXmlUrl: string | null; nfseErro: string | null;
};

const FORMA: Record<string, string> = { UNDEFINED: "cliente escolhe", PIX: "Pix", BOLETO: "Boleto", CREDIT_CARD: "Cartão de crédito", DEBIT_CARD: "Cartão de débito", TRANSFER: "Transferência" };
const tomStatus = (s: string) =>
  ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(s) ? "bg-success/15 text-success"
  : s === "OVERDUE" || s === "ERRO" ? "bg-danger/15 text-danger"
  : s === "DELETED" || s.startsWith("REFUND") ? "bg-muted text-muted-foreground"
  : "bg-info/15 text-info";

export default function CobrancaAsaasPainel({ contaReceberId, statusTitulo, onMudou }: { contaReceberId: string; statusTitulo: string; onMudou?: () => void }) {
  const [dados, setDados] = useState<{ disponivel: boolean; cobranca: Cobranca | null } | null>(null);
  const [acao, setAcao] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/contas-receber/${contaReceberId}/asaas`);
    if (r.ok) setDados((await r.json()).data);
  }, [contaReceberId]);
  useEffect(() => { carregar(); }, [carregar]);

  async function executar(nome: string) {
    setAcao(nome); setErro(null);
    try {
      const r = await fetch(`/api/contas-receber/${contaReceberId}/asaas`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: nome }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error ?? "Falha na Asaas.");
      await carregar();
      onMudou?.();
    } finally { setAcao(null); setConfirmarCancelar(false); }
  }

  if (!dados || (!dados.disponivel && !dados.cobranca)) return null;
  const c = dados.cobranca;
  const aberto = statusTitulo !== "PAGA" && statusTitulo !== "CANCELADA";
  const semCobrancaAtiva = !c || c.status === "ERRO" || c.status === "DELETED";
  const btn = "h-8 inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs text-foreground hover:bg-muted disabled:opacity-50";
  const link = "inline-flex items-center gap-1 text-xs text-info hover:underline";

  return (
    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Cobrança Asaas</span>
        {c ? (
          <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full", tomStatus(c.status))}>{ROTULO_STATUS[c.status] ?? c.status}</span>
        ) : (
          <span className="text-xs text-muted-foreground">não enviada</span>
        )}
        {c?.billingType && <span className="text-xs text-muted-foreground">· {FORMA[c.billingType] ?? c.billingType}</span>}
        {c?.valorLiquido && <span className="text-xs text-muted-foreground">· líquido {Number(c.valorLiquido).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>}
        {c?.nfseStatus && (
          <span className={cn("text-[11px] font-medium px-2 py-0.5 rounded-full", c.nfseStatus === "AUTHORIZED" ? "bg-success/15 text-success" : c.nfseStatus === "ERROR" ? "bg-danger/15 text-danger" : "bg-muted text-muted-foreground")}>
            NFS-e {c.nfseNumero ? `nº ${c.nfseNumero} · ` : ""}{ROTULO_NFSE[c.nfseStatus] ?? c.nfseStatus}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {aberto && semCobrancaAtiva && (
            <button type="button" className={btn} disabled={!!acao || !dados.disponivel} onClick={() => executar("enviar")}>
              {acao === "enviar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {c ? "Reenviar cobrança" : "Enviar cobrança + NFS-e"}
            </button>
          )}
          {c?.nfseStatus === "ERROR" && !semCobrancaAtiva && (
            <button type="button" className={btn} disabled={!!acao} onClick={() => executar("reemitir-nfse")}>
              {acao === "reemitir-nfse" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />} Reemitir NFS-e
            </button>
          )}
          {c && !semCobrancaAtiva && (
            <button type="button" className={btn} disabled={!!acao} onClick={() => executar("atualizar")} title="Relê a cobrança e a nota na Asaas (e baixa o título se já foi pago)">
              <RefreshCw className={cn("w-3.5 h-3.5", acao === "atualizar" && "animate-spin")} /> Atualizar
            </button>
          )}
          {c && !semCobrancaAtiva && aberto && (
            confirmarCancelar ? (
              <button type="button" className={cn(btn, "text-danger border-danger/40")} disabled={!!acao} onClick={() => executar("cancelar")}>
                {acao === "cancelar" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />} Confirmar cancelamento
              </button>
            ) : (
              <button type="button" className={cn(btn, "text-muted-foreground")} disabled={!!acao} onClick={() => setConfirmarCancelar(true)} title="Cancela a cobrança (e a nota) na Asaas — o título continua aberto no ERP">
                <XCircle className="w-3.5 h-3.5" /> Cancelar cobrança
              </button>
            )
          )}
        </div>
      </div>

      {c && (c.linkFatura || c.linkBoleto || c.nfsePdfUrl) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {c.linkFatura && <a href={c.linkFatura} target="_blank" rel="noreferrer" className={link} data-sem-popup><ExternalLink className="w-3 h-3" /> Fatura (link do cliente)</a>}
          {c.linkBoleto && <a href={c.linkBoleto} target="_blank" rel="noreferrer" className={link} data-sem-popup><ExternalLink className="w-3 h-3" /> Boleto</a>}
          {c.nfsePdfUrl && <a href={c.nfsePdfUrl} target="_blank" rel="noreferrer" className={link} data-sem-popup><FileText className="w-3 h-3" /> NFS-e (PDF)</a>}
          {c.nfseXmlUrl && <a href={c.nfseXmlUrl} target="_blank" rel="noreferrer" className={link} data-sem-popup><FileText className="w-3 h-3" /> NFS-e (XML)</a>}
        </div>
      )}

      {(erro || c?.erro || c?.nfseErro) && (
        <div className="space-y-0.5">
          {[erro, c?.status === "ERRO" ? c.erro : null, c?.nfseStatus === "ERROR" ? c.nfseErro : null].filter(Boolean).map((m, i) => (
            <p key={i} className="flex items-start gap-1.5 text-xs text-danger"><AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" /> {m}</p>
          ))}
        </div>
      )}
    </div>
  );
}
