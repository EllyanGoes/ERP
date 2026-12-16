-- Recebimento feito no balcão sem internet (docs/pdv-prd.md). Idempotente.
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "pdvRecebimento" JSONB;
