"use client";
// Lista pessoal de OS do mecânico — celular primeiro: busca, abas A fazer / Feitas,
// grupos "Atribuídas a mim" e "Da minha equipe", cartão com prioridade, status e
// "Vencida". Tocar abre a OS (/os/<linkToken>?eu=<id>) já identificado.
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, ChevronRight, Clock, Cog, Plus, QrCode, RefreshCw, Search, Timer, Wrench } from "lucide-react";
import AppMecanico from "./AppMecanico";
import { cn } from "@/lib/utils";
import type { CartaoOS, MinhasOS as Dados } from "@/lib/manutencao/backlog-executante";

const TZ = "America/Sao_Paulo";
const fmtDia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });

const PRIORIDADE: Record<string, { label: string; dot: string }> = {
  EMERGENCIA: { label: "Emergência", dot: "bg-danger" },
  ALTA: { label: "Alta", dot: "bg-orange-500" },
  MEDIA: { label: "Média", dot: "bg-warning" },
  BAIXA: { label: "Baixa", dot: "bg-success" },
};

function corStatus(status: string): string {
  if (status === "EM_EXECUCAO") return "bg-info/10 text-info";
  if (["PAUSADA", "AGUARDANDO_MATERIAL", "AGUARDANDO_TERCEIRO"].includes(status)) return "bg-warning/15 text-warning";
  if (status === "ENCERRADA" || status === "CONCLUIDA") return "bg-success/10 text-success";
  return "bg-muted text-foreground";
}

