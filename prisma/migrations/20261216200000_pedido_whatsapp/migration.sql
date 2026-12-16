-- Pedido do Balcão feito a partir de uma conversa do WhatsApp (PDV). Idempotente.
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "waConversaId" TEXT;
CREATE INDEX IF NOT EXISTS "PedidoVenda_waConversaId_idx" ON "PedidoVenda"("waConversaId");
