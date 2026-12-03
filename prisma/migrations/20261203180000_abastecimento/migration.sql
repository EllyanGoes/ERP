-- Gestão de combustível: abastecimentos (posto à vista/faturado ou tanque próprio).
CREATE TABLE IF NOT EXISTS "Abastecimento" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL DEFAULT 'emp_tramontin',
  "numero" TEXT NOT NULL,
  "data" TIMESTAMP(3) NOT NULL,
  "origem" TEXT NOT NULL DEFAULT 'POSTO',
  "fornecedorId" TEXT,
  "ativoId" TEXT,
  "veiculo" TEXT,
  "itemId" TEXT,
  "combustivel" TEXT,
  "litros" DECIMAL(12,3),
  "valor" DECIMAL(15,2) NOT NULL,
  "leitura" DECIMAL(15,2),
  "motorista" TEXT,
  "centroCustoId" TEXT,
  "documento" TEXT,
  "pagamento" TEXT NOT NULL DEFAULT 'AVISTA',
  "contaPagarId" TEXT,
  "requisicaoId" TEXT,
  "dexionLancamento" INTEGER,
  "observacoes" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Abastecimento_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Abastecimento_empresaId_numero_key" ON "Abastecimento" ("empresaId", "numero");
CREATE UNIQUE INDEX IF NOT EXISTS "Abastecimento_empresaId_dexionLancamento_key" ON "Abastecimento" ("empresaId", "dexionLancamento");
CREATE INDEX IF NOT EXISTS "Abastecimento_empresaId_data_idx" ON "Abastecimento" ("empresaId", "data");
CREATE INDEX IF NOT EXISTS "Abastecimento_contaPagarId_idx" ON "Abastecimento" ("contaPagarId");
CREATE INDEX IF NOT EXISTS "Abastecimento_ativoId_idx" ON "Abastecimento" ("ativoId");
DO $$ BEGIN ALTER TABLE "Abastecimento" ADD CONSTRAINT "Abastecimento_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Abastecimento" ADD CONSTRAINT "Abastecimento_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "ManutAtivo"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Abastecimento" ADD CONSTRAINT "Abastecimento_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Abastecimento" ADD CONSTRAINT "Abastecimento_centroCustoId_fkey" FOREIGN KEY ("centroCustoId") REFERENCES "CentroCusto"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Abastecimento" ADD CONSTRAINT "Abastecimento_contaPagarId_fkey" FOREIGN KEY ("contaPagarId") REFERENCES "ContaPagar"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Abastecimento" ADD CONSTRAINT "Abastecimento_requisicaoId_fkey" FOREIGN KEY ("requisicaoId") REFERENCES "RequisicaoMaterial"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "Abastecimento" ENABLE ROW LEVEL SECURITY;
