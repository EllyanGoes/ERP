-- Arquivo fiscal (padrões do Qive): etiquetas, busca no conteúdo, CT-e e comentários.
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "etiquetas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "conteudoBusca" TEXT;
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "chavesReferenciadas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "dadosCte" JSONB;
ALTER TABLE "NotaFiscal" ADD COLUMN IF NOT EXISTS "etiquetas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "EmpresaFiscal" ADD COLUMN IF NOT EXISTS "ultimoNsuCte" TEXT NOT NULL DEFAULT '0';
CREATE TABLE IF NOT EXISTS "FiscalComentario" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "chave" TEXT NOT NULL,
  "texto" TEXT NOT NULL,
  "autorNome" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FiscalComentario_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "FiscalComentario_empresaId_chave_idx" ON "FiscalComentario" ("empresaId", "chave");
ALTER TABLE "FiscalComentario" ENABLE ROW LEVEL SECURITY;
