"use client";

// Resumo do contrato em popup (ficha do fornecedor/cliente): situação, vigência,
// renovação, valor, próximos eventos e documento — sem sair da tela de origem.
// "Abrir em aba" leva a /contratos/[id].
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import ResumoPopup, { CampoResumo } from "@/components/shared/ResumoPopup";
import DocumentoDetalhe from "@/components/documentos/DocumentoDetalhe";
import { StatusBadge, Semaforo, fmtBRL, fmtData, TIPO_CONTRATO, TIPO_EVENTO, RENOVACAO, MODALIDADE, PERIODICIDADE, LADO } from "@/components/contratos/comum";
import { cn } from "@/lib/utils";

type ContratoResumo = {
  id: string; numero: string; titulo: string; tipo: string; lado: string; status: string; objeto: string | null;
  inicio: string; fimVigente: string | null; renovacao: string; renovacaoMeses: number | null; avisoPrevioDias: number | null;
  modalidade: string; valorTotalEstimado: string | null; documentoId: string | null; assinadoEm: string | null;
  termos: { valor: number | null; periodicidade: string | null };
  valorMensal: number;
  eventosProjetados: { tipo: string; data: string; descricao: string }[];
  semaforo: "OK" | "ATENCAO" | "CRITICO";
  pendencias: { titulo: string; detalhe?: string }[];
  responsavel: { nome: string } | null;
};

export default function ContratoResumoDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const router = useRouter();
  const [c, setC] = useState<ContratoResumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [docAberto, setDocAberto] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    fetch(`/api/contratos/${id}`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!vivo) return; if (!r.ok) setErro(j.error ?? "Falha ao carregar o contrato."); else setC(j.data); })
      .catch(() => vivo && setErro("Erro de conexão."));
    return () => { vivo = false; };
  }, [id]);

  const abrirEmAba = () => { onClose(); router.push(`/contratos/${id}`); };
  const hoje = Date.now();

  return (
    <>
      <ResumoPopup
        titulo={c ? <><span className="font-mono text-muted-foreground mr-1.5">{c.numero}</span>{c.titulo}</> : "Contrato"}
        subtitulo={c ? <>{TIPO_CONTRATO[c.tipo] ?? c.tipo}{c.responsavel ? ` · responsável ${c.responsavel.nome}` : ""}</> : undefined}
        badge={c ? <><StatusBadge s={c.status} /><Semaforo s={c.semaforo} /></> : undefined}
        onClose={onClose}
        onAbrirEmAba={abrirEmAba}
        carregando={!c && !erro}
        erro={erro}
      >
        {c && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
              <CampoResumo rotulo="Vigência">{fmtData(c.inicio)} → {c.fimVigente ? fmtData(c.fimVigente) : "indeterminado"}</CampoResumo>
              <CampoResumo rotulo="Renovação">{RENOVACAO[c.renovacao] ?? c.renovacao}{c.renovacao === "AUTOMATICA" && c.renovacaoMeses ? ` · ${c.renovacaoMeses} meses` : ""}</CampoResumo>
              <CampoResumo rotulo="Aviso prévio">{c.avisoPrevioDias ? `${c.avisoPrevioDias} dias` : "—"}</CampoResumo>
              <CampoResumo rotulo="Valor">
                {c.termos.valor != null ? fmtBRL(c.termos.valor) : c.valorTotalEstimado ? `${fmtBRL(c.valorTotalEstimado)} (estimado)` : "—"}
                {c.termos.periodicidade ? <span className="text-muted-foreground"> · {PERIODICIDADE[c.termos.periodicidade] ?? c.termos.periodicidade}</span> : null}
              </CampoResumo>
              <CampoResumo rotulo="Modalidade">{MODALIDADE[c.modalidade] ?? c.modalidade}</CampoResumo>
              <CampoResumo rotulo="Valor/mês">{c.valorMensal ? fmtBRL(c.valorMensal) : "—"}</CampoResumo>
              <CampoResumo rotulo="Lado"><span className={cn("inline-flex px-1.5 py-0.5 rounded text-xs font-medium", LADO[c.lado]?.cls)}>{LADO[c.lado]?.label ?? c.lado}</span></CampoResumo>
              {c.objeto && <CampoResumo rotulo="Objeto" className="col-span-2 sm:col-span-3"><span className="whitespace-pre-wrap">{c.objeto}</span></CampoResumo>}
            </div>

            {c.pendencias.length > 0 && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm space-y-0.5">
                {c.pendencias.map((p, i) => <p key={i} className="text-warning">{p.titulo}{p.detalhe ? <span className="text-muted-foreground"> · {p.detalhe}</span> : null}</p>)}
              </div>
            )}

            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Próximos eventos</h3>
              {c.eventosProjetados.length === 0 ? (
                <p className="text-sm text-muted-foreground italic">{["VIGENTE", "EM_RENOVACAO"].includes(c.status) ? "Nada previsto." : "Contrato não vigente."}</p>
              ) : (
                <ul className="divide-y divide-border border border-border rounded-lg">
                  {c.eventosProjetados.map((e, i) => {
                    const dias = Math.ceil((new Date(e.data).getTime() - hoje) / 86_400_000);
                    return (
                      <li key={i} className="flex items-start gap-3 px-3 py-2 text-sm">
                        <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{fmtData(e.data)}</span>
                        <span className="min-w-0 flex-1"><span className="font-medium text-foreground">{TIPO_EVENTO[e.tipo] ?? e.tipo}</span><span className="text-muted-foreground"> · {e.descricao}</span></span>
                        <span className={cn("shrink-0 text-xs tabular-nums", dias < 0 ? "text-danger" : dias <= 30 ? "text-warning" : "text-muted-foreground")}>{dias < 0 ? `há ${-dias} d` : dias === 0 ? "hoje" : `em ${dias} d`}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Documento</h3>
              {c.documentoId ? (
                <button type="button" onClick={() => setDocAberto(c.documentoId)} className="inline-flex items-center gap-1.5 text-sm text-info hover:underline">
                  <FileText className="w-4 h-4" /> Abrir no GED{c.assinadoEm ? <span className="text-muted-foreground"> · assinado em {fmtData(c.assinadoEm)}</span> : null}
                </button>
              ) : (
                <p className="text-sm text-muted-foreground italic">Nenhum contrato assinado anexado.</p>
              )}
            </div>
          </div>
        )}
      </ResumoPopup>
      {docAberto && <DocumentoDetalhe id={docAberto} modo="overlay" onFechar={() => setDocAberto(null)} />}
    </>
  );
}
