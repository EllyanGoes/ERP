"use client";

import { useEffect, type ReactNode } from "react";
import BottomNav from "./BottomNav";
import { PendentesProvider } from "./PendentesContext";

/**
 * Casca do app mobile: conteúdo rolável + barra inferior fixa (alcance do
 * polegar), respeitando as áreas seguras do iPhone (notch / indicador home).
 * Cada tela desenha o próprio topo com <MobileHeader>.
 */
export default function MobileShell({ children }: { children: ReactNode }) {
  // PWA: registra o service worker (offline das telas do app). Falha é
  // silenciosa — o app funciona igual sem ele.
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/m" }).catch(() => {});
    }
  }, []);

  return (
    <PendentesProvider>
      <div className="min-h-[100dvh] bg-muted/40 text-foreground">
        <main className="mx-auto max-w-xl pb-[calc(4.5rem+env(safe-area-inset-bottom))]">{children}</main>
        <BottomNav />
      </div>
    </PendentesProvider>
  );
}
