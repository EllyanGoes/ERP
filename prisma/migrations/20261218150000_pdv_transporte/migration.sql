-- PDV › aba Transporte: tipo de frete e transportadora do pedido (opcionais).
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "tipoFrete" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "transportadora" TEXT;
