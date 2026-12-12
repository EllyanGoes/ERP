-- AlterTable
ALTER TABLE "Colaborador" ADD COLUMN     "minhasOsBloqueadoAte" TIMESTAMP(3),
ADD COLUMN     "minhasOsLinkVersao" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minhasOsPinFalhas" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minhasOsPinHash" TEXT;

-- AlterTable
ALTER TABLE "PushInscricao" ADD COLUMN     "aparelhoId" TEXT;

-- CreateTable
CREATE TABLE "MinhasOsAparelho" (
    "id" TEXT NOT NULL,
    "colaboradorId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "nome" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoUso" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiraEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MinhasOsAparelho_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MinhasOsAparelho_tokenHash_key" ON "MinhasOsAparelho"("tokenHash");

-- CreateIndex
CREATE INDEX "MinhasOsAparelho_colaboradorId_idx" ON "MinhasOsAparelho"("colaboradorId");

-- CreateIndex
CREATE INDEX "PushInscricao_aparelhoId_idx" ON "PushInscricao"("aparelhoId");

-- AddForeignKey
ALTER TABLE "PushInscricao" ADD CONSTRAINT "PushInscricao_aparelhoId_fkey" FOREIGN KEY ("aparelhoId") REFERENCES "MinhasOsAparelho"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MinhasOsAparelho" ADD CONSTRAINT "MinhasOsAparelho_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

