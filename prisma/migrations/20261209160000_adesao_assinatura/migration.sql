-- Adesão do colaborador à assinatura eletrônica dos documentos de SST.
ALTER TABLE "Colaborador" ADD COLUMN IF NOT EXISTS "adesaoAssinaturaEm" TIMESTAMP(3);
ALTER TABLE "Colaborador" ADD COLUMN IF NOT EXISTS "adesaoAssinaturaDocId" TEXT;
ALTER TABLE "Colaborador" ADD COLUMN IF NOT EXISTS "adesaoAssinaturaTelefone" TEXT;
