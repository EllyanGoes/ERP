"use client";

// Envia ao celular do colaborador o link p/ ele ler o termo e assinar no
// próprio aparelho (CPF + selfie + assinatura com o dedo). O ERP só monta a
// mensagem: quem envia é o WhatsApp de quem clicou (wa.me) — sem API.
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, Copy, Loader2, MessageCircle, Send, Smartphone } from "lucide-react";

const fmtTel = (v: string) => {
  const d = v.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

export default function EnviarLinkAssinaturaDialog({ alvo, onClose, onEnviado }: {
  /** Linhas a assinar + colaborador (null = fechado). */
  alvo: { entregaIds: string[]; nome: string; telefone?: string | null } | null;
  onClose: () => void;
  onEnviado?: () => void;
}) {
  const [tel, setTel] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [link, setLink] = useState<{ url: string; mensagem: string; validoAte: string | null } | null>(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => { if (alvo) { setTel(fmtTel(alvo.telefone ?? "")); setErro(""); setLink(null); setCopiado(false); } }, [alvo]);

  async function gerar() {
    if (!alvo) return;
    setOcupado(true); setErro("");
    const r = await fetch("/api/sst/assinaturas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entregaIds: alvo.entregaIds, canal: "LINK", telefone: tel }) }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    setOcupado(false);
    if (!r?.ok) { setErro(j.error || "Erro ao gerar o link"); return; }
    setLink(j.data.link); onEnviado?.();
  }
  const wa = link ? `https://wa.me/55${tel.replace(/\D/g, "")}?text=${encodeURIComponent(link.mensagem)}` : "";

  return (
    <Dialog open={!!alvo} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Smartphone className="w-5 h-5 text-primary" /> Enviar para o celular do colaborador</DialogTitle></DialogHeader>
        {!link ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground"><b className="text-foreground">{alvo?.nome}</b> recebe no WhatsApp um link para ler o termo e assinar no próprio celular: confirma o CPF, tira uma selfie e assina com o dedo. O link vale 48 horas.</p>
            <div className="space-y-1.5"><p className="text-xs text-muted-foreground">Celular do colaborador</p>
              <Input inputMode="tel" autoComplete="tel" placeholder="(96) 99999-9999" value={tel} onChange={(e) => setTel(fmtTel(e.target.value))} className="max-w-xs text-lg tracking-wide" /></div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
            <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={gerar} disabled={ocupado || tel.replace(/\D/g, "").length !== 11} className="gap-1.5">{ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Gerar link</Button></DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-foreground">Link pronto. Envie pelo seu WhatsApp:</p>
            <a href={wa} target="_blank" rel="noreferrer" data-sem-popup className="flex items-center justify-center gap-2 rounded-lg bg-success px-4 py-3 text-sm font-medium text-white hover:opacity-90"><MessageCircle className="w-5 h-5" /> Abrir o WhatsApp com a mensagem</a>
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground whitespace-pre-line break-all">{link.mensagem}</div>
            <div className="flex items-center justify-between gap-3">
              <button type="button" onClick={() => navigator.clipboard.writeText(link.mensagem).then(() => setCopiado(true))} className="inline-flex items-center gap-1.5 text-sm text-info hover:underline">{copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copiado ? "Copiado" : "Copiar mensagem"}</button>
              {link.validoAte && <span className="text-xs text-muted-foreground">vale até {new Date(link.validoAte).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
            </div>
            <p className="text-xs text-muted-foreground">O link só aparece agora (fica guardado só em código). Quando o colaborador assinar, o termo entra sozinho na ficha e no GED. Precisa reenviar? Gere outro — o anterior deixa de valer.</p>
            <DialogFooter><Button onClick={onClose}>Fechar</Button></DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
