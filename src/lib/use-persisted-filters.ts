"use client";
/**
 * usePersistedFilters
 *
 * Persiste o estado de filtros de uma página no localStorage com chave por usuário.
 * Chave: `erp:filters:{userId}:{pageKey}`
 *
 * Uso:
 *   const [f, setF] = usePersistedFilters("necessidades", { search: "", status: "todos" });
 *   const { search, status } = f;
 *   setF({ search: "novo" });          // atualiza só search
 *   setF(prev => ({ ...prev, ... }));  // callback form
 */

import { useState, useCallback } from "react";
import { useSession } from "@/lib/session-context";
import { jaHidratou, marcarHidratado, useLayoutEffectIso } from "@/lib/hidratacao";

function storageKey(userId: string, pageKey: string): string {
  return `erp:filters:${userId}:${pageKey}`;
}

type Updater<T> = Partial<T> | ((prev: T) => Partial<T>);

export function usePersistedFilters<T extends Record<string, unknown>>(
  pageKey: string,
  defaults: T,
): [T, (updates: Updater<T>) => void] {
  const { user } = useSession();
  const userId = user?.id ?? "anon";

  // Initialise: try to restore from localStorage, merge over defaults so new
  // fields added later fall back to their default values gracefully.
  // Durante a hidratação o 1º render usa os padrões (igual ao HTML do servidor);
  // o efeito de [userId] abaixo aplica o salvo logo após montar.
  const [state, setStateRaw] = useState<T>(() => {
    if (typeof window === "undefined" || !jaHidratou()) return defaults;
    try {
      const raw = localStorage.getItem(storageKey(userId, pageKey));
      if (raw) return { ...defaults, ...JSON.parse(raw) } as T;
    } catch {
      // ignore corrupt data
    }
    return defaults;
  });

  // Aplica o salvo (montagem durante a hidratação) e recarrega se o usuário
  // mudar — em layout effect, antes de pintar.
  useLayoutEffectIso(() => {
    marcarHidratado();
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(storageKey(userId, pageKey));
      setStateRaw(raw ? ({ ...defaults, ...JSON.parse(raw) } as T) : defaults);
    } catch {
      setStateRaw(defaults);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const setFilters = useCallback(
    (updates: Updater<T>) => {
      setStateRaw((prev) => {
        const partial = typeof updates === "function" ? updates(prev) : updates;
        const next = { ...prev, ...partial };
        try {
          localStorage.setItem(storageKey(userId, pageKey), JSON.stringify(next));
        } catch {
          // localStorage full or unavailable — update state anyway
        }
        return next;
      });
    },
    [userId, pageKey],
  );

  return [state, setFilters];
}
