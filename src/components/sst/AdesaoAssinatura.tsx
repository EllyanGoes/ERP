"use client";

// Termo de adesão à assinatura eletrônica (assinado UMA vez em papel): faixa na
// aba EPIs do colaborador + diálogo p/ imprimir o termo e arquivar o escaneado.
import { useEffect, useState } from "react";
import DatePicker from "@/components/shared/DatePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileSignature, Loader2, Printer, ShieldAlert, ShieldCheck } from "lucide-react";
import { DocLink, UploadAnexo, fmtData, hojeISO } from "@/components/sst/comum";

const digitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "").slice(0, 11);
const fmtTel = (v: string | null | undefined) => {
  const d = digitos(v);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

export type ColabAdesao = { id: string; nome: string; telefone?: string | null; adesaoAssinaturaEm?: string | null; adesaoAssinaturaDocId?: string | null; adesaoAssinaturaTelefone?: string | null };

export function FaixaAdesao({ c, onMudou }: { c: ColabAdesao; onMudou: () => void }) {
  const [aberto, setAberto] = useState(false);
  const ok = !!c.adesaoAssinaturaEm;
  return (
    <>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm ${ok ? "border-success/30 bg-success/5" : "border-warning/30 bg-warning/5"}`}>
        {ok ? <ShieldCheck className="w-4 h-4 text-success shrink-0" /> : <ShieldAlert className="w-4 h-4 text-warning shrink-0" />}
        <span className="text-foreground">{ok
          ? <>Adesão à assinatura eletrônica registrada em {fmtData(c.adesaoAssinaturaEm)}{c.adesaoAssinaturaTelefone ? <> · celular {fmtTel(c.adesaoAssinaturaTelefone)}</> : " · sem celular próprio (assina no aparelho da empresa)"}</>
          : <>Sem termo de adesão à assinatura eletrônica. <span className="text-muted-foreground">A assinatura na tela vale, mas fica mais forte com a adesão assinada em papel (uma vez só).</span></>}</span>
        <span className="ml-auto flex items-center gap-3">
          {ok && <DocLink id={c.adesaoAssinaturaDocId} label="ver termo" />}
          <button type="button" onClick={() => setAberto(true)} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><FileSignature className="w-3.5 h-3.5" /> {ok ? "Refazer" : "Registrar adesão"}</button>
        </span>
      </div>
      <AdesaoDialog c={aberto ? c : null} onClose={() => setAberto(false)} onSalvo={() => { setAberto(false); onMudou(); }} />
    </>
  );
}

function AdesaoDialog({ c, onClose, onSalvo }: { c: ColabAdesao | null; onClose: () => void; onSalvo: () => void }) {
  const [tel, setTel] = useState("");
  const [data, setData] = useState(hojeISO());
  const [doc, setDoc] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (c) { setTel(fmtTel(c.adesaoAssinaturaTelefone || c.telefone)); setData(hojeISO()); setDoc(null); setErro(""); } }, [c]);
  const telOk = digitos(tel).length === 0 || digitos(tel).length === 11;

  async function salvar() {
    if (!c || !doc) return;
    setSalvando(true); setErro("");
    const r = await fetch(`/api/sst/colaboradores/${c.id}/adesao`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentoId: doc, telefone: tel, data }) }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    setSalvando(false);
    if (!r?.ok) { setErro(j.error || "Erro ao salvar"); return; }
    onSalvo();
  }

  return (
    <Dialog open={!!c} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><FileSignature className="w-5 h-5 text-primary" /> Termo de adesão à assinatura eletrônica</DialogTitle></DialogHeader>
        <div className="space-y-4 text-sm">
          <p className="text-muted-foreground"><b className="text-foreground">{c?.nome}</b> assina este termo uma vez, em papel, concordando em assinar os documentos de SST eletronicamente — em regra no aparelho da empresa, com o responsável pela entrega.</p>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground">1. Celular próprio (opcional)</p>
            <Input inputMode="tel" placeholder="(96) 99999-9999 — deixe em branco se não tiver" value={tel} onChange={(e) => setTel(fmtTel(e.target.value))} className="max-w-xs" />
            <p className="text-xs text-muted-foreground">Só se ele quiser receber os links no próprio WhatsApp. Sai impresso no termo e vai para o cadastro.</p>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground">2. Imprimir e colher a assinatura</p>
            <Button variant="outline" disabled={!telOk} onClick={() => c && window.open(`/api/sst/colaboradores/${c.id}/adesao?tel=${encodeURIComponent(digitos(tel))}`, "_blank")} className="gap-1.5"><Printer className="w-4 h-4" /> Imprimir termo</Button>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground">3. Arquivar o termo assinado</p>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-muted-foreground">Assinado em</span>
              <div className="w-40"><DatePicker value={data} onChange={(v) => setData(v || hojeISO())} /></div>
            </div>
            {c && <UploadAnexo tipo="adesao-assinatura" titulo={`Termo de adesão à assinatura eletrônica — ${c.nome}`} colaboradorId={c.id} value={doc} onChange={setDoc} label="Enviar termo assinado (PDF/foto)" />}
          </div>
          {erro && <p className="text-danger">{erro}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={salvar} disabled={!doc || !telOk || salvando} className="gap-1.5">{salvando && <Loader2 className="w-4 h-4 animate-spin" />} Registrar adesão</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
