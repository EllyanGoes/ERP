"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type Decisao = "aprovar" | "reprovar";

/**
 * Folha inferior de confirmação da decisão. Aprovar também confirma (no
 * celular um toque acidental geraria um pedido de compras); reprovar pede o
 * motivo — obrigatório onde a regra do processo exige.
 */
export default function DecisaoSheet({
  aberto,
  decisao,
  titulo,
  descricao,
  motivoObrigatorio,
  onCancelar,
  onConfirmar,
}: {
  aberto: boolean;
  decisao: Decisao;
  titulo: string;
  descricao?: string;
  motivoObrigatorio?: boolean;
  onCancelar: () => void;
  /** Resolve com mensagem de erro (fica aberta) ou null (fecha). */
  onConfirmar: (observacao: string) => Promise<string | null>;
}) {
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (aberto) { setObs(""); setErro(""); setEnviando(false); }
  }, [aberto]);

  const reprovar = decisao === "reprovar";

  async function confirmar() {
    if (reprovar && motivoObrigatorio && !obs.trim()) { setErro("Informe o motivo da reprovação."); return; }
    setEnviando(true); setErro("");
    const e = await onConfirmar(obs.trim());
    setEnviando(false);
    if (e) setErro(e);
  }

  return (
    <Dialog.Root open={aberto} onOpenChange={(v) => { if (!v && !enviando) onCancelar(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-xl rounded-t-3xl bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom"
          aria-describedby={undefined}
        >
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-muted-foreground/30" />
          <Dialog.Title className="text-lg font-semibold">{titulo}</Dialog.Title>
          {descricao && <p className="mt-1 text-sm text-muted-foreground">{descricao}</p>}

          <label className="mt-4 block text-sm font-medium">
            {reprovar ? `Motivo${motivoObrigatorio ? "" : " (opcional)"}` : "Observação (opcional)"}
          </label>
          <textarea
            value={obs}
            onChange={(e) => setObs(e.target.value)}
            rows={3}
            autoFocus={reprovar}
            placeholder={reprovar ? "Por que está reprovando?" : ""}
            className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-ring/40"
          />
          {erro && <p className="mt-2 text-sm text-danger">{erro}</p>}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onCancelar}
              disabled={enviando}
              className="h-12 rounded-xl border border-border text-base font-medium active:bg-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={enviando}
              className={cn(
                "flex h-12 items-center justify-center gap-2 rounded-xl text-base font-semibold text-white disabled:opacity-70",
                reprovar ? "bg-red-600 active:bg-red-700" : "bg-emerald-600 active:bg-emerald-700",
              )}
            >
              {enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : reprovar ? <XCircle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
              {reprovar ? "Reprovar" : "Aprovar"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
