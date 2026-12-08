-- Assinatura eletrônica avançada (1º uso: recebimento de EPI na tela) +
-- certificado A1 da empresa p/ selar os PDFs.
CREATE TABLE IF NOT EXISTS "AssinaturaEletronica" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "codigo" TEXT NOT NULL,
  "documentoTipo" TEXT NOT NULL,
  "referenciaId" TEXT,
  "titulo" TEXT NOT NULL,
  "colaboradorId" TEXT,
  "signatarioNome" TEXT NOT NULL,
  "signatarioCpf" TEXT,
  "telefone" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDENTE',
  "conteudo" JSONB NOT NULL,
  "conteudoHash" TEXT NOT NULL,
  "otpHash" TEXT,
  "otpEnviadoEm" TIMESTAMP(3),
  "otpExpiraEm" TIMESTAMP(3),
  "otpTentativas" INTEGER NOT NULL DEFAULT 0,
  "otpEnvios" INTEGER NOT NULL DEFAULT 0,
  "otpValidadoEm" TIMESTAMP(3),
  "selfieUrl" TEXT,
  "selfieHash" TEXT,
  "tracoUrl" TEXT,
  "tracoHash" TEXT,
  "traco" JSONB,
  "evidencias" JSONB,
  "operadorId" TEXT,
  "operadorNome" TEXT,
  "assinadoEm" TIMESTAMP(3),
  "pdfUrl" TEXT,
  "pdfHash" TEXT,
  "seloTitular" TEXT,
  "documentoId" TEXT,
  "canceladoEm" TIMESTAMP(3),
  "canceladoMotivo" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssinaturaEletronica_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AssinaturaEletronica_codigo_key" ON "AssinaturaEletronica"("codigo");
CREATE INDEX IF NOT EXISTS "AssinaturaEletronica_empresaId_documentoTipo_status_idx" ON "AssinaturaEletronica"("empresaId", "documentoTipo", "status");
CREATE INDEX IF NOT EXISTS "AssinaturaEletronica_referenciaId_idx" ON "AssinaturaEletronica"("referenciaId");
CREATE INDEX IF NOT EXISTS "AssinaturaEletronica_colaboradorId_idx" ON "AssinaturaEletronica"("colaboradorId");

CREATE TABLE IF NOT EXISTS "AssinaturaEvento" (
  "id" TEXT NOT NULL,
  "assinaturaId" TEXT NOT NULL,
  "seq" INTEGER NOT NULL,
  "tipo" TEXT NOT NULL,
  "dados" JSONB,
  "ip" TEXT,
  "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "hashAnterior" TEXT NOT NULL,
  "hash" TEXT NOT NULL,
  CONSTRAINT "AssinaturaEvento_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AssinaturaEvento_assinaturaId_seq_key" ON "AssinaturaEvento"("assinaturaId", "seq");
DO $$ BEGIN
  ALTER TABLE "AssinaturaEvento" ADD CONSTRAINT "AssinaturaEvento_assinaturaId_fkey" FOREIGN KEY ("assinaturaId") REFERENCES "AssinaturaEletronica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "CertificadoDigital" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "titular" TEXT NOT NULL,
  "documento" TEXT,
  "emissor" TEXT,
  "serial" TEXT,
  "validoDe" TIMESTAMP(3) NOT NULL,
  "validoAte" TIMESTAMP(3) NOT NULL,
  "pfx" TEXT NOT NULL,
  "senha" TEXT NOT NULL,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "enviadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CertificadoDigital_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CertificadoDigital_empresaId_ativo_idx" ON "CertificadoDigital"("empresaId", "ativo");

ALTER TABLE "SstEpiEntrega" ADD COLUMN IF NOT EXISTS "assinaturaId" TEXT;
CREATE INDEX IF NOT EXISTS "SstEpiEntrega_assinaturaId_idx" ON "SstEpiEntrega"("assinaturaId");
DO $$ BEGIN
  ALTER TABLE "SstEpiEntrega" ADD CONSTRAINT "SstEpiEntrega_assinaturaId_fkey" FOREIGN KEY ("assinaturaId") REFERENCES "AssinaturaEletronica"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Prova: trilha não pode ser alterada nem apagada nem pelo app.
CREATE OR REPLACE FUNCTION assinatura_evento_imutavel() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AssinaturaEvento é somente inclusão (trilha de auditoria).';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS assinatura_evento_imutavel ON "AssinaturaEvento";
CREATE TRIGGER assinatura_evento_imutavel BEFORE UPDATE OR DELETE ON "AssinaturaEvento"
  FOR EACH ROW EXECUTE FUNCTION assinatura_evento_imutavel();

ALTER TABLE "AssinaturaEletronica" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AssinaturaEvento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CertificadoDigital" ENABLE ROW LEVEL SECURITY;
