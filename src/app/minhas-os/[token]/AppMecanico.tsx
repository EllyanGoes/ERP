"use client";

// Faixa do "Minhas OS" que transforma o link pessoal em app do mecânico:
// 1) instalar na tela inicial (Android: botão; iPhone: passo a passo do Safari);
// 2) ativar notificações de OS nova / emergência (push do colaborador);
// O service worker fica no escopo /minhas-os/ (o do ERP é /m).
import { useEffect, useState } from "react";
import { Bell, BellRing, Download, Loader2, PlusSquare, Share, X } from "lucide-react";
import { usePush, type ConfigPush } from "@/components/mobile/usePush";

type EventoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const ehIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalado = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export default function AppMecanico({ token }: { token: string }) {
  const cfg: ConfigPush = {
    escopo: "/minhas-os/",
    api: `/api/publico/minhas-os/${token}/push`,
    teste: `/api/publico/minhas-os/${token}/push?teste=1`,
  };
  const push = usePush(cfg);
  const [app, setApp] = useState<"carregando" | "instalado" | "ios" | "android" | "outro">("carregando");
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [dispensado, setDispensado] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const chave = "minhas-os-instalar-dispensado";

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/minhas-os/" }).catch(() => {});
    setDispensado(localStorage.getItem(chave) === "1");
    setApp(instalado() ? "instalado" : ehIOS() ? "ios" : "outro");
    const h = (e: Event) => { e.preventDefault(); setEvento(e as EventoInstalar); setApp("android"); };
    window.addEventListener("beforeinstallprompt", h);
    const ok = () => setApp("instalado");
    window.addEventListener("appinstalled", ok);
    return () => { window.removeEventListener("beforeinstallprompt", h); window.removeEventListener("appinstalled", ok); };
  }, []);

  async function instalar() {
    if (!evento) return;
    await evento.prompt();
    const r = await evento.userChoice.catch(() => null);
    if (r?.outcome === "accepted") setApp("instalado");
    setEvento(null);
  }

  async function ligar() {
    setOcupado(true); setAviso("");
    await push.ativar();
    setOcupado(false);
  }
  async function testar() {
    setOcupado(true);
    setAviso(await push.testar());
    setOcupado(false);
  }

  const mostrarInstalar = !dispensado && (app === "android" || app === "ios");
  const mostrarPush = push.estado === "inativo" || push.estado === "ativo" || (push.estado === "bloqueado");

  if (!mostrarInstalar && !mostrarPush) return null;
  return (
    <div className="max-w-lg mx-auto space-y-2 px-4 pt-3">
      {mostrarInstalar && (
        <div className="relative rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4 pr-10">
          <button type="button" aria-label="Dispensar" onClick={() => { localStorage.setItem(chave, "1"); setDispensado(true); }}
            className="absolute right-2 top-2 p-2 text-muted-foreground"><X className="h-4 w-4" /></button>
          <p className="flex items-center gap-2 font-semibold text-foreground"><Download className="h-5 w-5 text-orange-600" /> Coloque o Minhas OS na tela do celular</p>
          {app === "android" ? (
            <>
              <p className="mt-1 text-sm text-muted-foreground">Abre direto nas suas OS, como um app, e recebe aviso de OS nova.</p>
              <button type="button" onClick={instalar} className="mt-3 h-11 w-full rounded-xl bg-orange-600 font-semibold text-white active:opacity-90">Instalar</button>
            </>
          ) : (
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>No Safari, toque em <Share className="inline h-4 w-4" /> Compartilhar</li>
              <li>Escolha <PlusSquare className="inline h-4 w-4" /> “Adicionar à Tela de Início”</li>
              <li>Abra pelo ícone <b>Minhas OS</b> e ative os avisos</li>
            </ol>
          )}
        </div>
      )}
      {mostrarPush && (
        <div className="rounded-2xl border border-border bg-card p-4">
          {push.estado === "ativo" ? (
            <div className="flex items-center gap-3">
              <BellRing className="h-5 w-5 shrink-0 text-success" />
              <p className="flex-1 text-sm text-foreground">Avisos de OS nova ligados neste celular.</p>
              <button type="button" onClick={testar} disabled={ocupado} className="h-9 rounded-lg border border-border px-3 text-sm active:bg-muted">Testar</button>
            </div>
          ) : push.estado === "bloqueado" ? (
            <p className="text-sm text-muted-foreground">Os avisos estão bloqueados neste celular. Libere nas configurações do navegador para receber OS nova.</p>
          ) : (
            <div className="flex items-center gap-3">
              <Bell className="h-5 w-5 shrink-0 text-orange-600" />
              <p className="flex-1 text-sm text-foreground">Receber aviso quando chegar OS nova ou emergência</p>
              <button type="button" onClick={ligar} disabled={ocupado} className="flex h-9 items-center gap-1 rounded-lg bg-orange-600 px-3 text-sm font-semibold text-white">
                {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ativar
              </button>
            </div>
          )}
          {(push.erro || aviso) && <p className="mt-2 text-xs text-muted-foreground">{push.erro || aviso}</p>}
        </div>
      )}
    </div>
  );
}
