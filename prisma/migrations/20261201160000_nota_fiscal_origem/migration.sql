-- Arquivo fiscal: notas emitidas por outro sistema, importadas pelo XML.
ALTER TABLE "NotaFiscal" ADD COLUMN IF NOT EXISTS "origem" TEXT NOT NULL DEFAULT 'ERP';
