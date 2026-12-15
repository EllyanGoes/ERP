"use client";

// Lista das inscrições canceladas pelo leitor do ERP (atalho "Descadastrados").
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/utils";
import { Loader2, Search } from "lucide-react";

type Linha = {
  id: string; remetente: string; remetenteNome: string | null; assunto: string | null; metodo: string; status: string;
  erro: string | null; usuarioNome: string | null; createdAt: string; caixa: { nome: string; email: string };
};

const METODO: Record<string, string> = { UM_CLIQUE: "Automático", EMAIL: "Por e-mail", LINK: "Link do remetente" };
const STATUS: Record<string, { txt: string; cls: string }> = {
  OK: { txt: "Cancelado", cls: "bg-success/15 text-success" },
  LINK_ABERTO: { txt: "Concluir no site", cls: "bg-warning/15 text-warning" },
  FALHA: { txt: "Falhou", cls: "bg-danger/15 text-danger" },
};

export default function Descadastrados({ onClose }: { onClose: () => void }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");

  useEffect(() => {
    fetch("/api/email/descadastros").then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setLinhas(j.data); })
      .catch((e) => setErro(e instanceof Error && e.message ? e.message : "Não foi possível carregar."));
  }, []);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!linhas || !q) return linhas ?? [];
    return linhas.filter((l) => [l.remetente, l.remetenteNome, l.assunto, l.caixa.email].some((v) => v?.toLowerCase().includes(q)));
  }, [linhas, busca]);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-4xl grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>E-mails descadastrados</DialogTitle>
          <DialogDescription>Inscrições canceladas pelo botão “Cancelar inscrição” do leitor, nas caixas que você acessa.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar remetente, assunto ou caixa" className="h-8 pl-7 text-sm" />
        </div>
        {!linhas ? (
          erro ? <p className="text-sm text-danger">{erro}</p> : <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : filtradas.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
            {linhas.length ? "Nada encontrado." : "Nenhuma inscrição cancelada ainda."}
          </p>
        ) : (
          <div className="max-h-[60vh] overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                <tr><th className="px-3 py-2 font-medium">Remetente</th><th className="px-3 py-2 font-medium">Caixa</th><th className="px-3 py-2 font-medium">Como</th><th className="px-3 py-2 font-medium">Situação</th><th className="px-3 py-2 font-medium">Quando</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtradas.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="px-3 py-2">
                      <p className="font-medium text-foreground">{l.remetenteNome || l.remetente}</p>
                      <p className="text-xs text-muted-foreground">{l.remetente}</p>
                      {l.assunto && <p className="mt-0.5 max-w-[320px] truncate text-xs text-muted-foreground" title={l.assunto}>{l.assunto}</p>}
                    </td>
                    <td className="px-3 py-2 text-xs text-foreground">{l.caixa.email}</td>
                    <td className="px-3 py-2 text-xs text-foreground">{METODO[l.metodo] ?? l.metodo}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS[l.status]?.cls ?? "bg-muted"}`}>{STATUS[l.status]?.txt ?? l.status}</span>
                      {l.erro && <p className="mt-0.5 max-w-[200px] text-[11px] text-danger">{l.erro}</p>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{formatDateTime(l.createdAt)}{l.usuarioNome ? <span className="block">{l.usuarioNome}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
