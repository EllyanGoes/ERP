-- E-mails adicionais de cobrança do cliente (idempotente).
ALTER TABLE "Cliente" ADD COLUMN IF NOT EXISTS "emailsCobranca" TEXT;
