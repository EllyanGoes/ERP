-- RH — ciclo de vida, fase 3 (docs/rh-ciclo-vida-prd.md): requisição de vaga,
-- vagas, banco de talentos (candidatos), candidaturas e linha do tempo.
ALTER TYPE "ProcessoAprovacao" ADD VALUE IF NOT EXISTS 'REQUISICAO_VAGA';

CREATE TABLE IF NOT EXISTS "RhRequisicaoVaga" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" TEXT NOT NULL,
  "cargoId" TEXT NOT NULL,
  "setorId" TEXT,
  "quantidade" INTEGER NOT NULL DEFAULT 1,
  "motivo" TEXT NOT NULL,
  "substituiColaboradorId" TEXT,
  "desligamentoId" TEXT,
  "salarioProposto" DECIMAL(15,2),
  "tipoContrato" TEXT NOT NULL DEFAULT 'EXPERIENCIA',
  "justificativa" TEXT,
  "dataDesejada" TIMESTAMP(3),
  "solicitanteId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'EM_APROVACAO',
  "aprovadorId" TEXT,
  "aprovadoEm" TIMESTAMP(3),
  "aprovacaoObservacao" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhRequisicaoVaga_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhRequisicaoVaga_empresaId_numero_key" ON "RhRequisicaoVaga"("empresaId", "numero");
CREATE INDEX IF NOT EXISTS "RhRequisicaoVaga_empresaId_status_idx" ON "RhRequisicaoVaga"("empresaId", "status");

CREATE TABLE IF NOT EXISTS "RhVaga" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" TEXT NOT NULL,
  "requisicaoId" TEXT,
  "cargoId" TEXT,
  "setorId" TEXT,
  "quantidade" INTEGER NOT NULL DEFAULT 1,
  "titulo" TEXT NOT NULL,
  "descricaoPublica" TEXT,
  "cidade" TEXT,
  "tipoContrato" TEXT NOT NULL DEFAULT 'EXPERIENCIA',
  "salarioProposto" DECIMAL(15,2),
  "mostrarSalario" BOOLEAN NOT NULL DEFAULT false,
  "publicada" BOOLEAN NOT NULL DEFAULT false,
  "slug" TEXT NOT NULL,
  "responsavelId" TEXT,
  "etapas" TEXT[],
  "status" TEXT NOT NULL DEFAULT 'ABERTA',
  "abertaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechadaEm" TIMESTAMP(3),
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhVaga_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhVaga_slug_key" ON "RhVaga"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "RhVaga_empresaId_numero_key" ON "RhVaga"("empresaId", "numero");
CREATE INDEX IF NOT EXISTS "RhVaga_empresaId_status_idx" ON "RhVaga"("empresaId", "status");

CREATE TABLE IF NOT EXISTS "RhCandidato" (
  "id" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "cpf" TEXT,
  "email" TEXT,
  "telefone" TEXT,
  "cidade" TEXT,
  "bairro" TEXT,
  "dataNascimento" TIMESTAMP(3),
  "origem" TEXT NOT NULL DEFAULT 'OUTRO',
  "indicadoPorId" TEXT,
  "cargoInteresse" TEXT,
  "curriculoDocumentoId" TEXT,
  "pretensaoSalarial" DECIMAL(15,2),
  "observacoes" TEXT,
  "consentimentoEm" TIMESTAMP(3),
  "retencaoAte" TIMESTAMP(3),
  "anonimizadoEm" TIMESTAMP(3),
  "colaboradorId" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhCandidato_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhCandidato_cpf_key" ON "RhCandidato"("cpf");
CREATE INDEX IF NOT EXISTS "RhCandidato_email_idx" ON "RhCandidato"("email");
CREATE INDEX IF NOT EXISTS "RhCandidato_telefone_idx" ON "RhCandidato"("telefone");
CREATE INDEX IF NOT EXISTS "RhCandidato_retencaoAte_idx" ON "RhCandidato"("retencaoAte");

CREATE TABLE IF NOT EXISTS "RhCandidatura" (
  "id" TEXT NOT NULL,
  "vagaId" TEXT NOT NULL,
  "candidatoId" TEXT NOT NULL,
  "etapa" TEXT NOT NULL,
  "situacao" TEXT NOT NULL DEFAULT 'EM_ANDAMENTO',
  "motivoReprovacao" TEXT,
  "ordem" INTEGER NOT NULL DEFAULT 0,
  "admissaoId" TEXT,
  "origem" TEXT,
  "ipHash" TEXT,
  "criadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhCandidatura_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhCandidatura_vagaId_candidatoId_key" ON "RhCandidatura"("vagaId", "candidatoId");
CREATE INDEX IF NOT EXISTS "RhCandidatura_ipHash_createdAt_idx" ON "RhCandidatura"("ipHash", "createdAt");

CREATE TABLE IF NOT EXISTS "RhCandidaturaEvento" (
  "id" TEXT NOT NULL,
  "candidaturaId" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "data" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "agendadoPara" TIMESTAMP(3),
  "entrevistadorId" TEXT,
  "recomendacao" TEXT,
  "texto" TEXT,
  "proposta" JSONB,
  "autor" TEXT,
  CONSTRAINT "RhCandidaturaEvento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RhCandidaturaEvento_candidaturaId_data_idx" ON "RhCandidaturaEvento"("candidaturaId", "data");

DO $$ BEGIN
  ALTER TABLE "RhRequisicaoVaga" ADD CONSTRAINT "RhRequisicaoVaga_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhRequisicaoVaga" ADD CONSTRAINT "RhRequisicaoVaga_cargoId_fkey" FOREIGN KEY ("cargoId") REFERENCES "RhCargo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhVaga" ADD CONSTRAINT "RhVaga_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhVaga" ADD CONSTRAINT "RhVaga_requisicaoId_fkey" FOREIGN KEY ("requisicaoId") REFERENCES "RhRequisicaoVaga"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhVaga" ADD CONSTRAINT "RhVaga_cargoId_fkey" FOREIGN KEY ("cargoId") REFERENCES "RhCargo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCandidato" ADD CONSTRAINT "RhCandidato_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCandidatura" ADD CONSTRAINT "RhCandidatura_vagaId_fkey" FOREIGN KEY ("vagaId") REFERENCES "RhVaga"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCandidatura" ADD CONSTRAINT "RhCandidatura_candidatoId_fkey" FOREIGN KEY ("candidatoId") REFERENCES "RhCandidato"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCandidatura" ADD CONSTRAINT "RhCandidatura_admissaoId_fkey" FOREIGN KEY ("admissaoId") REFERENCES "RhAdmissao"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCandidaturaEvento" ADD CONSTRAINT "RhCandidaturaEvento_candidaturaId_fkey" FOREIGN KEY ("candidaturaId") REFERENCES "RhCandidatura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- API pública do Supabase fechada.
ALTER TABLE "RhRequisicaoVaga" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhVaga" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhCandidato" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhCandidatura" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhCandidaturaEvento" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RhRequisicaoVaga", "RhVaga", "RhCandidato", "RhCandidatura", "RhCandidaturaEvento" FROM anon, authenticated;
  END IF;
END $$;
