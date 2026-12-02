"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ContasPagarTable, { type ContaPagarRow } from "@/components/financeiro/ContasPagarTable";

/**
 * Detalhe de UM título do Contas a Pagar fora da tela de CP (ex.: ficha do
 * fornecedor). Reusa o detalhe da ContasPagarTable (modo `soDetalhe`) — mesmos
 * campos e ações (pagar, reabrir, editar, vincular, anexos) — e acrescenta
 * "Abrir em aba" (/contas-pagar?abrir=<id>).
 */
export default function ContaPagarDetalhePopup({ id, onClose, onAlterado }: {
  id: string;
  onClose: () => void;
  /** Chamado depois de uma ação que muda o título (pagamento, estorno, edição…). */
  onAlterado?: () => void;
}) {
  const router = useRouter();
  const [row, setRow] = useState<ContaPagarRow | null>(null);
  const fechou = useRef(false);
  // onClose chega inline do pai: ref p/ não refazer o fetch a cada render dele.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const fechar = useCallback(() => {
    if (fechou.current) return;
    fechou.current = true;
    onCloseRef.current();
  }, []);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/contas-pagar/${id}/detalhe`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.data) {
      if (!fechou.current) { alert(j.error ?? "Não foi possível abrir o título."); fechar(); }
      return;
    }
    setRow(j.data);
  }, [id, fechar]);
  useEffect(() => { carregar(); }, [carregar]);

  if (!row) return null;
  return (
    <ContasPagarTable
      contas={[row]}
      soDetalhe={{
        onFechar: fechar,
        onAlterado: () => { carregar(); onAlterado?.(); },
        onAbrirEmAba: () => { fechar(); router.push(`/contas-pagar?abrir=${id}`); },
      }}
    />
  );
}
