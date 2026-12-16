-- Central da loja: o computador que liga os PDVs pela rede local quando a
-- internet cai (docs/pdv-prd.md). Uma por empresa. Idempotente.
CREATE TABLE IF NOT EXISTS "PdvCentral" (
  "empresaId" TEXT NOT NULL,
  "chave" TEXT NOT NULL,
  "computador" TEXT NOT NULL,
  "enderecos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "criadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PdvCentral_pkey" PRIMARY KEY ("empresaId"),
  CONSTRAINT "PdvCentral_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
ALTER TABLE "PdvCentral" ENABLE ROW LEVEL SECURITY;
