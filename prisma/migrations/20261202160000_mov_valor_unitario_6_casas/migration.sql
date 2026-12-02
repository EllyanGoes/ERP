-- Custo unitário da movimentação com 6 casas (alinha com o unitário do pedido/DE):
-- a contabilização da entrada é Σ qtd × valorUnitario das movimentações; com 4
-- casas, 500 × 0,11624 virava 58,10 em vez de 58,12. Idempotente.
ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "valorUnitario" TYPE DECIMAL(15,6);
