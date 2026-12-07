"use client";

// Envelope do topo: não lidas das caixas de e-mail do usuário e as últimas
// mensagens; clicar abre a tela /email já na mensagem. Só aparece p/ quem tem
// alguma caixa (módulo "email", concedido ao marcar o usuário na caixa).
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Loader2, Check, CheckCheck } from "lucide-react";
import { useSession } from "@/lib/session-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";

type Resumo = {
  naoLidas: number;
  caixas: { id: string; nome: string; email: string; naoLidas: number; erro?: string }[];
  recentes: { caixaId: string; uid: number; assunto: string; de: string; data: string | null }[];
};

function quando(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso), hoje = new Date();
  return d.toDateString() === hoje.toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export default function EmailWidget() {
  const router = useRouter();
  const { user, canAccess } = useSession();
  const [r, setR] = useState<Resumo | null>(null);
  const [open, setOpen] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tem = !!user && canAccess("email");

  const load = useCallback(async () => {
    if (!tem) return;
    setCarregando(true);
    try {
      const res = await fetch("/api/email/resumo");
      if (res.ok) setR(await res.json());
    } catch {} finally { setCarregando(false); }
  }, [tem]);

  usePollingVisivel(load, 3 * 60_000, tem);
  useEffect(() => {
    if (!tem) return;
    const f = () => load();
    window.addEventListener("erp:email-mudou", f);
    return () => window.removeEventListener("erp:email-mudou", f);
  }, [load, tem]);

  useEffect(() => {
    if (!open) return;
    const fora = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node) && btnRef.current && !btnRef.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", fora); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [open]);

  // Marca como lida sem abrir (otimista; o servidor confirma em seguida).
  async function marcarLida(caixaId: string, uids: number[] | "todas") {
    setR((x) => {
      if (!x) return x;
      const tira = (m: Resumo["recentes"][number]) => m.caixaId === caixaId && (uids === "todas" || uids.includes(m.uid));
      const qtd = uids === "todas" ? (x.caixas.find((c) => c.id === caixaId)?.naoLidas ?? 0) : uids.length;
      return {
        naoLidas: Math.max(0, x.naoLidas - qtd),
        caixas: x.caixas.map((c) => (c.id === caixaId ? { ...c, naoLidas: Math.max(0, c.naoLidas - qtd) } : c)),
        recentes: x.recentes.filter((m) => !tira(m)),
      };
    });
    await fetch(`/api/email/caixas/${caixaId}/marcar-lidas?pasta=INBOX`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(uids === "todas" ? { todas: true } : { uids }),
    }).catch(() => {});
    window.dispatchEvent(new Event("erp:email-mudou"));
  }
  async function marcarTodas() {
    if (!r) return;
    const comNaoLidas = r.caixas.filter((c) => c.naoLidas > 0 && !c.erro);
    if (!comNaoLidas.length) return;
    if (!window.confirm(`Marcar as ${r.naoLidas} mensagens não lidas como lidas (${comNaoLidas.map((c) => c.nome).join(" e ")})?`)) return;
    await Promise.all(comNaoLidas.map((c) => marcarLida(c.id, "todas")));
    load();
  }

  if (!tem) return null;
  const n = r?.naoLidas ?? 0;
  const ir = (q = "") => { setOpen(false); router.push(`/email${q}`); };

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        title="E-mail" aria-label="E-mail"
      >
        <Mail className="w-[18px] h-[18px]" />
        {n > 0 && (
          <span className="absolute top-0.5 right-0.5 flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-danger px-[3px] text-[9px] font-bold leading-none text-white ring-1 ring-background tabular-nums">
            {n > 99 ? "99+" : n}
          </span>
        )}
      </button>

      {open && (
        <div ref={panelRef} className="absolute right-0 top-full z-50 mt-2 flex max-h-[70vh] w-96 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold"><Mail className="h-4 w-4 text-info" /> E-mail</span>
            {carregando ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : <span className="text-xs text-muted-foreground">{n} não lida{n === 1 ? "" : "s"}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5 border-b border-border px-3 py-2">
            {(r?.caixas ?? []).map((c) => (
              <button key={c.id} onClick={() => ir(`?caixa=${c.id}`)} title={c.email}
                className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs hover:bg-muted">
                {c.nome}
                {c.erro ? <span className="text-warning">· {c.erro}</span> : c.naoLidas > 0 && <span className="font-semibold text-danger">{c.naoLidas}</span>}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto">
            {!r?.recentes.length && <p className="px-4 py-6 text-center text-sm text-muted-foreground">{carregando ? "Carregando…" : "Nenhuma mensagem nova."}</p>}
            {r?.recentes.map((m) => {
              const cx = r.caixas.find((c) => c.id === m.caixaId);
              return (
                <div key={`${m.caixaId}-${m.uid}`} className="group relative border-b border-border hover:bg-muted/60">
                  <button onClick={() => ir(`?caixa=${m.caixaId}&uid=${m.uid}`)} className="block w-full px-4 py-2 pr-10 text-left">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                      <span className="flex-1 truncate text-sm font-semibold">{m.de}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{quando(m.data)}</span>
                    </div>
                    <div className="truncate pl-4 text-xs text-muted-foreground">{m.assunto}</div>
                    {cx && r.caixas.length > 1 && <div className="truncate pl-4 text-[11px] text-info">{cx.email}</div>}
                  </button>
                  <button
                    onClick={() => marcarLida(m.caixaId, [m.uid])}
                    title="Marcar como lida" aria-label="Marcar como lida"
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-background hover:text-foreground group-hover:opacity-100 focus:opacity-100"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="flex border-t border-border">
            <button onClick={marcarTodas} disabled={!n} className="flex flex-1 items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40">
              <CheckCheck className="h-3.5 w-3.5" />Marcar todas como lidas
            </button>
            <button onClick={() => ir()} className="flex-1 border-l border-border px-4 py-2 text-center text-xs font-medium text-primary hover:bg-muted">Abrir e-mail</button>
          </div>
        </div>
      )}
    </div>
  );
}
