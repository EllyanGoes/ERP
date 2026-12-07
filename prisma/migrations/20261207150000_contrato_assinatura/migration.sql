-- Assinatura: regras de cobrança recorrente no contrato (idempotente).
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaAutomatica" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaDiaEmissao" INTEGER;
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaForma" TEXT;
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaCompetencia" TEXT;
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaDescricaoNfse" TEXT;
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaEmitirNfse" BOOLEAN NOT NULL DEFAULT true;
