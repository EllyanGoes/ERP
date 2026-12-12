"use client";

import { useEffect, useState } from "react";
import { Delete, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

// Tela do PIN do app do mecânico. Primeiro acesso: cria o PIN (digita duas
// vezes). Depois: digita o PIN e o celular fica conectado (90 dias sem abrir =
// pede de novo). Teclado numérico próprio — grande, para mão de oficina.

type Props = { token: string; nome: string; criar: boolean; bloqueadoAte: string | null };

export default function EntrarPin({ token, nome, criar, bloqueadoAte }: Props) {
  const primeiro = nome.split(/\s+/)[0];
  const primeiroNome = primeiro.charAt(0) + primeiro.slice(1).toLowerCase();
  const [etapa, setEtapa] = useState<"pin" | "confirmar">("pin");
  const [pin, setPin] = useState("");
  const [primeiroPin, setPrimeiroPin] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [travadoAte, setTravadoAte] = useState<number | null>(bloqueadoAte ? new Date(bloqueadoAte).getTime() : null);
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => {
    if (!travadoAte) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [travadoAte]);
  const travado = travadoAte !== null && travadoAte > agora;
  const minutos = travado ? Math.max(1, Math.round((travadoAte! - agora) / 60_000)) : 0;
  useEffect(() => { if (travado) setPin(""); }, [travado]);

  async function enviar(valor: string) {
    setEnviando(true); setErro("");
    try {
      const r = await fetch(`/api/publico/minhas-os/${token}/entrar`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: valor }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { window.location.reload(); return; }
      setPin("");
      if (j.bloqueadoAte) setTravadoAte(new Date(j.bloqueadoAte).getTime());
      if (r.status === 409) { window.location.reload(); return; }
      if (criar) { setEtapa("pin"); setPrimeiroPin(""); }
      setErro(j.error ? `${j.error}${typeof j.restantes === "number" ? ` Restam ${j.restantes} tentativa${j.restantes === 1 ? "" : "s"}.` : ""}` : "Não foi possível entrar.");
    } catch {
      setErro("Sem internet. Para entrar a primeira vez precisa de sinal.");
    } finally {
      setEnviando(false);
    }
  }

  function concluir() {
    if (pin.length < 4) { setErro("O PIN tem de 4 a 6 números."); return; }
    if (!criar) { enviar(pin); return; }
    if (etapa === "pin") { setPrimeiroPin(pin); setPin(""); setEtapa("confirmar"); setErro(""); return; }
    if (pin !== primeiroPin) { setErro("Os PINs não são iguais. Comece de novo."); setPin(""); setPrimeiroPin(""); setEtapa("pin"); return; }
    enviar(pin);
  }

  function tecla(d: string) {
    if (enviando || travado) return;
    setErro("");
    setPin((p) => (p.length < 6 ? p + d : p));
  }

  const titulo = criar ? (etapa === "pin" ? "Crie seu PIN" : "Repita o PIN") : "Digite seu PIN";
  const sub = criar
    ? etapa === "pin" ? "4 a 6 números. Você vai usar para entrar no app neste e em outros celulares." : "Para conferir."
    : "Para abrir suas OS neste celular.";

  return (
    <main className="flex min-h-[100dvh] flex-col items-center bg-background px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(2.5rem+env(safe-area-inset-top))]">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-600 text-white shadow-sm">
        {criar ? <ShieldCheck className="h-7 w-7" /> : <LockKeyhole className="h-7 w-7" />}
      </span>
      <p className="mt-4 text-sm text-muted-foreground">Olá, {primeiroNome}</p>
      <h1 className="mt-1 text-2xl font-semibold">{titulo}</h1>
      <p className="mt-1 max-w-xs text-center text-sm text-muted-foreground">{sub}</p>

      <div className="mt-7 flex h-5 items-center gap-3" aria-label={`${pin.length} números digitados`}>
        {Array.from({ length: 6 }).map((_, i) => (
          <span key={i} className={cn("h-3.5 w-3.5 rounded-full border-2 transition-colors",
            i < pin.length ? "border-orange-600 bg-orange-600" : i < 4 ? "border-muted-foreground/50" : "border-muted-foreground/20")} />
        ))}
      </div>

      <div className="mt-4 min-h-[3rem] max-w-xs text-center text-sm" role="alert">
        {travado ? (
          <p className="text-danger">Acesso travado por tentativas erradas. Tente de novo em {minutos} min ou peça ao PCM para liberar.</p>
        ) : erro ? (
          <p className="text-danger">{erro}</p>
        ) : null}
      </div>

      <div className="mt-auto grid w-full max-w-xs grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Tecla key={d} onClick={() => tecla(d)} disabled={enviando || travado}>{d}</Tecla>
        ))}
        <Tecla onClick={() => { setPin((p) => p.slice(0, -1)); setErro(""); }} disabled={enviando || !pin} aria-label="Apagar">
          <Delete className="h-6 w-6" />
        </Tecla>
        <Tecla onClick={() => tecla("0")} disabled={enviando || travado}>0</Tecla>
        <button type="button" onClick={concluir} disabled={enviando || travado || pin.length < 4}
          className="flex h-16 items-center justify-center rounded-2xl bg-orange-600 text-base font-semibold text-white active:opacity-90 disabled:opacity-40">
          {enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : criar && etapa === "pin" ? "Seguir" : "Entrar"}
        </button>
      </div>

      <p className="mt-5 max-w-xs text-center text-xs text-muted-foreground">
        {criar ? "Não conte o PIN para ninguém: tudo que for registrado aqui sai no seu nome." : "Esqueceu o PIN? Peça ao PCM para zerar e crie um novo."}
      </p>
    </main>
  );
}

function Tecla({ children, onClick, disabled, ...rest }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; "aria-label"?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} {...rest}
      className="flex h-16 items-center justify-center rounded-2xl border border-border bg-card text-2xl font-medium shadow-sm active:bg-muted disabled:opacity-40">
      {children}
    </button>
  );
}

/**
 * Usado pelas telas quando o celular deixou de estar conectado no meio do uso
 * (PCM desconectou, link trocado): recarrega para o layout mostrar o PIN.
 */
export function RecarregarAcesso() {
  useEffect(() => { window.location.reload(); }, []);
  return (
    <main className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </main>
  );
}
