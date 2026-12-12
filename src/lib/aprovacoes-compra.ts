// Aprovações de compras (AprovacaoSC) como a API /api/aprovacoes devolve —
// tipos e regras de exibição compartilhados entre a tela do desktop
// (src/app/(erp)/aprovacoes) e o app mobile (src/app/m/aprovacoes).

// ── Types ──────────────────────────────────────────────────────────────────────

export type SCItem = {
  quantidade: unknown;
  unidade: string | null;
  item: { descricao: string; unidadeMedida: string; unidade: { sigla: string } | null };
};

export type SC = {
  id: string; numero: string; numeroCompra: string | null; empresaId: string; status: string; prioridade: number;
  justificativa: string | null; motivo: string | null; solicitante: string | null; createdAt: string;
  filial: { id: string; nomeFantasia: string | null; razaoSocial: string } | null;
  itens: SCItem[];
};

export type Cotacao = {
  id: string; numero: string; numeroCompra: string | null; empresaId: string; nome: string | null; createdAt: string;
  necessidade: { numero: string; numeroCompra: string | null } | null;
  fornecedores: { status: string; totalCalculado: string | number | null; fornecedor: { razaoSocial: string; nomeFantasia: string | null } }[];
};

export type PedidoAprov = {
  id: string; numero: string; numeroCompra: string | null; empresaId: string; status: string; valorTotal: string | number | null; createdAt: string;
  fornecedor: { razaoSocial: string; nomeFantasia: string | null };
  _count: { itens: number };
};

export type Aprovacao = {
  id: string; etapaOrdem: number; etapaNome: string | null;
  status: "PENDENTE" | "APROVADO" | "REPROVADO";
  observacao: string | null; respondidoEm: string | null;
  createdAt: string; waMsgId: string | null;
  solicitadoPorNome: string | null;
  necessidade: SC | null;
  cotacao: Cotacao | null;
  pedidoCompra: PedidoAprov | null;
};

export const PRIORIDADE: Record<number, { label: string; cls: string }> = {
  1: { label: "Muito Baixa", cls: "text-muted-foreground" },
  2: { label: "Baixa",       cls: "text-blue-500" },
  3: { label: "Média",       cls: "text-amber-500" },
  4: { label: "Alta",        cls: "text-orange-500" },
  5: { label: "Crítica",     cls: "text-danger font-semibold" },
};

// ── Número da compra ─────────────────────────────────────────────────────────
// O processo (SC → CT → PC → DE) é identificado pelo número único da compra
// (PC-0430); os números internos de cada documento não aparecem na tela.

/** Número da compra de uma cotação (o da SC de origem prevalece), ou o próprio. */
export function compraDaCotacao(c: Cotacao): string {
  return c.necessidade?.numeroCompra || c.numeroCompra || c.necessidade?.numero || c.numero;
}

/** O pedido já leva o número da compra (PC-0430/2 no 2º pedido do processo). */
export function compraDoPedido(p: PedidoAprov): string {
  return p.numeroCompra && !p.numero.startsWith(p.numeroCompra) ? p.numeroCompra : p.numero;
}

export function numeroDaAprovacao(r: Aprovacao): string {
  if (r.necessidade) return r.necessidade.numeroCompra || r.necessidade.numero;
  if (r.cotacao) return compraDaCotacao(r.cotacao);
  if (r.pedidoCompra) return compraDoPedido(r.pedidoCompra);
  return "";
}

