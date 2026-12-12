-- Web Push do app mobile (PWA): uma inscrição por aparelho/navegador.

-- CreateTable
CREATE TABLE "PushInscricao" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoEnvio" TIMESTAMP(3),

    CONSTRAINT "PushInscricao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PushInscricao_endpoint_key" ON "PushInscricao"("endpoint");

-- CreateIndex
CREATE INDEX "PushInscricao_usuarioId_idx" ON "PushInscricao"("usuarioId");

-- AddForeignKey
ALTER TABLE "PushInscricao" ADD CONSTRAINT "PushInscricao_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

