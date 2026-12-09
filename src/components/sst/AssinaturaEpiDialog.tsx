"use client";

// Assinatura eletrônica PRESENCIAL do recebimento de EPI, no aparelho do
// técnico. Etapas: termo → CPF (o colaborador digita o próprio) → selfie →
// assinatura com o dedo + aceite. Ao concluir o servidor gera o PDF com o
// protocolo, sela com o A1 da empresa e arquiva no GED (SST — Termo de EPI).
// Para assinar no celular do próprio colaborador: EnviarLinkAssinaturaDialog.
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { CheckCircle2, FileText, Loader2, PenLine, ShieldCheck, UserCheck } from "lucide-react";
import { AssinaturaDeitada, PadAssinatura, Selfie, evidenciasDoAparelho, mascaraCpf, pedirTelaDeitada, useLocalizacao, type PadHandle, type Traco } from "@/components/assinatura/Captura";
import { Aceite, TermoEpi } from "@/components/assinatura/TermoEpi";

type Item = { id: string; data: string; tipo: string; quantidade: number; epi: string; ca: string | null; tamanho: string | null };
type Conteudo = { colaborador: { nome: string; cpf: string | null }; itens: Item[]; declaracao: string[]; ficha: { numero: number; historico: boolean } | null };
type Aberta = { id: string; codigo: string; titulo: string; conteudo: Conteudo };
type Resultado = { codigo: string; pdfUrl: string; selado: boolean; urlVerificacao: string; documentoId: string | null };
type Etapa = "termo" | "cpf" | "selfie" | "assinar" | "enviando" | "pronto";

const ETAPAS: { k: Etapa; rot: string }[] = [{ k: "termo", rot: "Termo" }, { k: "cpf", rot: "CPF" }, { k: "selfie", rot: "Selfie" }, { k: "assinar", rot: "Assinatura" }];

