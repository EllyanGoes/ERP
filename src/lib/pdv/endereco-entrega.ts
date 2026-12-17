// Endereço de entrega de um pedido: o da aba Endereço do pedido; sem ele, o do
// cadastro do cliente.
export const SELECT_ENTREGA = {
  entregaLogradouro: true, entregaNumero: true, entregaComplemento: true, entregaBairro: true,
  entregaCidade: true, entregaEstado: true, entregaReferencia: true,
} as const;

type Pedido = {
  entregaLogradouro: string | null; entregaNumero: string | null; entregaComplemento: string | null; entregaBairro: string | null;
  entregaCidade: string | null; entregaEstado: string | null; entregaReferencia: string | null;
};
type Cliente = { logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; estado?: string | null };

export function enderecoDeEntrega(p: Pedido, c: Cliente) {
  const proprio = !!(p.entregaLogradouro || p.entregaBairro || p.entregaCidade);
  const e = proprio
    ? { rua: [p.entregaLogradouro, p.entregaNumero, p.entregaComplemento].filter(Boolean).join(", "), bairro: p.entregaBairro, cidade: p.entregaCidade, uf: p.entregaEstado }
    : { rua: [c.logradouro, c.numero].filter(Boolean).join(", "), bairro: c.bairro, cidade: c.cidade, uf: c.estado ?? null };
  return { endereco: e.rua || null, bairro: e.bairro, cidade: e.cidade, uf: e.uf, referencia: proprio ? p.entregaReferencia : null };
}
