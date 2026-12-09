"use client";

// Visualiza o termo de EPI assinado eletronicamente: PDF selado + dados da
// assinatura (código, quando, como, selo, integridade da trilha).
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Download, ExternalLink, Loader2, ShieldCheck, ShieldAlert } from "lucide-react";

type Dados = {
  codigo: string; titulo: string; status: string; canal: string; signatarioNome: string; assinadoEm: string | null;
  operadorNome: string | null; pdfUrl: string | null; seloTitular: string | null; cadeiaIntegra: boolean;
};

export default function TermoAssinadoDialog({ assinaturaId, onClose }: { assinaturaId: string | null; onClose: () => void }) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    if (!assinaturaId) return;
    setD(null); setErro("");
    fetch(`/api/sst/assinaturas/${assinaturaId}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error || "Erro ao carregar"); else setD(j.data);
    }).catch(() => setErro("Sem conexão."));
  }, [assinaturaId]);

  const quando = d?.assinadoEm ? new Date(d.assinadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
  return (
    <Dialog open={!!assinaturaId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-5xl h-[92vh] flex flex-col gap-3">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-success" /> Termo assinado eletronicamente</DialogTitle></DialogHeader>
        {!d && !erro && <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div>}
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {d && (
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
              <span><b className="text-foreground">{d.signatarioNome}</b> · {quando}</span>
              <span>{d.canal === "LINK" ? "pelo link no celular dele" : `na tela${d.operadorNome ? `, com ${d.operadorNome}` : ""}`}</span>
              <span>código <b className="font-mono text-foreground">{d.codigo}</b></span>
              <span className={d.seloTitular ? "text-success" : ""}>{d.seloTitular ? "PDF selado com certificado ICP-Brasil" : "sem selo ICP-Brasil"}</span>
              <span className={d.cadeiaIntegra ? "text-success" : "text-danger"}>{d.cadeiaIntegra ? "trilha de auditoria íntegra" : <><ShieldAlert className="inline w-3.5 h-3.5" /> trilha alterada</>}</span>
              <span className="ml-auto flex gap-3">
                <a href={`/externo/assinatura/${d.codigo}`} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1 text-info hover:underline"><ShieldCheck className="w-3.5 h-3.5" /> Verificação</a>
                {d.pdfUrl && <a href={d.pdfUrl} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1 text-info hover:underline"><ExternalLink className="w-3.5 h-3.5" /> Abrir em aba</a>}
                {d.pdfUrl && <a href={`${d.pdfUrl}${d.pdfUrl.includes("?") ? "&" : "?"}download=1`} data-sem-popup className="inline-flex items-center gap-1 text-info hover:underline"><Download className="w-3.5 h-3.5" /> Baixar</a>}
              </span>
            </div>
            {d.pdfUrl ? <iframe src={`${d.pdfUrl}#view=FitH`} title="Termo assinado" className="flex-1 w-full rounded-lg border border-border bg-muted" />
              : <p className="text-sm text-muted-foreground">PDF ainda não gerado.</p>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
