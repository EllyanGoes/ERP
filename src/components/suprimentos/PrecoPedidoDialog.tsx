"use client";

// Pergunta quando o preço digitado na entrada difere do preço do pedido de
// compra (mesmo item, mesma unidade). O usuário escolhe manter o valor da
// entrada (vira custo de estoque e contas a pagar) ou voltar ao do pedido.
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/lib/utils";

export type PrecoPergunta = { id: string; descricao: string; novo: number; pedido: number; quantidade: number };

export default function PrecoPedidoDialog({ pergunta, onManter, onVoltar, onFechar }: {
  pergunta: PrecoPergunta | null;
  onManter: (p: PrecoPergunta) => void;
  onVoltar: (p: PrecoPergunta) => void;
  onFechar: () => void;
}) {
  if (!pergunta) return null;
  const q = pergunta.quantidade;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Preço diferente do pedido</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm">
          <p className="font-medium">{pergunta.descricao}</p>
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 tabular-nums">
            <span className="text-muted-foreground">No pedido</span>
            <span className="text-right">{formatBRL(pergunta.pedido)}{q > 0 && <span className="text-muted-foreground"> · {formatBRL(pergunta.pedido * q)}</span>}</span>
            <span className="text-muted-foreground">Na entrada</span>
            <span className="text-right font-semibold text-warning">{formatBRL(pergunta.novo)}{q > 0 && <span className="text-muted-foreground font-normal"> · {formatBRL(pergunta.novo * q)}</span>}</span>
            {q > 0 && <>
              <span className="text-muted-foreground">Diferença</span>
              <span className="text-right font-semibold">{formatBRL((pergunta.novo - pergunta.pedido) * q)}</span>
            </>}
          </div>
          <p className="text-muted-foreground">O valor da entrada vira o custo do estoque e o contas a pagar. Confirme se é o preço da nota.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onVoltar(pergunta)}>Voltar ao preço do pedido</Button>
          <Button onClick={() => onManter(pergunta)}>Manter {formatBRL(pergunta.novo)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
