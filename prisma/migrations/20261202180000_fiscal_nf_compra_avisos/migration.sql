-- Fiscal × Compras: aviso de NF-e de entrada nova, data da manifestação, busca
-- ativa do XML completo e NF vinculada pela página da compra (radar ou papel).
ALTER TABLE "EmpresaFiscal" ADD COLUMN IF NOT EXISTS "avisarNotaEntrada" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "manifestadoEm" TIMESTAMP(3);
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "xmlTentativaEm" TIMESTAMP(3);
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfOrigem" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfNumero" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfSerie" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfChave" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfDataEmissao" TIMESTAMP(3);
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfValor" DECIMAL(15,2);
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfAnexoUrl" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfAnexoNome" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfRecebidaId" TEXT;
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfVinculadaEm" TIMESTAMP(3);
ALTER TABLE "PedidoCompra" ADD COLUMN IF NOT EXISTS "nfVinculadaPor" TEXT;
CREATE INDEX IF NOT EXISTS "PedidoCompra_nfChave_idx" ON "PedidoCompra" ("nfChave");
