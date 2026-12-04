-- Chave de envio da Nova compra/solicitação (idempotência do POST).
ALTER TABLE "NecessidadeCompra" ADD COLUMN IF NOT EXISTS "chaveEnvio" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "NecessidadeCompra_chaveEnvio_key" ON "NecessidadeCompra"("chaveEnvio");
