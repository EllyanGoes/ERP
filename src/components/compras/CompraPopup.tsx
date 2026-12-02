"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import ModalPortal from "@/components/shared/ModalPortal";
import EscClose from "@/components/shared/EscClose";
import CompraDetalhe from "@/components/compras/CompraDetalhe";

export type CompraPopupAlvo = { numero: string; empresa: string | null; aba?: string | null; doc?: string | null };

/**
 * Popup da compra inteira (CompraDetalhe) com "Abrir em aba". Usado pelo Fluxo
 * de Compras e pela ficha do fornecedor.
 *
 * Sem Dialog/transform de propósito: um ancestral com transform vira a
 * referência dos "fixed" internos e o escurecido dos modais das abas (ex.:
 * Editar cotação) ficava cortado no popup.
 */
export default function CompraPopup({ alvo, onClose }: { alvo: CompraPopupAlvo; onClose: () => void }) {
  const router = useRouter();
  const [nav, setNav] = useState<{ aba: string | null; doc: string | null }>({ aba: alvo.aba ?? null, doc: alvo.doc ?? null });

  function abrirEmAba() {
    const qs = new URLSearchParams({
      ...(alvo.empresa ? { empresa: alvo.empresa } : {}),
      ...(nav.aba ? { aba: nav.aba } : {}),
      ...(nav.doc ? { doc: nav.doc } : {}),
    });
    onClose();
    const q = qs.toString();
    router.push(`/compras/compra/${encodeURIComponent(alvo.numero)}${q ? `?${q}` : ""}`);
  }

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/40 p-[2.5vh]"
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <EscClose onClose={onClose} />
        <div
          role="dialog"
          aria-label={`Compra ${alvo.numero}`}
          className="relative w-[min(1280px,95vw)] h-[95vh] overflow-y-auto rounded-xl bg-background shadow-2xl ring-1 ring-foreground/10"
        >
          <button
            type="button"
            onClick={onClose}
            title="Fechar (Esc)"
            className="absolute right-3 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
          <CompraDetalhe
            numeroCompra={alvo.numero}
            empresa={alvo.empresa}
            abaParam={nav.aba}
            docParam={nav.doc}
            onNavegar={({ aba, doc }) => setNav((a) => ({ aba: aba ?? a.aba, doc: doc ?? null }))}
            onAbrirEmAba={abrirEmAba}
          />
        </div>
      </div>
    </ModalPortal>
  );
}
