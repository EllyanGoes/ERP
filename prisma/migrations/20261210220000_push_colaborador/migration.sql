-- AlterTable
ALTER TABLE "PushInscricao" ADD COLUMN "colaboradorId" TEXT,
ALTER COLUMN "usuarioId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "PushInscricao_colaboradorId_idx" ON "PushInscricao"("colaboradorId");

-- AddForeignKey
ALTER TABLE "PushInscricao" ADD CONSTRAINT "PushInscricao_colaboradorId_fkey" FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE ON UPDATE CASCADE;