export default function AssinaturaEpiDialog({ entregaIds, onClose, onAssinado }: {
  /** Linhas a assinar (null = fechado). */
  entregaIds: string[] | null;
  onClose: () => void;
  onAssinado?: (r: Resultado) => void;
}) {
  const aberto = !!entregaIds?.length;
  const [a, setA] = useState<Aberta | null>(null);
  const [etapa, setEtapa] = useState<Etapa>("termo");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [cpf, setCpf] = useState("");
  const [selfie, setSelfie] = useState<Blob | null>(null);
  const [aceite, setAceite] = useState(false);
  const [res, setRes] = useState<Resultado | null>(null);
  const pad = useRef<PadHandle>(null);
  // Celular (do almoxarife/técnico): assinatura em tela cheia, deitado.
  const [celular, setCelular] = useState(false);
  useEffect(() => { setCelular(window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600); }, []);
  const [deitar, setDeitar] = useState(false);
  const [traco, setTraco] = useState<Traco | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);
  const { geo, negada } = useLocalizacao(etapa === "assinar");
  const chave = entregaIds?.join(",") ?? "";

  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    setA(null); setEtapa("termo"); setErro(""); setCpf(""); setSelfie(null); setAceite(false); setRes(null); setTraco(null); setPrevia(null);
    fetch("/api/sst/assinaturas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entregaIds: chave.split(","), canal: "PRESENCIAL" }) })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!vivo) return; if (!r.ok) { setErro(j.error || "Erro ao abrir a assinatura"); return; } setA(j.data); })
      .catch(() => vivo && setErro("Sem conexão."));
    return () => { vivo = false; };
  }, [chave]);

  const fechar = useCallback(() => {
    if (a && etapa !== "pronto") fetch(`/api/sst/assinaturas/${a.id}`, { method: "DELETE" }).catch(() => {});
    onClose();
  }, [a, etapa, onClose]);

  async function confirmarCpf() {
    if (!a) return;
    setOcupado(true); setErro("");
    const r = await fetch(`/api/sst/assinaturas/${a.id}/identificar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cpf }) }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    setOcupado(false);
    if (!r?.ok) { setErro(j.error || "Erro"); return; }
    setEtapa("selfie");
  }
  async function concluir() {
    if (!a || !selfie) return;
    if (!celular && (!pad.current || pad.current.vazio())) { setErro("Peça ao colaborador para assinar no quadro."); return; }
    if (!aceite) { setErro("Marque o aceite antes de concluir."); return; }
    const t = celular ? traco : await pad.current!.exportar();
    if (!t) { setErro("Assinatura muito curta: assine de novo."); return; }
    setEtapa("enviando"); setErro("");
    const fd = new FormData();
    fd.set("selfie", new File([selfie], "selfie.jpg", { type: "image/jpeg" }));
    fd.set("traco", new File([t.png], "traco.png", { type: "image/png" }));
    fd.set("tracoPontos", JSON.stringify(t.pontos));
    fd.set("aceite", "1");
    fd.set("evidencias", evidenciasDoAparelho(geo, negada, "EMPRESA"));
    const r = await fetch(`/api/sst/assinaturas/${a.id}/concluir`, { method: "POST", body: fd }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    if (!r?.ok) { setErro(j.error || "Erro ao concluir"); setEtapa("assinar"); return; }
    setRes(j.data); setEtapa("pronto"); onAssinado?.(j.data);
  }

  const c = a?.conteudo;
  const idx = ETAPAS.findIndex((e) => e.k === etapa);

  return (
    <>
    <AssinaturaDeitada aberto={deitar} onFechar={() => setDeitar(false)} onPronto={(t) => { setTraco(t); setPrevia(URL.createObjectURL(t.png)); setDeitar(false); setErro(""); }} />
    <Dialog open={aberto && !deitar} onOpenChange={(o) => { if (!o && etapa !== "enviando" && !deitar) fechar(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[96vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-primary" /> Assinar na tela — recebimento de EPI</DialogTitle></DialogHeader>

        {etapa !== "pronto" && (
          <ol className="flex items-center gap-1 text-xs">
            {ETAPAS.map((e, i) => (
              <li key={e.k} className="flex items-center gap-1">
                <span className={cn("rounded-full px-2 py-0.5 border", i < idx || etapa === "enviando" ? "border-success/40 bg-success/10 text-success" : i === idx ? "border-primary bg-primary/10 text-primary font-medium" : "border-border text-muted-foreground")}>{i + 1}. {e.rot}</span>
                {i < ETAPAS.length - 1 && <span className="text-muted-foreground">›</span>}
              </li>
            ))}
          </ol>
        )}

        {!a && !erro && <div className="flex items-center gap-2 py-10 justify-center text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Preparando o documento…</div>}

        {c && etapa === "termo" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Entregue o aparelho ao colaborador para ele ler o termo. Depois ele digita o próprio CPF, tira uma selfie e assina com o dedo.</p>
            <TermoEpi declaracao={c.declaracao} itens={c.itens} />
            <DialogFooter><Button variant="outline" onClick={fechar}>Cancelar</Button><Button onClick={() => setEtapa("cpf")}>Li o termo — continuar</Button></DialogFooter>
          </div>
        )}

        {c && etapa === "cpf" && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
              <UserCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div><p className="font-medium text-foreground">{c.colaborador.nome}, digite o SEU CPF.</p>
                <p className="text-muted-foreground mt-0.5">Ele confirma que é você quem está assinando.</p></div>
            </div>
            <Input autoFocus inputMode="numeric" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(mascaraCpf(e.target.value))}
              onKeyDown={(e) => { if (e.key === "Enter" && cpf.replace(/\D/g, "").length === 11) confirmarCpf(); }} className="max-w-xs text-lg tracking-wide" />
            <DialogFooter><Button variant="outline" onClick={() => setEtapa("termo")}>Voltar</Button>
              <Button onClick={confirmarCpf} disabled={ocupado || cpf.replace(/\D/g, "").length !== 11} className="gap-1.5">{ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Confirmar</Button></DialogFooter>
          </div>
        )}

        {c && etapa === "selfie" && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">Agora uma selfie do colaborador, com o rosto bem visível.</p>
            <Selfie foto={selfie} onFoto={setSelfie} />
            <DialogFooter><Button onClick={() => setEtapa("assinar")} disabled={!selfie}>Continuar</Button></DialogFooter>
          </div>
        )}

        {c && (etapa === "assinar" || etapa === "enviando") && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">{c.colaborador.nome}, assine com o dedo no quadro abaixo.</p>
            {!celular ? <PadAssinatura ref={pad} desabilitado={etapa === "enviando"} />
              : !traco ? <Button className="w-full h-14 text-base gap-2" onClick={() => { pedirTelaDeitada(); setDeitar(true); }}><PenLine className="w-5 h-5" /> Assinar com o celular deitado</Button>
              : <div className="space-y-1.5">
                  {previa && <div className="rounded-lg border border-border bg-white p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={previa} alt="Assinatura" className="mx-auto max-h-28 w-auto" /></div>}
                  <button type="button" disabled={etapa === "enviando"} onClick={() => { pedirTelaDeitada(); setDeitar(true); }} className="text-sm text-info underline">Refazer a assinatura</button>
                </div>}
            <Aceite n={c.itens.length} marcado={aceite} onChange={setAceite} desabilitado={etapa === "enviando"} />
            <p className="text-[11px] text-muted-foreground">{geo ? `Localização registrada (precisão ~${Math.round(geo.precisao)} m).` : negada ? "Localização não autorizada pelo aparelho — a assinatura segue sem ela." : "Obtendo localização…"}</p>
            <DialogFooter><Button variant="outline" onClick={() => setEtapa("selfie")} disabled={etapa === "enviando"}>Voltar</Button>
              <Button onClick={concluir} disabled={etapa === "enviando" || !aceite || (celular && !traco)} className="gap-1.5">{etapa === "enviando" ? <><Loader2 className="w-4 h-4 animate-spin" /> Gerando o documento…</> : <><ShieldCheck className="w-4 h-4" /> Assinar</>}</Button></DialogFooter>
          </div>
        )}

        {etapa === "pronto" && res && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-success/30 bg-success/5 p-3">
              <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
              <div className="text-sm"><p className="font-medium text-foreground">Assinado eletronicamente.</p>
                <p className="text-muted-foreground mt-0.5">Código de verificação <b className="font-mono text-foreground">{res.codigo}</b>. {res.selado ? "PDF selado com o certificado digital da empresa." : "Sem selo ICP-Brasil: a empresa não tem certificado em uso."} O termo foi arquivado no GED (SST — Termo de EPI).</p></div>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href={res.pdfUrl} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1.5 text-info hover:underline"><FileText className="w-4 h-4" /> Abrir o PDF assinado</a>
              <a href={res.urlVerificacao} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1.5 text-info hover:underline"><ShieldCheck className="w-4 h-4" /> Página de verificação</a>
            </div>
            <DialogFooter><Button onClick={onClose}>Concluir</Button></DialogFooter>
          </div>
        )}

        {erro && <p className="text-sm text-danger">{erro}</p>}
        {erro && !a && <DialogFooter><Button variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>}
      </DialogContent>
    </Dialog>
    </>
  );
}
