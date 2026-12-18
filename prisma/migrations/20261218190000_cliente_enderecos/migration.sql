-- Endereços de entrega do cliente (além do principal do cadastro). Aditiva e idempotente.
CREATE TABLE IF NOT EXISTS "ClienteEndereco" (
  "id" TEXT NOT NULL,
  "clienteId" TEXT NOT NULL,
  "apelido" TEXT,
  "cep" TEXT,
  "logradouro" TEXT NOT NULL,
  "numero" TEXT,
  "complemento" TEXT,
  "bairro" TEXT,
  "cidade" TEXT,
  "estado" TEXT,
  "referencia" TEXT,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "criadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClienteEndereco_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ClienteEndereco_clienteId_idx" ON "ClienteEndereco"("clienteId");
DO $$ BEGIN
  ALTER TABLE "ClienteEndereco" ADD CONSTRAINT "ClienteEndereco_clienteId_fkey"
    FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- API pública do Supabase fechada: RLS em toda tabela nova (Prisma usa papel com BYPASSRLS).
ALTER TABLE "ClienteEndereco" ENABLE ROW LEVEL SECURITY;
