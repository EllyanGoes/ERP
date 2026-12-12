"use client";

import { useEffect, useState } from "react";
import { Clock, Loader2, Search, User, Users } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import AbrirOS from "@/components/mobile/AbrirOS";
import { PrioridadeBadge, StatusOSBadge, fmtData } from "@/components/manutencao/comum";
import { useSession } from "@/lib/session-context";
import { cn } from "@/lib/utils";

// OS abertas no celular: "Minhas" (responsável, executante ou com apontamento)
// e todas as abertas, com busca — GET /api/pcm/os, a mesma do desktop. Tocar
// abre a página de execução da OS (/os/<link>).

type OS = {
  id: string; numero: string; status: string; prioridade: string; descricao: string; createdAt: string;
  programadaPara: string | null; prazo: string | null; localTexto: string | null;
  ativo: { tag: string; nome: string } | null;
  tipo: { sigla: string; nome: string } | null;
  responsavel: { nome: string } | null;
  apontamentos: { nome: string }[];
};
const ORDEM: Record<string, number> = { EMERGENCIA: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 };

export default function OSMobile() {
  const { canAccess } = useSession();
  const [aba, setAba] = useState<"minhas" | "todas">("minhas");
  const [q, setQ] = useState("");
  const [lista, setLista] = useState<OS[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!canAccess("pcm")) { setErro("Você não tem acesso às ordens de serviço."); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLista(null);
      const qs = new URLSearchParams({ situacao: "abertas", ...(aba === "minhas" ? { minhas: "1" } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
      try {
        const r = await fetch(`/api/pcm/os?${qs}`, { signal: ctrl.signal });
        const j = await r.json();
        if (!r.ok) { setErro(j.error || "Erro ao carregar."); return; }
        const hoje = Date.now();
        // Urgência primeiro: atrasadas, depois prioridade, depois as mais antigas.
        const atrasada = (o: OS) => { const d = o.prazo ?? o.programadaPara; return d ? new Date(d).getTime() < hoje : false; };
        setLista((j.data as OS[]).sort((a, b) =>
          Number(atrasada(b)) - Number(atrasada(a)) || (ORDEM[a.prioridade] ?? 9) - (ORDEM[b.prioridade] ?? 9) || a.createdAt.localeCompare(b.createdAt)));
      } catch { /* abortada */ }
    }, q ? 300 : 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, q]);

  return (
    <>
      <MobileHeader title="Ordens de serviço" back="/m/pcm" />
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist">
          {([["minhas", "Minhas", User], ["todas", "Todas abertas", Users]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
              className={cn("flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium", aba === id ? "bg-card shadow-sm" : "text-muted-foreground")}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
        <div className="flex h-12 items-center gap-2 rounded-xl border border-input bg-card px-3">
          <Search className="h-5 w-5 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} type="search" enterKeyHint="search" placeholder="Número, equipamento, tag…"
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none [&::-webkit-search-cancel-button]:appearance-none" />
        </div>

        {erro ? (
          <p className="py-12 text-center text-muted-foreground">{erro}</p>
        ) : lista === null ? (
          <div className="flex justify-center py-12 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : lista.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">{aba === "minhas" ? "Nenhuma OS aberta com você." : "Nenhuma OS aberta."}</p>
        ) : (
          <div className="space-y-2">
            <p className="px-1 text-xs text-muted-foreground">{lista.length} OS · toque para abrir e executar</p>
            {lista.map((o) => {
              const quando = o.prazo ?? o.programadaPara;
              const atrasada = quando ? new Date(quando).getTime() < Date.now() : false;
              return (
                <AbrirOS key={o.id} id={o.id} className="block w-full rounded-2xl border border-border bg-card p-4 text-left shadow-sm active:bg-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{o.numero}</span>
                    <PrioridadeBadge p={o.prioridade} />
                    <span className="ml-auto"><StatusOSBadge s={o.status} /></span>
                  </div>
                  <p className="mt-1 text-sm font-medium">{o.ativo ? `${o.ativo.tag} · ${o.ativo.nome}` : o.localTexto ?? "—"}</p>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{o.descricao}</p>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {o.tipo && <span>{o.tipo.nome}</span>}
                    {quando && <span className={cn(atrasada && "font-medium text-danger")}><Clock className="mr-0.5 inline h-3 w-3" />{atrasada ? "venceu " : ""}{fmtData(quando)}</span>}
                    {o.responsavel && <span>{o.responsavel.nome}</span>}
                    {o.apontamentos.length > 0 && <span className="font-medium text-warning">em execução: {o.apontamentos.map((a) => a.nome).join(", ")}</span>}
                  </div>
                </AbrirOS>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
