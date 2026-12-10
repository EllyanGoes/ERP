-- Material informado pelo mecânico (link) + anexos da OS. Idempotente.
ALTER TABLE "ManutOrdemMaterial" ADD COLUMN IF NOT EXISTS "informadoPor" TEXT;

CREATE TABLE IF NOT EXISTS "ManutOrdemAnexo" (
  "id" TEXT NOT NULL,
  "ordemId" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "tamanho" INTEGER NOT NULL,
  "tipo" TEXT NOT NULL,
  "criadoPor" TEXT,
  "colaboradorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ManutOrdemAnexo_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ManutOrdemAnexo_ordemId_idx" ON "ManutOrdemAnexo"("ordemId");
DO $$ BEGIN
  ALTER TABLE "ManutOrdemAnexo" ADD CONSTRAINT "ManutOrdemAnexo_ordemId_fkey" FOREIGN KEY ("ordemId") REFERENCES "ManutOrdem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ManutOrdemAnexo" ADD CONSTRAINT "ManutOrdemAnexo_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "ManutOrdemAnexo" ENABLE ROW LEVEL SECURITY;
