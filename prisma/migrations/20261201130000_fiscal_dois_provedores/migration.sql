-- Fiscal: Focus NFe e Nuvem Fiscal em paralelo (período de teste) — credenciais
-- da Nuvem, cursor próprio, e de qual provedor veio cada nota recebida.
ALTER TABLE "EmpresaFiscal" ADD COLUMN IF NOT EXISTS "nuvemClientId" TEXT;
ALTER TABLE "EmpresaFiscal" ADD COLUMN IF NOT EXISTS "nuvemClientSecret" TEXT;
ALTER TABLE "EmpresaFiscal" ADD COLUMN IF NOT EXISTS "ultimoNsuNuvem" TEXT NOT NULL DEFAULT '0';
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "encontradoFocusEm" TIMESTAMP(3);
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "encontradoNuvemEm" TIMESTAMP(3);
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "xmlProvedor" TEXT;
ALTER TABLE "DocumentoFiscalRecebido" ADD COLUMN IF NOT EXISTS "xmlPath" TEXT;
