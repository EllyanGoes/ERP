-- PDV: saída padrão do item na Venda balcão (AGORA, DEPOSITO).
ALTER TABLE "PdvConfig" ADD COLUMN IF NOT EXISTS "saidaPadrao" TEXT NOT NULL DEFAULT 'DEPOSITO';
