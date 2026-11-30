"use client";

// Aviso "Nova versão disponível · Atualizar": o ERP é uma página única (as abas
// internas não recarregam o código), então depois de um deploy quem está com a
// janela aberta continua na versão antiga. Compara a versão do build carregado
// com /api/versao ao voltar o foco e a cada 5 minutos; se mudou, mostra a faixa.
import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

const ATUAL = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
const INTERVALO_MS = 5 * 60_000;

export default function NovaVersaoAviso() {
  const [nova, setNova] = useState(false);
  const [dispensado, setDispensado] = useState(false);

  useEffect(() => {
    if (ATUAL === "dev") return; // local: sem aviso
    let vivo = true;
    const checar = async () => {
      if (document.visibilityState === "hidden") return;
      const j = await fetch("/api/versao", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (vivo && j?.versao && j.versao !== "dev" && j.versao !== ATUAL) setNova(true);
    };
    checar();
    const t = setInterval(checar, INTERVALO_MS);
    window.addEventListener("focus", checar);
    document.addEventListener("visibilitychange", checar);
    return () => { vivo = false; clearInterval(t); window.removeEventListener("focus", checar); document.removeEventListener("visibilitychange", checar); };
  }, []);

  if (!nova || dispensado) return null;
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-3 rounded-full border border-info/40 bg-card shadow-xl pl-4 pr-2 py-1.5 text-sm" role="status">
      <span className="w-2 h-2 rounded-full bg-info animate-pulse" />
      <span className="text-foreground">Nova versão do ERP disponível</span>
      <button onClick={() => window.location.reload()} className="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3 py-1 text-xs font-medium hover:opacity-90">
        <RefreshCw className="w-3.5 h-3.5" /> Atualizar
      </button>
      <button onClick={() => setDispensado(true)} className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted" title="Agora não"><X className="w-3.5 h-3.5" /></button>
    </div>
  );
}
