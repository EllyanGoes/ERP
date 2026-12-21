-- Cancelamentos de inscrição feitos pelo leitor de e-mail do ERP.
CREATE TABLE IF NOT EXISTS "EmailDescadastro" (
  "id" TEXT NOT NULL,
  "caixaId" TEXT NOT NULL,
  "remetente" TEXT NOT NULL,
  "remetenteNome" TEXT,
  "assunto" TEXT,
  "metodo" TEXT NOT NULL,
  "destino" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "erro" TEXT,
  "usuarioId" TEXT,
  "usuarioNome" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailDescadastro_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EmailDescadastro_caixaId_createdAt_idx" ON "EmailDescadastro"("caixaId", "createdAt");
CREATE INDEX IF NOT EXISTS "EmailDescadastro_remetente_idx" ON "EmailDescadastro"("remetente");
DO $$ BEGIN
  ALTER TABLE "EmailDescadastro" ADD CONSTRAINT "EmailDescadastro_caixaId_fkey" FOREIGN KEY ("caixaId") REFERENCES "CaixaEmail"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "EmailDescadastro" ENABLE ROW LEVEL SECURITY;
