-- Gerenciador de certificados digitais (admin): descrição e log de acessos.
ALTER TABLE "CertificadoDigital" ADD COLUMN IF NOT EXISTS "descricao" TEXT;

CREATE TABLE IF NOT EXISTS "CertificadoAcesso" (
  "id" TEXT NOT NULL,
  "certificadoId" TEXT NOT NULL,
  "usuarioId" TEXT NOT NULL,
  "usuarioNome" TEXT NOT NULL,
  "acao" TEXT NOT NULL,
  "ip" TEXT,
  "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificadoAcesso_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CertificadoAcesso_certificadoId_criadoEm_idx" ON "CertificadoAcesso"("certificadoId", "criadoEm");
DO $$ BEGIN
  ALTER TABLE "CertificadoAcesso" ADD CONSTRAINT "CertificadoAcesso_certificadoId_fkey" FOREIGN KEY ("certificadoId") REFERENCES "CertificadoDigital"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "CertificadoAcesso" ENABLE ROW LEVEL SECURITY;
