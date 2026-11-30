-- SST: fluxo de certificados de treinamento (a solicitar → solicitado → emitido).
ALTER TABLE "SstTreinamentoTipo" ADD COLUMN IF NOT EXISTS "emiteCertificado" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SstTreinamentoParticipante" ADD COLUMN IF NOT EXISTS "certificadoSolicitadoEm" TIMESTAMP(3);
ALTER TABLE "SstTreinamentoParticipante" ADD COLUMN IF NOT EXISTS "certificadoSolicitadoPor" TEXT;
-- Integração de segurança é interna: comprova pela lista de presença.
UPDATE "SstTreinamentoTipo" SET "emiteCertificado" = false WHERE lower("nome") LIKE 'integra%' AND "emiteCertificado" = true;