export default function MinhasOS({ token, colaboradorId, dados: d }: { token: string; colaboradorId: string; dados: Dados }) {
  const router = useRouter();
  const [aba, setAba] = useState<"fazer" | "feitas">("fazer");
  const [q, setQ] = useState("");
  const [fechados, setFechados] = useState<Record<string, boolean>>({});
  const [atualizando, setAtualizando] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState(() => new Date());

  // Lista viva: recarrega ao voltar para o app e a cada 60 s com a tela aberta.
  useEffect(() => {
    const recarregar = () => { if (document.visibilityState === "visible" && navigator.onLine) { router.refresh(); setAtualizadoEm(new Date()); } };
    const id = setInterval(recarregar, 60_000);
    document.addEventListener("visibilitychange", recarregar);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", recarregar); };
  }, [router]);

  const lista = aba === "fazer" ? d.aFazer : d.feitas;
  const filtrada = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return lista;
    return lista.filter((o) => [o.numero, o.titulo, o.ativo ?? "", o.tipoNome].some((x) => x.toLowerCase().includes(t)));
  }, [lista, q]);
  const grupos = aba === "fazer"
    ? [
        { id: "mim", titulo: "Atribuídas a mim", itens: filtrada.filter((o) => o.vinculo === "MIM") },
        { id: "equipe", titulo: "Da minha equipe", itens: filtrada.filter((o) => o.vinculo === "EQUIPE") },
      ]
    : [{ id: "feitas", titulo: "Encerradas nos últimos 30 dias", itens: filtrada }];

  return (
    <main className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="max-w-lg mx-auto px-4 pt-3 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-foreground text-background flex items-center justify-center shrink-0"><Cog className="w-4 h-4" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground truncate">Minhas OS · {d.nome}</p>
              <p className="text-[11px] text-muted-foreground leading-none">Manutenção · atualizado às {atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>
            </div>
            <button type="button" aria-label="Atualizar" onClick={() => { setAtualizando(true); router.refresh(); setAtualizadoEm(new Date()); setTimeout(() => setAtualizando(false), 1200); }}
              className="p-2 -mr-2 rounded-lg text-muted-foreground active:bg-muted">
              <RefreshCw className={cn("w-5 h-5", atualizando && "animate-spin")} />
            </button>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 h-11">
            <Search className="w-4 h-4 text-muted-foreground shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar OS, equipamento…" className="flex-1 min-w-0 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none" />
          </label>
          <div className="grid grid-cols-2">
            {([["fazer", `A fazer (${d.aFazer.length})`], ["feitas", `Feitas (${d.feitas.length})`]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setAba(id)}
                className={cn("py-2.5 text-sm font-semibold border-b-2 -mb-px", aba === id ? "border-info text-info" : "border-transparent text-muted-foreground")}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <AppMecanico token={token} />
      <div className="max-w-lg mx-auto grid grid-cols-2 gap-2 px-4 pt-3">
        <a href={`/minhas-os/${token}/nova-ss`} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold text-foreground active:bg-muted">
          <Plus className="h-5 w-5 text-orange-600" /> Pedir serviço
        </a>
        <a href={`/minhas-os/${token}/nova-ss?qr=1`} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold text-foreground active:bg-muted">
          <QrCode className="h-5 w-5 text-orange-600" /> Ler QR da máquina
        </a>
      </div>

      <div className="max-w-lg mx-auto pb-4 pt-3">
        {grupos.map((g) => (g.itens.length > 0 || (aba === "fazer" && g.id === "mim")) && (
          <section key={g.id}>
            <button type="button" onClick={() => setFechados({ ...fechados, [g.id]: !fechados[g.id] })}
              className="w-full flex items-center gap-1.5 bg-muted/60 px-4 py-2.5 text-sm font-semibold text-foreground">
              {g.titulo} ({g.itens.length})
              <ChevronDown className={cn("w-4 h-4 text-info transition-transform", fechados[g.id] && "-rotate-90")} />
            </button>
            {!fechados[g.id] && (
              g.itens.length ? (
                <ul className="divide-y divide-border">
                  {g.itens.map((o) => <Cartao key={o.id} o={o} colaboradorId={colaboradorId} token={token} />)}
                </ul>
              ) : (
                <p className="px-4 py-6 text-sm text-muted-foreground text-center">{q ? "Nada encontrado." : "Nenhuma OS atribuída a você agora."}</p>
              )
            )}
          </section>
        ))}
        {filtrada.length === 0 && aba === "feitas" && (
          <p className="px-4 py-10 text-sm text-muted-foreground text-center">{q ? "Nada encontrado." : "Nenhuma OS encerrada nos últimos 30 dias."}</p>
        )}
      </div>
    </main>
  );
}

function Cartao({ o, colaboradorId, token }: { o: CartaoOS; colaboradorId: string; token: string }) {
  const pr = PRIORIDADE[o.prioridade] ?? { label: o.prioridade, dot: "bg-muted-foreground" };
  const quando = o.prazo ?? o.programadaPara;
  return (
    <li>
      <a href={`/minhas-os/${token}/os/${o.linkToken}?eu=${encodeURIComponent(colaboradorId)}`} className="flex items-start gap-3 px-4 py-3.5 active:bg-muted/60">
        <div className={cn("mt-0.5 w-11 h-11 rounded-full flex items-center justify-center shrink-0", o.emAndamento ? "bg-success/15 text-success" : "bg-info/10 text-info")}>
          {o.emAndamento ? <Timer className="w-5 h-5" /> : o.fechadaEm ? <CheckCircle2 className="w-5 h-5" /> : <Wrench className="w-5 h-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium text-foreground leading-snug line-clamp-2">{o.titulo}</p>
          {o.ativo && <p className="text-xs text-muted-foreground truncate mt-0.5">{o.ativo}</p>}
          <p className="text-xs text-muted-foreground mt-0.5"><span className="font-mono">#{o.numero}</span> · {o.tipoNome}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            <span className={cn("rounded-lg px-2 py-0.5 text-xs font-medium", corStatus(o.status))}>
              {o.emAndamento ? "Seu cronômetro está rodando" : o.statusLabel}
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-xs text-foreground">
              <span className={cn("w-2 h-2 rounded-full", pr.dot)} /> {pr.label}
            </span>
            {o.vencida ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-danger"><Clock className="w-3.5 h-3.5" /> Vencida{quando ? ` ${fmtDia(quando)}` : ""}</span>
            ) : o.fechadaEm ? (
              <span className="text-xs text-muted-foreground">em {fmtDia(o.fechadaEm)}</span>
            ) : quando ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Clock className="w-3.5 h-3.5" /> {o.prazo ? "prazo" : "programada"} {fmtDia(quando)}</span>
            ) : null}
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0 mt-3" />
      </a>
    </li>
  );
}
