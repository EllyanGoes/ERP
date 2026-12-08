-- SST: DDS (Diálogo Diário de Segurança) — temas, registros, participantes e fotos.
CREATE TABLE IF NOT EXISTS "SstDdsTema" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "titulo" TEXT NOT NULL,
  "conteudo" TEXT,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SstDdsTema_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SstDdsTema_empresaId_titulo_key" ON "SstDdsTema"("empresaId", "titulo");

CREATE TABLE IF NOT EXISTS "SstDds" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" TEXT NOT NULL,
  "data" TIMESTAMP(3) NOT NULL,
  "horaInicio" TEXT,
  "duracaoMin" INTEGER,
  "temaId" TEXT,
  "tema" TEXT NOT NULL,
  "conteudo" TEXT,
  "instrutorId" TEXT,
  "ministrante" TEXT,
  "local" TEXT,
  "listaPresencaDocumentoId" TEXT,
  "observacoes" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SstDds_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SstDds_empresaId_numero_key" ON "SstDds"("empresaId", "numero");
CREATE INDEX IF NOT EXISTS "SstDds_empresaId_data_idx" ON "SstDds"("empresaId", "data");

CREATE TABLE IF NOT EXISTS "SstDdsParticipante" (
  "ddsId" TEXT NOT NULL,
  "colaboradorId" TEXT NOT NULL,
  CONSTRAINT "SstDdsParticipante_pkey" PRIMARY KEY ("ddsId", "colaboradorId")
);
CREATE INDEX IF NOT EXISTS "SstDdsParticipante_colaboradorId_idx" ON "SstDdsParticipante"("colaboradorId");

CREATE TABLE IF NOT EXISTS "SstDdsFoto" (
  "id" TEXT NOT NULL,
  "ddsId" TEXT NOT NULL,
  "documentoId" TEXT NOT NULL,
  "legenda" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SstDdsFoto_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SstDdsFoto_ddsId_idx" ON "SstDdsFoto"("ddsId");

DO $$ BEGIN
  ALTER TABLE "SstDdsTema" ADD CONSTRAINT "SstDdsTema_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SstDds" ADD CONSTRAINT "SstDds_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SstDds" ADD CONSTRAINT "SstDds_temaId_fkey" FOREIGN KEY ("temaId") REFERENCES "SstDdsTema"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SstDds" ADD CONSTRAINT "SstDds_instrutorId_fkey" FOREIGN KEY ("instrutorId") REFERENCES "SstInstrutor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SstDdsParticipante" ADD CONSTRAINT "SstDdsParticipante_ddsId_fkey" FOREIGN KEY ("ddsId") REFERENCES "SstDds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SstDdsParticipante" ADD CONSTRAINT "SstDdsParticipante_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SstDdsFoto" ADD CONSTRAINT "SstDdsFoto_ddsId_fkey" FOREIGN KEY ("ddsId") REFERENCES "SstDds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- API pública do Supabase fechada (ver supabase-api-publica-fechada).
ALTER TABLE "SstDdsTema" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SstDds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SstDdsParticipante" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SstDdsFoto" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "SstDdsTema", "SstDds", "SstDdsParticipante", "SstDdsFoto" FROM anon, authenticated;
  END IF;
END $$;
