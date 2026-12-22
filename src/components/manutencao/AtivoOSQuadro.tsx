"use client";

// Kanban das OS de um ativo (aba Ordens de serviço da ficha): o mesmo quadro de
// /pcm/os, com o histórico inteiro do ativo. Clicar no cartão abre a OS no popup
// de registro; arrastar executa a ação do motor.
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, X } from "lucide-react";
import OSKanbanView from "./OSKanbanView";
import type { OSResumo } from "./os-quadro";

export default function AtivoOSQuadro({ ativoId, onMudou }: { ativoId: string; onMudou?: () => void }) {
  const router = useRouter();
  const [ordens, setOrdens] = useState<OSResumo[]>([]);
  const [podeValidar, setPodeValidar] = useState(false);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(false);
  const [aviso, setAviso] = useState("");

  // Só a resposta da ÚLTIMA busca vale (troca de ativo, recarga ao focar).
  const reqSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++reqSeq.current;
    const res = await fetch(`/api/pcm/os?${new URLSearchParams({ situacao: "todas", ativoId })}`).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (seq !== reqSeq.current) return;
    setLoading(false);
    if (!res?.ok || !j) { setErro(true); return; }
    setErro(false);
    // A API traz também as OS em que o ativo é adicional; a ficha conta só as próprias.
    setOrdens(((j.data ?? []) as OSResumo[]).filter((o) => o.ativo?.id === ativoId));
    setPodeValidar(!!j.podeValidar);
  }, [ativoId]);

  useEffect(() => { setLoading(true); setOrdens([]); load(); }, [load]);
  useEffect(() => {
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(""), 7000);
    return () => clearTimeout(t);
  }, [aviso]);

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>;
  if (erro && ordens.length === 0) return <p className="text-sm text-danger">Não foi possível carregar as OS do ativo.</p>;

  return (
    <div className="space-y-2">
      {aviso && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 px-3 py-2 text-sm text-foreground" role="alert">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-danger" />
          <span className="flex-1 whitespace-pre-line">{aviso}</span>
          <button type="button" aria-label="Fechar aviso" onClick={() => setAviso("")} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
        </div>
      )}
      <div className="-mx-3 h-[calc(88vh-20rem)] min-h-[20rem]">
        <OSKanbanView
          historico
          ordens={ordens}
          podeValidar={podeValidar}
          onAbrir={(id) => router.push(`/pcm/os/${id}`)}
          onAtualizarLocal={(id, patch) => setOrdens((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)))}
          onRecarregar={() => { load(); onMudou?.(); }}
          onAviso={setAviso}
        />
      </div>
    </div>
  );
}
