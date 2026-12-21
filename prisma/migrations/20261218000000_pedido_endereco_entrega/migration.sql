-- Endereço de entrega no pedido de venda (PDV › pedido › aba Endereço). Só adiciona colunas.
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaCep" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaLogradouro" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaNumero" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaComplemento" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaBairro" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaCidade" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaEstado" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "entregaReferencia" TEXT;
