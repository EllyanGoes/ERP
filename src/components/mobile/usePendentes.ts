"use client";

import { useCallback, useEffect, useState } from "react";
import { usePollingVisivel } from "@/lib/use-polling-visivel";

export type Pendentes = { compras: number; exclusoes: number; desligamentos: number; vagas: number; total: number };
const ZERO: Pendentes = { compras: 0, exclusoes: 0, desligamentos: 0, vagas: 0, total: 0 };

async function contar(url: string): Promise<number> {
  try {
    const r = await fetch(url);
    if (!r.ok) return 0; // sem o módulo (403) = nada pendente p/ este usuário
    return (await r.json()).pendingCount ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Pendências de aprovação do usuário logado — as mesmas 4 filas do botão de
 * aprovações do desktop (AprovacoesButton). Atualiza a cada 60s com a tela
 * visível e quando alguma tela avisa "aprovacoes:changed".
 */
export function usePendentes(): Pendentes {
  const [p, setP] = useState<Pendentes>(ZERO);
  const carregar = useCallback(async () => {
    const [compras, exclusoes, desligamentos, vagas] = await Promise.all([
      contar("/api/aprovacoes?status=PENDENTE&limit=1"),
      contar("/api/aprovacoes/exclusoes?status=PENDENTE"),
      contar("/api/rh/desligamentos?aguardandoMinha=1"),
      contar("/api/rh/requisicoes?aguardandoMinha=1"),
    ]);
    setP({ compras, exclusoes, desligamentos, vagas, total: compras + exclusoes + desligamentos + vagas });
  }, []);
  usePollingVisivel(carregar, 60_000);
  useEffect(() => {
    const on = () => { void carregar(); };
    window.addEventListener("aprovacoes:changed", on);
    return () => window.removeEventListener("aprovacoes:changed", on);
  }, [carregar]);
  return p;
}
