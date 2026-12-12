"use client";

// Barra de abas do app do mecânico + aviso de "sem internet" + registro do
// service worker (escopo /minhas-os/, o do ERP é /m).
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ClipboardList, PlusCircle, UserRound, Wrench, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTecladoAberto } from "@/components/mobile/useTecladoAberto";

export default function BarraMecanico({ token, aFazer, emergencia }: { token: string; aFazer: number; emergencia: boolean }) {
  const path = usePathname();
  const base = `/minhas-os/${token}`;
  const [offline, setOffline] = useState(false);
  const teclado = useTecladoAberto();

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/minhas-os/" }).catch(() => {});
    const atualizar = () => setOffline(!navigator.onLine);
    atualizar();
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => { window.removeEventListener("online", atualizar); window.removeEventListener("offline", atualizar); };
  }, []);

  const abas = [
    { href: base, label: "OS", icon: Wrench, ativa: path === base || path.startsWith(`${base}/os/`), badge: aFazer },
    { href: `${base}/nova-ss`, label: "Pedir", icon: PlusCircle, ativa: path.startsWith(`${base}/nova-ss`) },
    { href: `${base}/ss`, label: "Minhas SS", icon: ClipboardList, ativa: path.startsWith(`${base}/ss`) },
    { href: `${base}/eu`, label: "Eu", icon: UserRound, ativa: path.startsWith(`${base}/eu`) },
  ];

  return (
    <>
      {offline && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex items-center justify-center gap-2 bg-warning px-4 py-2 text-center text-xs font-medium text-black">
          <WifiOff className="h-4 w-4 shrink-0" /> Sem internet — mostrando o que carregou por último. Para registrar, precisa de sinal.
        </div>
      )}
      <nav className={cn("fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur", teclado && "hidden")} aria-label="Menu do app">
        <ul className="mx-auto grid h-16 max-w-lg grid-cols-4">
          {abas.map((a) => (
            <li key={a.href}>
              <a href={a.href} aria-current={a.ativa ? "page" : undefined}
                className={cn("relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium", a.ativa ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground")}>
                <span className="relative">
                  <a.icon className="h-6 w-6" strokeWidth={a.ativa ? 2.4 : 1.8} />
                  {!!a.badge && (
                    <span className={cn("absolute -right-3 -top-1.5 min-w-5 rounded-full px-1 text-center text-[10px] font-bold leading-5 text-white tabular-nums", emergencia ? "bg-danger" : "bg-orange-600")}>
                      {a.badge > 99 ? "99+" : a.badge}
                    </span>
                  )}
                </span>
                {a.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
