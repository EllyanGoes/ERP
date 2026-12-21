"use client";

import { useEffect, useState } from "react";
import { Link2, Loader2, ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// PCM › acesso do mecânico ao app "Minhas OS": link vigente e gerar link novo
// (o anterior para de valer). Sem PIN desde 14/12: quem tem o link entra.
// API: /api/pcm/minhas-os/<colaboradorId>.

type Situacao = {
  id: string; nome: string; temPin: boolean; bloqueadoAte: string | null; link: string; linkTrocado: boolean;
  aparelhos: { id: string; nome: string | null; criadoEm: string; ultimoUso: string }[];
};

const quando = (s: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(s));

/** Botão que abre o diálogo. `onLinkNovo` recebe o link vigente quando o PCM troca. */
export default function AcessoAppMecanico({ colaboradorId, nome, compacto, onLinkNovo }: {
  colaboradorId: string; nome: string; compacto?: boolean; onLinkNovo?: (link: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} title="Link do app do mecânico"
        className={compacto
          ? "inline-flex items-center rounded p-1 hover:bg-background"
          : "inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"}>
        <ShieldCheck className="w-3.5 h-3.5 text-muted-foreground" />{!compacto && " Acesso"}
      </button>
      {aberto && <DialogoAcesso colaboradorId={colaboradorId} nome={nome} onFechar={() => setAberto(false)} onLinkNovo={onLinkNovo} />}
    </>
  );
}

function DialogoAcesso({ colaboradorId, nome, onFechar, onLinkNovo }: { colaboradorId: string; nome: string; onFechar: () => void; onLinkNovo?: (link: string) => void }) {
  const [s, setS] = useState<Situacao | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const api = `/api/pcm/minhas-os/${encodeURIComponent(colaboradorId)}`;

  useEffect(() => {
    fetch(api).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setS(j.data); })
      .catch((e) => setErro(e instanceof Error && e.message ? e.message : "Não foi possível carregar."));
  }, [api]);

  async function chamar(chave: string, init: RequestInit, url = api) {
    setOcupado(chave); setErro("");
    try {
      const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Não foi possível concluir.");
      setS(j.data);
      return j.data as Situacao;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro de conexão.");
      return null;
    } finally {
      setOcupado(null);
    }
  }

  async function novoLink() {
    if (!confirm(`Gerar link novo para ${nome}? O link atual para de funcionar e você precisa mandar o novo link para ele.`)) return;
    const d = await chamar("link", { method: "POST", body: JSON.stringify({ acao: "novo-link" }) });
    if (d) onLinkNovo?.(d.link);
  }

  const url = s ? `${window.location.origin}${s.link}` : "";

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-lg grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>Acesso ao app — {nome}</DialogTitle>
          <DialogDescription>Quem tem o link entra direto no app. Se o link vazou ou o celular foi perdido, gere um link novo.</DialogDescription>
        </DialogHeader>
        {!s ? (
          erro ? <p className="text-sm text-danger">{erro}</p> : <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" disabled={!!ocupado} onClick={novoLink}>
                {ocupado === "link" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Gerar link novo
              </Button>
            </div>

            <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <p className="mb-1">Link vigente{s.linkTrocado ? " (já trocado — os anteriores não valem mais)" : ""}:</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-foreground">{url}</code>
                <button type="button" className="shrink-0 rounded border border-border bg-background px-2 py-0.5 hover:bg-muted"
                  onClick={async () => { await navigator.clipboard.writeText(url).catch(() => null); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }}>
                  {copiado ? "Copiado" : "Copiar"}
                </button>
              </div>
              <p className="mt-2">Perdeu o celular ou desconfia que alguém usou o link? <b>Gere link novo</b>.</p>
            </div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
