"use client";

// Popup do PDV (inclusões: pedido, cliente, entrega, carga). ESC e clique fora fecham.
import EscClose from "@/components/shared/EscClose";
import { cn } from "@/lib/utils";

export default function Popup({ titulo, descricao, fechar, children, largura = "max-w-lg" }: {
  titulo: string; descricao?: string; fechar: () => void; children: React.ReactNode; largura?: string;
}) {
  return (
    <div role="dialog" aria-modal="true" data-popup aria-label={titulo} className="fixed inset-0 z-50 !m-0 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }}>
      <EscClose onClose={fechar} />
      <div className={cn("max-h-[92vh] w-full overflow-y-auto rounded-xl border border-border bg-card p-5 text-left shadow-2xl", largura)}>
        <h3 className="text-lg font-bold">{titulo}</h3>
        {descricao ? <p className="mb-4 text-sm text-muted-foreground">{descricao}</p> : <div className="mb-4" />}
        {children}
      </div>
    </div>
  );
}
