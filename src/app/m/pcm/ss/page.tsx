"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertOctagon, Loader2, Plus } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { STATUS_SS, ssUrgente } from "@/components/manutencao/SolicitacaoDialogs";
import { PrioridadeBadge, fmtDataHora } from "@/components/manutencao/comum";
import { cn } from "@/lib/utils";

// Solicitações de serviço no celular — GET /api/pcm/solicitacoes. Quem tem o
// PCM vê a fila aguardando triagem; os demais, as próprias. A triagem
// (converter em OS, anexar, recusar) continua na versão completa.

type SS = {
  id: string; numero: string; descricao: string; status: string; prioridade: string | null; ativoParado: boolean;
  localTexto: string | null; solicitanteNome: string | null; motivoRecusa: string | null; createdAt: string;
  ativo: { tag: string; nome: string } | null;
  ordem: { numero: string; status: string } | null;
  anexos?: { id: string; nome: string; url: string; tipo: string }[];
};

export default function SolicitacoesMobile() {
  const [aba, setAba] = useState<"fila" | "minhas">("fila");
  const [podeTriar, setPodeTriar] = useState<boolean | null>(null);
  const [lista, setLista] = useState<SS[] | null>(null);

  useEffect(() => {
    setLista(null);
    const qs = aba === "minhas" ? "status=todas&minhas=1" : "status=ABERTA";
    fetch(`/api/pcm/solicitacoes?${qs}`)
      .then((r) => r.json())
      .then((j) => {
        setPodeTriar(!!j.podeTriar);
        // Sem o PCM a API já devolve só as do usuário: mostra todas as situações.
        if (!j.podeTriar && aba === "fila") { setAba("minhas"); return; }
        setLista((j.data ?? []).slice(0, 100));
      })
      .catch(() => setLista([]));
  }, [aba]);

  return (
    <>
      <MobileHeader
        title="Solicitações"
        back="/m/pcm"
        actions={
          <Link href="/m/pcm/ss/nova" aria-label="Nova solicitação" className="flex h-11 w-11 items-center justify-center rounded-full text-primary active:bg-muted">
            <Plus className="h-6 w-6" />
          </Link>
        }
      />
      <div className="space-y-3 p-4">
        {podeTriar && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist">
            {([["fila", "Aguardando triagem"], ["minhas", "Minhas"]] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
                className={cn("h-10 rounded-lg text-sm font-medium", aba === id ? "bg-card shadow-sm" : "text-muted-foreground")}>
                {label}
              </button>
            ))}
          </div>
        )}

        {lista === null ? (
          <div className="flex justify-center py-12 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : lista.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">{aba === "fila" ? "Nenhuma solicitação aguardando triagem." : "Você ainda não abriu solicitações."}</p>
        ) : (
          <div className="space-y-2">
            {lista.map((s) => (
              <div key={s.id} className={cn("rounded-2xl border bg-card p-4 shadow-sm", ssUrgente(s) ? "border-danger/40" : "border-border")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{s.numero}</span>
                  <PrioridadeBadge p={s.prioridade} />
                  {s.ativoParado && <span className="inline-flex items-center gap-1 text-xs font-semibold text-danger"><AlertOctagon className="h-3.5 w-3.5" /> parada</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{STATUS_SS[s.status] ?? s.status}</span>
                </div>
                <p className="mt-1 text-sm font-medium">{s.ativo ? `${s.ativo.tag} · ${s.ativo.nome}` : s.localTexto}</p>
                <p className="text-sm text-muted-foreground">{s.descricao}</p>
                {!!s.anexos?.length && (
                  <div className="mt-2 flex gap-2 overflow-x-auto">
                    {s.anexos.map((f) => (
                      <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={f.url} alt={f.nome} loading="lazy" className="h-full w-full object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-xs text-muted-foreground">
                  {s.solicitanteNome ?? "—"} · {fmtDataHora(s.createdAt)}
                  {s.ordem && <> · <span className="font-medium text-foreground">{s.ordem.numero}</span></>}
                </p>
                {s.status === "RECUSADA" && s.motivoRecusa && <p className="mt-1 text-sm text-danger">Recusada: {s.motivoRecusa}</p>}
              </div>
            ))}
            {aba === "fila" && <a href="/pcm/solicitacoes" className="block py-2 text-center text-sm text-muted-foreground">Triar na versão completa</a>}
          </div>
        )}
      </div>
    </>
  );
}
