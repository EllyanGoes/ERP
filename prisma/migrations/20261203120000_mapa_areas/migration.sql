-- Mapa de Áreas: camadas e polígonos (GeoJSON WGS84) por empresa.
-- Idempotente (IF NOT EXISTS / DO $$ … duplicate_object) — padrão do projeto.

CREATE TABLE IF NOT EXISTS "MapaCamada" (
  "id"            TEXT NOT NULL,
  "empresaId"     TEXT NOT NULL,
  "nome"          TEXT NOT NULL,
  "cor"           TEXT NOT NULL DEFAULT '#f97316',
  "ordem"         INTEGER NOT NULL DEFAULT 0,
  "visivelPadrao" BOOLEAN NOT NULL DEFAULT true,
  "criadoPor"     TEXT,
  "atualizadoPor" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MapaCamada_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MapaCamada_empresaId_idx" ON "MapaCamada"("empresaId");

CREATE TABLE IF NOT EXISTS "MapaArea" (
  "id"                TEXT NOT NULL,
  "empresaId"         TEXT NOT NULL,
  "camadaId"          TEXT,
  "nome"              TEXT NOT NULL,
  "descricao"         TEXT,
  "geojson"           JSONB NOT NULL,
  "areaHa"            DECIMAL(14,4) NOT NULL,
  "perimetroM"        DECIMAL(14,2) NOT NULL,
  "centroLat"         DOUBLE PRECISION NOT NULL,
  "centroLng"         DOUBLE PRECISION NOT NULL,
  "cor"               TEXT,
  "tags"              TEXT[] DEFAULT ARRAY[]::TEXT[],
  "processoId"        TEXT,
  "contratoId"        TEXT,
  "documentoOrigemId" TEXT,
  "criadoPor"         TEXT,
  "atualizadoPor"     TEXT,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MapaArea_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MapaArea_empresaId_idx" ON "MapaArea"("empresaId");
CREATE INDEX IF NOT EXISTS "MapaArea_camadaId_idx" ON "MapaArea"("camadaId");
CREATE INDEX IF NOT EXISTS "MapaArea_processoId_idx" ON "MapaArea"("processoId");
CREATE INDEX IF NOT EXISTS "MapaArea_contratoId_idx" ON "MapaArea"("contratoId");

DO $$ BEGIN
  ALTER TABLE "MapaArea" ADD CONSTRAINT "MapaArea_camadaId_fkey"
    FOREIGN KEY ("camadaId") REFERENCES "MapaCamada"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "MapaArea" ADD CONSTRAINT "MapaArea_processoId_fkey"
    FOREIGN KEY ("processoId") REFERENCES "Processo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "MapaArea" ADD CONSTRAINT "MapaArea_contratoId_fkey"
    FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN
  ALTER TABLE "MapaArea" ADD CONSTRAINT "MapaArea_documentoOrigemId_fkey"
    FOREIGN KEY ("documentoOrigemId") REFERENCES "Documento"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- API pública do Supabase fechada (padrão desde 30/11): RLS ligada, sem grants p/ anon/authenticated.
ALTER TABLE "MapaCamada" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MapaArea" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  REVOKE ALL ON TABLE "MapaCamada", "MapaArea" FROM anon, authenticated;
EXCEPTION WHEN undefined_object THEN null; END $$;
