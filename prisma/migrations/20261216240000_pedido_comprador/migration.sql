-- PDV: quem está comprando/retirando pelo cliente (texto livre).
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "comprador" TEXT;
