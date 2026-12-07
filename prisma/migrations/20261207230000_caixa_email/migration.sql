-- Caixas de e-mail (IMAP/SMTP) lidas dentro do ERP.
CREATE TABLE IF NOT EXISTS "CaixaEmail" (
  "id" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "usuario" TEXT NOT NULL,
  "senha" TEXT,
  "imapHost" TEXT NOT NULL,
  "imapPorta" INTEGER NOT NULL DEFAULT 993,
  "smtpHost" TEXT NOT NULL,
  "smtpPorta" INTEGER NOT NULL DEFAULT 465,
  "assinatura" TEXT,
  "usuariosIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "criadoPorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CaixaEmail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CaixaEmail_email_key" ON "CaixaEmail"("email");
ALTER TABLE "CaixaEmail" ENABLE ROW LEVEL SECURITY;
