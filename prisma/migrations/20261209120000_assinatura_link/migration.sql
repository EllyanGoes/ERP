-- Assinatura eletrônica por link no celular do colaborador (sem código por WhatsApp).
ALTER TABLE "AssinaturaEletronica" ADD COLUMN IF NOT EXISTS "canal" TEXT NOT NULL DEFAULT 'PRESENCIAL';
ALTER TABLE "AssinaturaEletronica" ADD COLUMN IF NOT EXISTS "linkTokenHash" TEXT;
ALTER TABLE "AssinaturaEletronica" ADD COLUMN IF NOT EXISTS "linkExpiraEm" TIMESTAMP(3);
ALTER TABLE "AssinaturaEletronica" ADD COLUMN IF NOT EXISTS "identificadoEm" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "AssinaturaEletronica_linkTokenHash_key" ON "AssinaturaEletronica"("linkTokenHash");
