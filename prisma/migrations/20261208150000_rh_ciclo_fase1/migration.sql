-- RH — ciclo de vida, fase 1 (docs/rh-ciclo-vida-prd.md): cargos, checklists,
-- tarefas, desligamento e entrevista de desligamento.
ALTER TYPE "ProcessoAprovacao" ADD VALUE IF NOT EXISTS 'DESLIGAMENTO';

CREATE TABLE IF NOT EXISTS "RhCargo" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "cbo" TEXT,
  "setorId" TEXT,
  "descricao" TEXT,
  "requisitos" TEXT,
  "salarioMin" DECIMAL(15,2),
  "salarioMax" DECIMAL(15,2),
  "sstFuncaoId" TEXT,
  "classificacaoCusto" "ClassificacaoCusto",
  "experienciaDias1" INTEGER NOT NULL DEFAULT 45,
  "experienciaDias2" INTEGER NOT NULL DEFAULT 45,
  "quadroPrevisto" INTEGER,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhCargo_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhCargo_empresaId_nome_key" ON "RhCargo"("empresaId", "nome");

ALTER TABLE "Colaborador" ADD COLUMN IF NOT EXISTS "cargoId" TEXT;

CREATE TABLE IF NOT EXISTS "RhChecklistModelo" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhChecklistModelo_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RhChecklistModelo_empresaId_tipo_idx" ON "RhChecklistModelo"("empresaId", "tipo");

CREATE TABLE IF NOT EXISTS "RhChecklistModeloItem" (
  "id" TEXT NOT NULL,
  "modeloId" TEXT NOT NULL,
  "ordem" INTEGER NOT NULL DEFAULT 0,
  "titulo" TEXT NOT NULL,
  "area" TEXT NOT NULL,
  "prazoDias" INTEGER NOT NULL DEFAULT 0,
  "obrigatorio" BOOLEAN NOT NULL DEFAULT true,
  "somenteFuncionario" BOOLEAN NOT NULL DEFAULT false,
  "acao" TEXT,
  CONSTRAINT "RhChecklistModeloItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RhChecklistModeloItem_modeloId_idx" ON "RhChecklistModeloItem"("modeloId");

CREATE TABLE IF NOT EXISTS "RhTarefa" (
  "id" TEXT NOT NULL,
  "processoTipo" TEXT NOT NULL,
  "processoId" TEXT NOT NULL,
  "colaboradorId" TEXT,
  "ordem" INTEGER NOT NULL DEFAULT 0,
  "titulo" TEXT NOT NULL,
  "area" TEXT NOT NULL,
  "prazo" TIMESTAMP(3) NOT NULL,
  "obrigatorio" BOOLEAN NOT NULL DEFAULT true,
  "acao" TEXT,
  "concluidaEm" TIMESTAMP(3),
  "concluidaPor" TEXT,
  "automatica" BOOLEAN NOT NULL DEFAULT false,
  "dispensadaMotivo" TEXT,
  "observacao" TEXT,
  "evidenciaDocumentoId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhTarefa_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RhTarefa_processoTipo_processoId_idx" ON "RhTarefa"("processoTipo", "processoId");
CREATE INDEX IF NOT EXISTS "RhTarefa_concluidaEm_prazo_idx" ON "RhTarefa"("concluidaEm", "prazo");

CREATE TABLE IF NOT EXISTS "RhDesligamento" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" TEXT NOT NULL,
  "colaboradorId" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "iniciativa" TEXT NOT NULL,
  "avisoPrevio" TEXT,
  "avisoDias" INTEGER,
  "dataComunicacao" TIMESTAMP(3) NOT NULL,
  "ultimoDiaTrabalhado" TIMESTAMP(3),
  "dataDesligamento" TIMESTAMP(3) NOT NULL,
  "prazoRescisao" TIMESTAMP(3),
  "rescisaoPagaEm" TIMESTAMP(3),
  "motivoResumo" TEXT,
  "elegivelRecontratacao" BOOLEAN NOT NULL DEFAULT true,
  "motivoNaoElegivel" TEXT,
  "cartaDocumentoId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SOLICITADO',
  "solicitadoPorId" TEXT,
  "aprovadorId" TEXT,
  "aprovadoEm" TIMESTAMP(3),
  "aprovacaoObservacao" TEXT,
  "efetivadoEm" TIMESTAMP(3),
  "colaboradorEventoId" TEXT,
  "concluidoEm" TIMESTAMP(3),
  "observacoes" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhDesligamento_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhDesligamento_empresaId_numero_key" ON "RhDesligamento"("empresaId", "numero");
CREATE INDEX IF NOT EXISTS "RhDesligamento_colaboradorId_idx" ON "RhDesligamento"("colaboradorId");
CREATE INDEX IF NOT EXISTS "RhDesligamento_empresaId_status_idx" ON "RhDesligamento"("empresaId", "status");

CREATE TABLE IF NOT EXISTS "RhEntrevistaDesligamento" (
  "id" TEXT NOT NULL,
  "desligamentoId" TEXT NOT NULL,
  "realizadaEm" TIMESTAMP(3) NOT NULL,
  "conduzidaPor" TEXT,
  "formato" TEXT NOT NULL DEFAULT 'PRESENCIAL',
  "recusou" BOOLEAN NOT NULL DEFAULT false,
  "motivoPrincipal" TEXT,
  "motivosSecundarios" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "notas" JSONB,
  "voltaria" TEXT,
  "recomendaria" TEXT,
  "oQueManter" TEXT,
  "oQueMudar" TEXT,
  "comentarios" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RhEntrevistaDesligamento_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RhEntrevistaDesligamento_desligamentoId_key" ON "RhEntrevistaDesligamento"("desligamentoId");

DO $$ BEGIN
  ALTER TABLE "RhCargo" ADD CONSTRAINT "RhCargo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCargo" ADD CONSTRAINT "RhCargo_setorId_fkey" FOREIGN KEY ("setorId") REFERENCES "Setor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhCargo" ADD CONSTRAINT "RhCargo_sstFuncaoId_fkey" FOREIGN KEY ("sstFuncaoId") REFERENCES "SstFuncao"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "Colaborador" ADD CONSTRAINT "Colaborador_cargoId_fkey" FOREIGN KEY ("cargoId") REFERENCES "RhCargo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhChecklistModelo" ADD CONSTRAINT "RhChecklistModelo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhChecklistModeloItem" ADD CONSTRAINT "RhChecklistModeloItem_modeloId_fkey" FOREIGN KEY ("modeloId") REFERENCES "RhChecklistModelo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhDesligamento" ADD CONSTRAINT "RhDesligamento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhDesligamento" ADD CONSTRAINT "RhDesligamento_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "RhEntrevistaDesligamento" ADD CONSTRAINT "RhEntrevistaDesligamento_desligamentoId_fkey" FOREIGN KEY ("desligamentoId") REFERENCES "RhDesligamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- API pública do Supabase fechada.
ALTER TABLE "RhCargo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhChecklistModelo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhChecklistModeloItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhTarefa" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhDesligamento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RhEntrevistaDesligamento" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RhCargo", "RhChecklistModelo", "RhChecklistModeloItem", "RhTarefa", "RhDesligamento", "RhEntrevistaDesligamento" FROM anon, authenticated;
  END IF;
END $$;
