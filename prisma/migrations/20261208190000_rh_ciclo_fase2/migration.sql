-- RH — ciclo de vida, fase 2 (docs/rh-ciclo-vida-prd.md): admissão, documentos
-- da admissão e marcos do contrato de experiência.
CREATE TABLE IF NOT EXISTS "RhAdmissao" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" TEXT NOT NULL,
  "colaboradorId" TEXT NOT NULL,
  "recontratacao" BOOLEAN NOT NULL DEFAULT false,
  "nome" TEXT NOT NULL,
  "cpf" TEXT,
  "cargoId" TEXT,
  "setorId" TEXT,
  "sstFuncaoId" TEXT,
  "tipoColaborador" "TipoColaborador" NOT NULL DEFAULT 'FUNCIONARIO',
  "tipoContrato" TEXT NOT NULL DEFAULT 'EXPERIENCIA',
  "salario" DECIMAL(15,2),
  "dataPrevistaInicio" TIMESTAMP(3) NOT NULL,
  "dataInicio" TIMESTAMP(3),
  "horarioId" TEXT,
  "experienciaDias1" INTEGER NOT NULL DEFAULT 45,
  "experienciaDias2" INTEGER NOT NULL DEFAULT 45,
  "gestorId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'EM_ANDAMENTO',
  "asoExcecaoMotivo" TEXT,
  "asoExcecaoPor" TEXT,
  "concluidaEm" TIMESTAMP(3),
  "canceladaMotivo" TEXT,
  "observacoes" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhAdmissao_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhAdmissao_empresaId_numero_key" ON "RhAdmissao"("empresaId", "numero");
CREATE INDEX IF NOT EXISTS "RhAdmissao_colaboradorId_idx" ON "RhAdmissao"("colaboradorId");
CREATE INDEX IF NOT EXISTS "RhAdmissao_empresaId_status_idx" ON "RhAdmissao"("empresaId", "status");

CREATE TABLE IF NOT EXISTS "RhAdmissaoDocumento" (
  "id" TEXT NOT NULL,
  "admissaoId" TEXT NOT NULL,
  "ordem" INTEGER NOT NULL DEFAULT 0,
  "tipo" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "obrigatorio" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'PENDENTE',
  "documentoId" TEXT,
  "observacao" TEXT,
  "recebidoEm" TIMESTAMP(3),
  "recebidoPor" TEXT,
  CONSTRAINT "RhAdmissaoDocumento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RhAdmissaoDocumento_admissaoId_idx" ON "RhAdmissaoDocumento"("admissaoId");

CREATE TABLE IF NOT EXISTS "RhExperienciaDecisao" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "colaboradorId" TEXT NOT NULL,
  "admissaoId" TEXT,
  "marco" INTEGER NOT NULL,
  "venceEm" TIMESTAMP(3) NOT NULL,
  "decisao" TEXT,
  "decididoPorId" TEXT,
  "decididoPor" TEXT,
  "decididoEm" TIMESTAMP(3),
  "observacao" TEXT,
  "desligamentoId" TEXT,
  "avisoDias" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhExperienciaDecisao_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RhExperienciaDecisao_empresaId_decisao_venceEm_idx" ON "RhExperienciaDecisao"("empresaId", "decisao", "venceEm");
CREATE INDEX IF NOT EXISTS "RhExperienciaDecisao_colaboradorId_idx" ON "RhExperienciaDecisao"("colaboradorId");

DO $$ BEGIN
  ALTER TABLE "RhAdmissao" ADD CONSTRAINT "RhAdmissao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhAdmissao" ADD CONSTRAINT "RhAdmissao_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhAdmissao" ADD CONSTRAINT "RhAdmissao_cargoId_fkey" FOREIGN KEY ("cargoId") REFERENCES "RhCargo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhAdmissaoDocumento" ADD CONSTRAINT "RhAdmissaoDocumento_admissaoId_fkey" FOREIGN KEY ("admissaoId") REFERENCES "RhAdmissao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhExperienciaDecisao" ADD CONSTRAINT "RhExperienciaDecisao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhExperienciaDecisao" ADD CONSTRAINT "RhExperienciaDecisao_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhExperienciaDecisao" ADD CONSTRAINT "RhExperienciaDecisao_admissaoId_fkey" FOREIGN KEY ("admissaoId") REFERENCES "RhAdmissao"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- API pública do Supabase fechada.
ALTER TABLE "RhAdmissao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhAdmissaoDocumento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhExperienciaDecisao" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RhAdmissao", "RhAdmissaoDocumento", "RhExperienciaDecisao" FROM anon, authenticated;
  END IF;
END $$;
