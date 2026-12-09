"use client";

// Envia ao celular do colaborador o link p/ ele ler o termo e assinar no
// próprio aparelho (CPF + selfie + assinatura com o dedo). O ERP só monta a
// mensagem: quem envia é o WhatsApp de quem clicou (wa.me) — sem API.
// Celular sugerido: o do cadastro; sem cadastro, o último usado num link. Pode
// trocar na hora. Colaborador sem celular no cadastro → pergunta se salva lá.
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, Copy, Loader2, MessageCircle, Send, Smartphone, UserPlus } from "lucide-react";

const digitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "").slice(0, 11);
const fmtTel = (v: string) => {
  const d = digitos(v);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

export default function EnviarLinkAssinaturaDialog({ alvo, onClose, onEnviado }: {
  /** Linhas a assinar + colaborador (null = fechado). */
  alvo: { entregaIds: string[]; nome: string; colaboradorId: string } | null;
  onClose: () => void;
  onEnviado?: () => void;
}) {
  const [tel, setTel] = useState("");
  const [sug, setSug] = useState<{ cadastro: string | null; ultimo: string | null } | null>(null);
  const [perguntar, setPerguntar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [link, setLink] = useState<{ url: string; mensagem: string; validoAte: string | null } | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!alvo) return;
    setTel(""); setSug(null); setErro(""); setLink(null); setCopiado(false); setPerguntar(false); setSalvo(false);
    fetch(`/api/sst/assinaturas/telefone?colaboradorId=${encodeURIComponent(alvo.colaboradorId)}`).then((r) => r.json()).then((j) => {
      const d = j.data ?? { cadastro: null, ultimo: null };
      setSug(d); setTel(fmtTel(d.cadastro || d.ultimo || ""));
    }).catch(() => setSug({ cadastro: null, ultimo: null }));
  }, [alvo]);

  const semCadastro = !!sug && digitos(sug.cadastro).length !== 11;
  const origem = !sug ? null
    : digitos(tel) && digitos(tel) === digitos(sug.cadastro) ? "do cadastro"
    : digitos(tel) && digitos(tel) === digitos(sug.ultimo) ? "último usado num link"
    : null;

  async function gerar(salvarTelefone: boolean) {
    if (!alvo) return;
    setOcupado(true); setErro("");
    const r = await fetch("/api/sst/assinaturas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entregaIds: alvo.entregaIds, canal: "LINK", telefone: tel, salvarTelefone }) }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    setOcupado(false); setPerguntar(false);
    if (!r?.ok) { setErro(j.error || "Erro ao gerar o link"); return; }
    setSalvo(salvarTelefone); setLink(j.data.link); onEnviado?.();
  }
  // Sem celular no cadastro: antes de gerar, pergunta se salva o número lá.
  const clicarGerar = () => (semCadastro ? setPerguntar(true) : gerar(false));
  const wa = link ? `https://wa.me/55${digitos(tel)}?text=${encodeURIComponent(link.mensagem)}` : "";

  return (
    <Dialog open={!!alvo} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Smartphone className="w-5 h-5 text-primary" /> Enviar para o celular do colaborador</DialogTitle></DialogHeader>
        {!link ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground"><b className="text-foreground">{alvo?.nome}</b> recebe no WhatsApp um link para ler o termo e assinar no próprio celular: confirma o CPF, tira uma selfie e assina com o dedo. O link vale 48 horas.</p>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Celular do colaborador</p>
              <div className="flex items-center gap-3">
                <Input inputMode="tel" autoComplete="tel" placeholder="(96) 99999-9999" value={tel} disabled={!sug || perguntar} onChange={(e) => setTel(fmtTel(e.target.value))} className="max-w-xs text-lg tracking-wide" />
                {!sug ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /> : origem && <span className="text-xs text-muted-foreground">{origem}</span>}
              </div>
              {sug && semCadastro && !perguntar && <p className="text-xs text-warning">Sem celular no cadastro{sug.ultimo ? " — sugerido o último usado num link" : ""}.</p>}
            </div>

            {perguntar ? (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-3">
                <p className="flex items-start gap-2 text-sm text-foreground"><UserPlus className="w-4 h-4 mt-0.5 text-primary shrink-0" /> {alvo?.nome} não tem celular no cadastro. Adicionar <b className="whitespace-nowrap">{tel}</b> ao cadastro?</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={() => setPerguntar(false)} disabled={ocupado}>Voltar</Button>
                  <Button variant="outline" onClick={() => gerar(false)} disabled={ocupado}>Não, só gerar o link</Button>
                  <Button onClick={() => gerar(true)} disabled={ocupado} className="gap-1.5">{ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Sim, salvar e gerar o link</Button>
                </div>
              </div>
            ) : (
              <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button>
                <Button onClick={clicarGerar} disabled={ocupado || !sug || digitos(tel).length !== 11} className="gap-1.5">{ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Gerar link</Button></DialogFooter>
            )}
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
        ) : (
          <div className="space-y-3">
            {salvo && <p className="flex items-center gap-1.5 text-xs text-success"><Check className="w-3.5 h-3.5" /> Celular salvo no cadastro do colaborador.</p>}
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
