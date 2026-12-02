-- Preço unitário com 6 casas: com 2 casas o DE recalculava total = qtd × unitário
-- arredondado (100 × 0,84 = 84,00 em vez de 83,73) e o CP divergia da NF/pedido.
-- Idempotente: ALTER TYPE para o mesmo tipo é no-op; backfills só tocam linhas divergentes.
ALTER TABLE "PedidoCompraItem"      ALTER COLUMN "precoUnitario" TYPE DECIMAL(15,6);
ALTER TABLE "ConferenciaCompraItem" ALTER COLUMN "vlrUnitario"   TYPE DECIMAL(15,6);
ALTER TABLE "CotacaoFornecedorItem" ALTER COLUMN "precoUnitario" TYPE DECIMAL(15,6);

-- Unitário exato do pedido a partir do total gravado (o total sempre foi o certo).
UPDATE "PedidoCompraItem"
   SET "precoUnitario" = ROUND("valorTotal" / "quantidade", 6)
 WHERE "quantidade" > 0 AND "valorTotal" IS NOT NULL
   AND ABS("quantidade" * "precoUnitario" - "valorTotal") > 0.005;

-- Unitário exato da entrada a partir do total da linha (linhas sem desconto).
UPDATE "ConferenciaCompraItem"
   SET "vlrUnitario" = ROUND("vlrTotal" / "quantidadeRecebida", 6)
 WHERE "quantidadeRecebida" > 0 AND "vlrTotal" IS NOT NULL AND "vlrUnitario" IS NOT NULL
   AND COALESCE("desconto", 0) = 0
   AND ABS("quantidadeRecebida" * "vlrUnitario" - "vlrTotal") > 0.005;
