"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/session-context";

/**
 * Colaborador do usuário logado (cadastro com usuarioId), lembrado na sessão
 * do navegador: a página da OS já abre identificada quando ele é executante.
 */
async function meuColaboradorId(usuarioId: string): Promise<string | null> {
  const chave = `m-colaborador-${usuarioId}`;
  const salvo = sessionStorage.getItem(chave);
  if (salvo !== null) return salvo || null;
  const j = await fetch("/api/pcm/lookups").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const c = (j?.data?.colaboradores as { id: string; usuarioId: string | null }[] | undefined)?.find((x) => x.usuarioId === usuarioId);
  sessionStorage.setItem(chave, c?.id ?? "");
  return c?.id ?? null;
}

/**
 * Abre a OS na página de execução pelo celular (/os/<link>) — a mesma que os
 * mecânicos recebem por WhatsApp: estado, horas, checklist, itens e encerrar.
 */
export default function AbrirOS({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  const { user } = useSession();
  const [abrindo, setAbrindo] = useState(false);
  async function abrir() {
    setAbrindo(true);
    const [r, eu] = await Promise.all([
      fetch(`/api/pcm/os/${id}/link`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null),
      user ? meuColaboradorId(user.id) : Promise.resolve(null),
    ]);
    const j = await r?.json().catch(() => null);
    if (j?.data?.url) window.location.href = new URL(j.data.url).pathname + (eu ? `?eu=${encodeURIComponent(eu)}` : "");
    else setAbrindo(false);
  }
  return (
    <button type="button" onClick={abrir} disabled={abrindo} className={cn(className, abrindo && "opacity-60")}>
      {children}
    </button>
  );
}
