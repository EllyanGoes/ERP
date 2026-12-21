// Tabela de preço automática do PDV (benchmark Horus: Tipo Frete × Tipo Cliente).
// As tabelas já se chamam assim no cadastro: "CIF - ENTREGA - CONSUMIDOR",
// "FOB - RETIRADA - REVENDEDOR", "Entrega - Consumidor Final"… O pedido com
// algum item para entrega usa a de entrega (CIF); senão a de retirada (FOB).
// O tipo vem do cadastro do cliente (sem tipo = consumidor). Revendedor sem
// tabela própria usa a de consumidor do mesmo frete. Nada encontrado = null
// (o PDV segue a última tabela usada para o cliente).

const norm = (s: string) => s.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const ENTREGA = /\bCIF\b|ENTREGA/;
const RETIRADA = /\bFOB\b|RETIRADA/;

export function tabelaAutomatica<T extends { id: string; nome: string }>(tabelas: T[], entrega: boolean, revendedor: boolean): T | null {
  const doFrete = tabelas.filter((t) => { const n = norm(t.nome); return (entrega ? ENTREGA : RETIRADA).test(n) && !(entrega ? RETIRADA : ENTREGA).test(n); });
  const revenda = doFrete.filter((t) => /REVEND/.test(norm(t.nome)));
  const consumidor = doFrete.filter((t) => !/REVEND/.test(norm(t.nome)));
  const escolhida = revendedor ? (revenda.length === 1 ? revenda[0] : revenda.length === 0 && consumidor.length === 1 ? consumidor[0] : null) : consumidor.length === 1 ? consumidor[0] : null;
  return escolhida;
}

/** Texto curto do porquê da tabela (mostrado sob a escolha). */
export function motivoTabela(entrega: boolean, revendedor: boolean, nomeTabela: string): string {
  const semRevenda = revendedor && !/REVEND/.test(norm(nomeTabela));
  return `${entrega ? "entrega (CIF)" : "retirada (FOB)"} · ${revendedor ? (semRevenda ? "revendedor, sem tabela de revenda" : "revendedor") : "consumidor"}`;
}
