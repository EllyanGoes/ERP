-- Combustível: um lançamento de abastecimento com N veículos/máquinas (1:n).
CREATE TABLE IF NOT EXISTS "AbastecimentoItem" (
  "id" TEXT NOT NULL,
  "abastecimentoId" TEXT NOT NULL,
  "ordem" INTEGER NOT NULL DEFAULT 0,
  "ativoId" TEXT,
  "veiculo" TEXT,
  "litros" DECIMAL(12,3),
  "valor" DECIMAL(15,2) NOT NULL,
  "leitura" DECIMAL(15,2),
  "motorista" TEXT,
  "centroCustoId" TEXT,
  CONSTRAINT "AbastecimentoItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AbastecimentoItem_abastecimentoId_idx" ON "AbastecimentoItem" ("abastecimentoId");
CREATE INDEX IF NOT EXISTS "AbastecimentoItem_ativoId_idx" ON "AbastecimentoItem" ("ativoId");
DO $$ BEGIN ALTER TABLE "AbastecimentoItem" ADD CONSTRAINT "AbastecimentoItem_abastecimentoId_fkey" FOREIGN KEY ("abastecimentoId") REFERENCES "Abastecimento"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "AbastecimentoItem" ADD CONSTRAINT "AbastecimentoItem_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "ManutAtivo"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "AbastecimentoItem" ADD CONSTRAINT "AbastecimentoItem_centroCustoId_fkey" FOREIGN KEY ("centroCustoId") REFERENCES "CentroCusto"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "AbastecimentoItem" ENABLE ROW LEVEL SECURITY;

-- Backfill: cada abastecimento existente vira 1 item com os dados do cabeçalho.
INSERT INTO "AbastecimentoItem" ("id", "abastecimentoId", "ordem", "ativoId", "veiculo", "litros", "valor", "leitura", "motorista", "centroCustoId")
SELECT 'abi_' || a."id", a."id", 0, a."ativoId", a."veiculo", a."litros", a."valor", a."leitura", a."motorista", a."centroCustoId"
FROM "Abastecimento" a
WHERE NOT EXISTS (SELECT 1 FROM "AbastecimentoItem" i WHERE i."abastecimentoId" = a."id");

-- Colunas legadas do cabeçalho deixam de ser preenchidas.
DROP INDEX IF EXISTS "Abastecimento_ativoId_idx";
