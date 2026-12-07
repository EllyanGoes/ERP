-- Asaas: cobrança + NFS-e por título a receber (idempotente).
ALTER TABLE "IntegracaoPagamento" ADD COLUMN IF NOT EXISTS "webhookToken" TEXT;
ALTER TABLE "IntegracaoPagamento" ADD COLUMN IF NOT EXISTS "webhookId" TEXT;
ALTER TABLE "IntegracaoPagamento" ADD COLUMN IF NOT EXISTS "configuracao" JSONB;

ALTER TABLE "ContaReceber" ADD COLUMN IF NOT EXISTS "contratoId" TEXT;
DO $$ BEGIN
  ALTER TABLE "ContaReceber" ADD CONSTRAINT "ContaReceber_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "ContaReceber_contratoId_idx" ON "ContaReceber"("contratoId");

CREATE TABLE IF NOT EXISTS "CobrancaAsaas" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "contaReceberId" TEXT NOT NULL,
  "asaasPaymentId" TEXT,
  "asaasCustomerId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ENVIANDO',
  "billingType" TEXT,
  "valor" DECIMAL(15,2) NOT NULL,
  "valorLiquido" DECIMAL(15,2),
  "linkFatura" TEXT,
  "linkBoleto" TEXT,
  "pagoEm" TIMESTAMP(3),
  "erro" TEXT,
  "nfseId" TEXT,
  "nfseStatus" TEXT,
  "nfseNumero" TEXT,
  "nfsePdfUrl" TEXT,
  "nfseXmlUrl" TEXT,
  "nfseErro" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CobrancaAsaas_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CobrancaAsaas_contaReceberId_key" ON "CobrancaAsaas"("contaReceberId");
CREATE UNIQUE INDEX IF NOT EXISTS "CobrancaAsaas_asaasPaymentId_key" ON "CobrancaAsaas"("asaasPaymentId");
CREATE UNIQUE INDEX IF NOT EXISTS "CobrancaAsaas_nfseId_key" ON "CobrancaAsaas"("nfseId");
CREATE INDEX IF NOT EXISTS "CobrancaAsaas_empresaId_status_idx" ON "CobrancaAsaas"("empresaId", "status");
DO $$ BEGIN
  ALTER TABLE "CobrancaAsaas" ADD CONSTRAINT "CobrancaAsaas_contaReceberId_fkey" FOREIGN KEY ("contaReceberId") REFERENCES "ContaReceber"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ClienteAsaas" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "clienteId" TEXT NOT NULL,
  "asaasCustomerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClienteAsaas_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ClienteAsaas_empresaId_clienteId_key" ON "ClienteAsaas"("empresaId", "clienteId");
DO $$ BEGIN
  ALTER TABLE "ClienteAsaas" ADD CONSTRAINT "ClienteAsaas_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AsaasEvento" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "evento" TEXT NOT NULL,
  "recursoId" TEXT,
  "payload" JSONB NOT NULL,
  "processadoEm" TIMESTAMP(3),
  "erro" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AsaasEvento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AsaasEvento_empresaId_createdAt_idx" ON "AsaasEvento"("empresaId", "createdAt");

-- API pública do Supabase fechada (RLS em tudo).
ALTER TABLE "CobrancaAsaas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClienteAsaas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AsaasEvento" ENABLE ROW LEVEL SECURITY;
