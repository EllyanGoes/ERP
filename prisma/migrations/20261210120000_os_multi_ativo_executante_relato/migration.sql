-- OS com vários ativos e vários executantes + relato do serviço executado por executante.

CREATE TABLE IF NOT EXISTS "ManutOrdemAtivo" (
  "ordemId" TEXT NOT NULL,
  "ativoId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ManutOrdemAtivo_pkey" PRIMARY KEY ("ordemId", "ativoId")
);
CREATE INDEX IF NOT EXISTS "ManutOrdemAtivo_ativoId_idx" ON "ManutOrdemAtivo"("ativoId");
DO $$ BEGIN
  ALTER TABLE "ManutOrdemAtivo" ADD CONSTRAINT "ManutOrdemAtivo_ordemId_fkey" FOREIGN KEY ("ordemId") REFERENCES "ManutOrdem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "ManutOrdemAtivo" ADD CONSTRAINT "ManutOrdemAtivo_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "ManutAtivo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "ManutOrdemAtivo" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "ManutOrdemExecutante" (
  "ordemId" TEXT NOT NULL,
  "colaboradorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ManutOrdemExecutante_pkey" PRIMARY KEY ("ordemId", "colaboradorId")
);
CREATE INDEX IF NOT EXISTS "ManutOrdemExecutante_colaboradorId_idx" ON "ManutOrdemExecutante"("colaboradorId");
DO $$ BEGIN
  ALTER TABLE "ManutOrdemExecutante" ADD CONSTRAINT "ManutOrdemExecutante_ordemId_fkey" FOREIGN KEY ("ordemId") REFERENCES "ManutOrdem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "ManutOrdemExecutante" ADD CONSTRAINT "ManutOrdemExecutante_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "ManutOrdemExecutante" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "ManutOrdemRelato" (
  "id" TEXT NOT NULL,
  "ordemId" TEXT NOT NULL,
  "colaboradorId" TEXT,
  "nome" TEXT NOT NULL,
  "texto" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ManutOrdemRelato_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ManutOrdemRelato_ordemId_idx" ON "ManutOrdemRelato"("ordemId");
DO $$ BEGIN
  ALTER TABLE "ManutOrdemRelato" ADD CONSTRAINT "ManutOrdemRelato_ordemId_fkey" FOREIGN KEY ("ordemId") REFERENCES "ManutOrdem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "ManutOrdemRelato" ADD CONSTRAINT "ManutOrdemRelato_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "ManutOrdemRelato" ENABLE ROW LEVEL SECURITY;
