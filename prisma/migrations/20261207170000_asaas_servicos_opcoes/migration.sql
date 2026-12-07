-- Vários serviços de NFS-e (assinatura escolhe) + opções da cobrança avulsa (idempotente).
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "cobrancaServicoNfse" TEXT;
ALTER TABLE "CobrancaAsaas" ADD COLUMN IF NOT EXISTS "opcoes" JSONB;
