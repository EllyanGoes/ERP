"use client";

// Janela de escrever / responder / encaminhar (envia pelo SMTP da caixa).
import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Paperclip, Send, X, Loader2 } from "lucide-react";
import SelectMenu from "@/components/shared/SelectMenu";

export type Rascunho = {
  modo: "novo" | "responder" | "responderTodos" | "encaminhar";
  para: string; cc: string; assunto: string;
  citacaoHtml?: string; inReplyTo?: string; references?: string;
  respondendo?: { pasta: string; uid: number };
  encaminhar?: { pasta: string; uid: number; anexos: string[] };
  /** Caixa que envia (resposta/encaminhamento = a caixa onde a mensagem chegou). */
  caixaId?: string;
};

const TITULO: Record<Rascunho["modo"], string> = { novo: "Nova mensagem", responder: "Responder", responderTodos: "Responder a todos", encaminhar: "Encaminhar" };

export default function Composer({ caixas, rascunho, onClose, onEnviado }: {
  caixas: { id: string; nome: string; email: string }[];
  rascunho: Rascunho; onClose: () => void; onEnviado: () => void;
}) {
  const [caixaId, setCaixaId] = useState(rascunho.caixaId ?? caixas[0]?.id);
  const caixa = caixas.find((c) => c.id === caixaId) ?? caixas[0];
  const [para, setPara] = useState(rascunho.para);
  const [cc, setCc] = useState(rascunho.cc);
  const [cco, setCco] = useState("");
  const [verCc, setVerCc] = useState(!!rascunho.cc);
  const [assunto, setAssunto] = useState(rascunho.assunto);
  const [corpo, setCorpo] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const inputArq = useRef<HTMLInputElement>(null);
  const sujo = !!corpo.trim() || arquivos.length > 0;

  function fechar() {
    if (sujo && !window.confirm("Descartar esta mensagem?")) return;
    onClose();
  }

  async function enviar() {
    setErro(null);
    if (!para.trim() && !cc.trim() && !cco.trim()) { setErro("Informe ao menos um destinatário."); return; }
    setEnviando(true);
    const fd = new FormData();
    fd.set("para", para); fd.set("cc", cc); fd.set("cco", cco);
    fd.set("assunto", assunto); fd.set("corpo", corpo);
    if (rascunho.citacaoHtml) fd.set("citacaoHtml", rascunho.citacaoHtml);
    if (rascunho.inReplyTo) fd.set("inReplyTo", rascunho.inReplyTo);
    if (rascunho.references) fd.set("references", rascunho.references);
    if (rascunho.respondendo) { fd.set("respondendoPasta", rascunho.respondendo.pasta); fd.set("respondendoUid", String(rascunho.respondendo.uid)); }
    if (rascunho.encaminhar) { fd.set("encaminharPasta", rascunho.encaminhar.pasta); fd.set("encaminharUid", String(rascunho.encaminhar.uid)); }
    arquivos.forEach((f) => fd.append("arquivos", f));
    const r = await fetch(`/api/email/caixas/${caixa.id}/enviar`, { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ error: "Falha de rede" }));
    setEnviando(false);
    if (r.error) { setErro(r.error); return; }
    onEnviado();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) fechar(); }}>
      <DialogContent className="w-[min(48rem,calc(100vw-2rem))] sm:max-w-none">
        <DialogHeader><DialogTitle>{TITULO[rascunho.modo]}</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-2"><span className="w-14 text-xs text-muted-foreground">De</span>
            {caixas.length > 1 && rascunho.modo === "novo" ? (
              <SelectMenu value={caixa.id} onChange={setCaixaId} options={caixas.map((c) => ({ value: c.id, label: `${c.nome} <${c.email}>` }))} triggerClassName="h-8" />
            ) : <span>{caixa.nome} &lt;{caixa.email}&gt;</span>}
          </div>
          <div className="flex items-center gap-2">
            <span className="w-14 text-xs text-muted-foreground">Para</span>
            <Input value={para} onChange={(e) => setPara(e.target.value)} placeholder="email@exemplo.com, outro@exemplo.com" className="h-8 flex-1" autoFocus={!para} />
            {!verCc && <button className="text-xs text-primary" onClick={() => setVerCc(true)}>Cc/Cco</button>}
          </div>
          {verCc && <>
            <div className="flex items-center gap-2"><span className="w-14 text-xs text-muted-foreground">Cc</span><Input value={cc} onChange={(e) => setCc(e.target.value)} className="h-8 flex-1" /></div>
            <div className="flex items-center gap-2"><span className="w-14 text-xs text-muted-foreground">Cco</span><Input value={cco} onChange={(e) => setCco(e.target.value)} className="h-8 flex-1" /></div>
          </>}
          <div className="flex items-center gap-2"><span className="w-14 text-xs text-muted-foreground">Assunto</span><Input value={assunto} onChange={(e) => setAssunto(e.target.value)} className="h-8 flex-1" /></div>
          <Textarea value={corpo} onChange={(e) => setCorpo(e.target.value)} rows={10} placeholder="Escreva sua mensagem…" autoFocus={!!para} />
          {rascunho.citacaoHtml && (
            <details className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground">
              <summary className="cursor-pointer">Mensagem original (vai junto, citada)</summary>
              <div className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap">{rascunho.citacaoHtml.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").slice(0, 4000)}</div>
            </details>
          )}
          <div className="flex flex-wrap gap-1.5">
            {rascunho.encaminhar?.anexos.map((n) => (
              <span key={n} className="flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs"><Paperclip className="h-3 w-3" />{n}</span>
            ))}
            {arquivos.map((f, i) => (
              <span key={i} className="flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs">
                <Paperclip className="h-3 w-3" />{f.name}
                <button onClick={() => setArquivos((a) => a.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
          {erro && <p className="rounded-md bg-danger/10 px-3 py-2 text-xs text-danger">{erro}</p>}
          <div className="flex items-center gap-2 pt-1">
            <input ref={inputArq} type="file" multiple hidden onChange={(e) => { setArquivos((a) => [...a, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
            <Button variant="ghost" size="sm" onClick={() => inputArq.current?.click()}><Paperclip className="mr-1 h-4 w-4" />Anexar</Button>
            <span className="flex-1" />
            <Button variant="outline" size="sm" onClick={fechar}>Cancelar</Button>
            <Button size="sm" onClick={enviar} disabled={enviando}>
              {enviando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}Enviar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
