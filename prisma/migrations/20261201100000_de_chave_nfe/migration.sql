-- Documento de Entrada: chave de acesso da NF-e (importação/correção pelo XML).
ALTER TABLE "ConferenciaCompra" ADD COLUMN IF NOT EXISTS "chaveNFe" TEXT;
CREATE INDEX IF NOT EXISTS "ConferenciaCompra_chaveNFe_idx" ON "ConferenciaCompra" ("chaveNFe");
