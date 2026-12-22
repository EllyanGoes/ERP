-- Vendas e Expedição: financeiro e NF-e fora do PDV, caminhões da expedição.
ALTER TABLE "PdvConfig" ADD COLUMN "financeiroNoErp" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PdvConfig" ADD COLUMN "notaNoErp" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "PdvCaminhao" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "placa" TEXT NOT NULL,
    "tipo" TEXT,
    "capacidadeUn" DECIMAL(15,3),
    "capacidadeKg" DECIMAL(12,2),
    "motoristaId" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "criadoPor" TEXT,
    CONSTRAINT "PdvCaminhao_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PdvCaminhao_empresaId_placa_key" ON "PdvCaminhao"("empresaId", "placa");
CREATE INDEX "PdvCaminhao_empresaId_ativo_idx" ON "PdvCaminhao"("empresaId", "ativo");
ALTER TABLE "PdvCaminhao" ADD CONSTRAINT "PdvCaminhao_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PdvCaminhao" ADD CONSTRAINT "PdvCaminhao_motoristaId_fkey" FOREIGN KEY ("motoristaId") REFERENCES "Motorista"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PdvCarga" ADD COLUMN "caminhaoId" TEXT;
ALTER TABLE "PdvCarga" ADD CONSTRAINT "PdvCarga_caminhaoId_fkey" FOREIGN KEY ("caminhaoId") REFERENCES "PdvCaminhao"("id") ON DELETE SET NULL ON UPDATE CASCADE;
