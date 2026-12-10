"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft } from "lucide-react";
import FormNovaSS from "@/components/manutencao/FormNovaSS";
import type { AtivoLookup } from "@/components/manutencao/comum";

export default function NovaSSMecanico({ token, abrirQR }: { token: string; abrirQR: boolean }) {
  const [ativos, setAtivos] = useState<AtivoLookup[]>([]);
  const base = `/api/publico/minhas-os/${token}`;
  const voltar = `/minhas-os/${token}`;
  useEffect(() => {
    fetch(`${base}/ativos`).then((r) => r.json()).then((j) => setAtivos(j.data ?? [])).catch(() => {});
  }, [base]);
  const api = useMemo(() => ({
    criar: `${base}/solicitacao`,
    porQr: (t: string) => `${base}/ativos?qr=${encodeURIComponent(t)}`,
    anexos: (id: string) => `${base}/solicitacao/${id}/anexos`,
  }), [base]);
  return (
    <main className="min-h-screen bg-background">
      <FormNovaSS
        ativos={ativos}
        api={api}
        abrirQR={abrirQR}
        depois={{ href: voltar, label: "Voltar para Minhas OS" }}
        cabecalho={(t) => (
          <header className="sticky top-0 z-20 border-b border-border bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur">
            <div className="mx-auto flex max-w-lg items-center gap-1 px-2 py-2">
              <a href={voltar} aria-label="Voltar" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted"><ChevronLeft className="h-6 w-6" /></a>
              <p className="font-semibold text-foreground">{t}</p>
            </div>
          </header>
        )}
      />
    </main>
  );
}
