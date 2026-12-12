"use client";

import { useEffect, useState } from "react";
import { Bell, ChevronLeft, BellOff, BellRing, Download, Loader2, LogOut, PlusSquare, RefreshCw, Share, ShieldAlert, Smartphone } from "lucide-react";
import { usePush, type ConfigPush } from "@/components/mobile/usePush";

const ehIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalado = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
type EventoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export default function PainelEu({ token, nome, empresas }: { token: string; nome: string; empresas: string[] }) {
  const cfg: ConfigPush = { escopo: "/minhas-os/", api: `/api/publico/minhas-os/${token}/push`, teste: `/api/publico/minhas-os/${token}/push?teste=1` };
  const push = usePush(cfg);
  const [app, setApp] = useState<"?" | "instalado" | "ios" | "android" | "outro">("?");
  const [evento, setEvento] = useState<EventoInstalar | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    setApp(instalado() ? "instalado" : ehIOS() ? "ios" : "outro");
    const h = (e: Event) => { e.preventDefault(); setEvento(e as EventoInstalar); setApp("android"); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  // Desconecta este celular (o servidor apaga o aparelho e os avisos dele) e
  // limpa a cópia das telas guardada para uso sem internet.
  async function sair() {
    if (!confirm("Sair deste celular? Para entrar de novo vai precisar do seu PIN.")) return;
    setOcupado(true);
    await fetch(`/api/publico/minhas-os/${token}/entrar`, { method: "DELETE" }).catch(() => null);
    if ("caches" in window) await caches.delete("mecanico-telas-v1").catch(() => false);
    location.replace(`/minhas-os/${token}`);
  }

  async function rodar(fn: () => Promise<unknown>) {
    setOcupado(true); setAviso("");
    const r = await fn();
    if (typeof r === "string") setAviso(r);
    setOcupado(false);
  }

  const cartao = "rounded-2xl border border-border bg-card p-4";
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 pb-6 pt-[calc(env(safe-area-inset-top)+1rem)]">
      <a href={`/minhas-os/${token}`} className="-ml-2 inline-flex h-11 items-center gap-1 pr-3 text-sm font-medium text-orange-600 active:opacity-70">
        <ChevronLeft className="h-5 w-5" /> Minhas OS
      </a>
      <div className="flex items-center gap-3">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-600 text-xl font-bold text-white">
          {nome.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold text-foreground">{nome}</p>
          <p className="truncate text-sm text-muted-foreground">{empresas.join(" · ") || "Manutenção"}</p>
        </div>
      </div>

      <section className={cartao}>
        <h2 className="mb-2 flex items-center gap-2 font-semibold text-foreground"><Bell className="h-5 w-5 text-orange-600" /> Avisos no celular</h2>
        {push.estado === "carregando" && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        {push.estado === "ativo" && (
          <>
            <p className="flex items-center gap-2 text-sm text-foreground"><BellRing className="h-4 w-4 text-success" /> Ligados neste celular: OS nova e emergência.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" disabled={ocupado} onClick={() => rodar(push.testar)} className="h-11 rounded-xl border border-border text-sm font-medium active:bg-muted">Enviar teste</button>
              <button type="button" disabled={ocupado} onClick={() => rodar(push.desativar)} className="h-11 rounded-xl border border-border text-sm font-medium text-danger active:bg-muted">Desligar</button>
            </div>
          </>
        )}
        {push.estado === "inativo" && (
          <>
            <p className="text-sm text-muted-foreground">Receba um aviso quando chegar OS para você — mesmo com o app fechado.</p>
            <button type="button" disabled={ocupado} onClick={() => rodar(push.ativar)} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 font-semibold text-white">
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ligar avisos
            </button>
          </>
        )}
        {push.estado === "ios-instalar" && <p className="text-sm text-muted-foreground">No iPhone, os avisos funcionam com o app na Tela de Início (veja abaixo) — iOS 16.4 ou mais novo.</p>}
        {push.estado === "bloqueado" && <p className="flex items-start gap-2 text-sm text-muted-foreground"><BellOff className="mt-0.5 h-4 w-4 shrink-0 text-danger" /> Avisos bloqueados neste celular. Libere nas configurações (Notificações) e volte aqui.</p>}
        {push.estado === "sem-suporte" && <p className="text-sm text-muted-foreground">Este navegador não recebe avisos. No Android, use o Chrome.</p>}
        {push.estado === "indisponivel" && <p className="text-sm text-muted-foreground">Os avisos ainda não foram configurados no servidor.</p>}
        {(push.erro || aviso) && <p className="mt-2 text-sm text-muted-foreground">{push.erro || aviso}</p>}
      </section>

      <section className={cartao}>
        <h2 className="mb-2 flex items-center gap-2 font-semibold text-foreground"><Smartphone className="h-5 w-5 text-orange-600" /> App na tela do celular</h2>
        {app === "instalado" && <p className="text-sm text-foreground">Você está usando o app instalado. ✅</p>}
        {app === "android" && (
          <button type="button" onClick={async () => { await evento?.prompt(); const r = await evento?.userChoice.catch(() => null); if (r?.outcome === "accepted") setApp("instalado"); }}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 font-semibold text-white"><Download className="h-5 w-5" /> Instalar o Minhas OS</button>
        )}
        {app === "ios" && (
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>No Safari, toque em <Share className="inline h-4 w-4" /> Compartilhar</li>
            <li>Escolha <PlusSquare className="inline h-4 w-4" /> “Adicionar à Tela de Início”</li>
            <li>Abra pelo ícone laranja <b>Minhas OS</b></li>
          </ol>
        )}
        {app === "outro" && <p className="text-sm text-muted-foreground">No Chrome, toque no menu ⋮ e escolha “Instalar app” ou “Adicionar à tela inicial”.</p>}
      </section>

      <section className={cartao}>
        <h2 className="mb-1 flex items-center gap-2 font-semibold text-foreground"><ShieldAlert className="h-5 w-5 text-orange-600" /> Seu acesso é pessoal</h2>
        <p className="text-sm text-muted-foreground">Tudo que você registra aqui sai no seu nome. Não conte seu PIN para ninguém. Se perder o celular, avise o PCM para desconectar. Esqueceu o PIN? O PCM zera e você cria outro.</p>
      </section>

      <button type="button" disabled={ocupado} onClick={sair}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border text-sm font-medium text-danger active:bg-muted">
        <LogOut className="h-4 w-4" /> Sair deste celular
      </button>

      <button type="button" onClick={() => location.reload()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm text-muted-foreground active:bg-muted">
        <RefreshCw className="h-4 w-4" /> Recarregar o app
      </button>
    </main>
  );
}
