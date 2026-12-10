"use client";

import { createContext, useContext, type ReactNode } from "react";
import { usePendentes, type Pendentes } from "./usePendentes";

const Ctx = createContext<Pendentes>({ compras: 0, exclusoes: 0, desligamentos: 0, vagas: 0, total: 0 });

/** Uma única consulta de pendências para o shell inteiro (badge + Início). */
export function PendentesProvider({ children }: { children: ReactNode }) {
  const p = usePendentes();
  return <Ctx.Provider value={p}>{children}</Ctx.Provider>;
}

export function usePendentesApp() {
  return useContext(Ctx);
}
