"use client";

// Tela de erro do PDV e do app de campo, no lugar do "Application error" do Next.
import { useEffect, useState } from "react";
import { ehVersaoAntiga, recarregarVersaoNova } from "@/lib/versao-nova";

export default function ErroDoPrograma({ error, reset, guardado }: { error: Error & { digest?: string }; reset: () => void; guardado: string }) {
  const versao = ehVersaoAntiga(error);
  const [tentou, setTentou] = useState(false);
  useEffect(() => { if (versao && !recarregarVersaoNova()) setTentou(true); }, [versao]);
  if (versao && !tentou) return <div className="flex min-h-[100dvh] items-center justify-center p-6 text-muted-foreground">Atualizando para a versão nova…</div>;
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-slate-100 p-6 dark:bg-background">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6">
        <h1 className="text-xl font-bold">{versao ? "Falta atualizar o programa" : "Esta tela deu erro"}</h1>
        <p>{versao ? (navigator.onLine ? "Saiu uma versão nova. Toque em Recarregar." : "Saiu uma versão nova. Quando a internet voltar, toque em Recarregar.") : "Toque em Tentar de novo. Se continuar, recarregue e, se ainda assim não abrir, mande um print para o suporte."} {guardado}</p>
        <div className="flex flex-wrap gap-2">
          {!versao && <button type="button" onClick={reset} className="min-h-11 rounded-lg border border-border px-4 font-semibold">Tentar de novo</button>}
          <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-lg bg-blue-700 px-4 font-semibold text-white">Recarregar</button>
        </div>
        {!versao && <p className="break-words text-xs text-muted-foreground">{error.message}{error.digest ? ` (${error.digest})` : ""}</p>}
      </div>
    </main>
  );
}
