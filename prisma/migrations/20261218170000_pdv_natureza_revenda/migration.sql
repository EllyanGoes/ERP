-- PDV: natureza financeira dos pedidos de revenda (cimento, areia, brita…).
ALTER TABLE "PdvConfig" ADD COLUMN IF NOT EXISTS "naturezaRevendaId" TEXT;
