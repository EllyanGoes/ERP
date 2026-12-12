"use client";

// Registro do service worker do app do mecânico (escopo /minhas-os/, o do ERP é
// /m) e aviso de "sem internet". Sem barra de abas: a lista de OS é a tela
// principal; Pedir serviço, Ler QR e Meu acesso ficam no cabeçalho dela.
import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

export default function BarraMecanico() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/minhas-os/" }).catch(() => {});
    const atualizar = () => setOffline(!navigator.onLine);
    atualizar();
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => { window.removeEventListener("online", atualizar); window.removeEventListener("offline", atualizar); };
  }, []);

  if (!offline) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-center gap-2 bg-warning px-4 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] text-center text-xs font-medium text-black">
      <WifiOff className="h-4 w-4 shrink-0" /> Sem internet — mostrando o que carregou por último. Para registrar, precisa de sinal.
    </div>
  );
}
