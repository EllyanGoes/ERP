"use client";

import { useEffect, useRef, useState } from "react";
// Busca o endereço de um CEP (rota /api/cep). null = não achou ou sem internet.
export type EnderecoCep = { cep: string; logradouro: string; bairro: string; cidade: string; estado: string };

export const soDigitosCep = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").slice(0, 8);
export const formatarCep = (v: string) => { const d = soDigitosCep(v); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };

export async function buscarCep(cep: string): Promise<EnderecoCep | null> {
  const d = soDigitosCep(cep);
  if (d.length !== 8) return null;
  try {
    const r = await fetch(`/api/cep/${d}`, { credentials: "include" });
    if (!r.ok) return null;
    return (await r.json())?.data ?? null;
  } catch { return null; }
}

/** Junta o achado ao endereço: rua/bairro/cidade/UF do CEP; número e complemento ficam. */
export function aplicarCep<T extends { cep?: string | null; logradouro?: string | null; bairro?: string | null; cidade?: string | null; estado?: string | null }>(atual: T, e: EnderecoCep): T {
  return {
    ...atual, cep: formatarCep(e.cep),
    logradouro: e.logradouro || atual.logradouro || "", bairro: e.bairro || atual.bairro || "",
    cidade: e.cidade || atual.cidade || "", estado: e.estado || atual.estado || "",
  };
}

/**
 * Preenche sozinho ao completar os 8 números do CEP. `aplicar` recebe o achado
 * (use a forma funcional do setState para não perder o que foi digitado).
 * Devolve o estado da busca para mostrar "Buscando CEP…" / "CEP não encontrado".
 */
export function useCepAuto(cep: string | null | undefined, aplicar: (e: EnderecoCep) => void): "" | "buscando" | "nao-achou" {
  const [estado, setEstado] = useState<"" | "buscando" | "nao-achou">("");
  const ultimo = useRef(soDigitosCep(cep)); // CEP que já veio preenchido não busca de novo
  const aplicarRef = useRef(aplicar);
  aplicarRef.current = aplicar;
  const d = soDigitosCep(cep);
  useEffect(() => {
    if (d.length !== 8) { if (d.length < 8) ultimo.current = d; setEstado(""); return; }
    if (d === ultimo.current) return;
    ultimo.current = d;
    let vivo = true;
    setEstado("buscando");
    void buscarCep(d).then((e) => {
      if (!vivo) return;
      if (e) { aplicarRef.current(e); setEstado(""); } else setEstado("nao-achou");
    });
    return () => { vivo = false; };
  }, [d]);
  return estado;
}
