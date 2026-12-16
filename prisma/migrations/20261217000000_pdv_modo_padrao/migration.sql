-- PDV: como o pedido sai por padrão (CAIXA = pagar agora; FATURAR = a prazo, direto para a expedição).
ALTER TABLE "PdvConfig" ADD COLUMN IF NOT EXISTS "modoPadrao" TEXT NOT NULL DEFAULT 'CAIXA';
