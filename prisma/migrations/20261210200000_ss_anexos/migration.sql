-- CreateTable
CREATE TABLE "ManutSolicitacaoAnexo" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "criadoPor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManutSolicitacaoAnexo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ManutSolicitacaoAnexo_solicitacaoId_idx" ON "ManutSolicitacaoAnexo"("solicitacaoId");

-- AddForeignKey
ALTER TABLE "ManutSolicitacaoAnexo" ADD CONSTRAINT "ManutSolicitacaoAnexo_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "ManutSolicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
