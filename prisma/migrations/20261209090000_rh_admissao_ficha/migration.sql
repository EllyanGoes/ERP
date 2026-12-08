-- Ficha de admissão do RH: escolaridade, opção de vale-transporte, nº do calçado (EPI) e 1º emprego.
ALTER TABLE "RhAdmissao" ADD COLUMN IF NOT EXISTS "escolaridade" TEXT;
ALTER TABLE "RhAdmissao" ADD COLUMN IF NOT EXISTS "valeTransporte" BOOLEAN;
ALTER TABLE "RhAdmissao" ADD COLUMN IF NOT EXISTS "numeroCalcado" TEXT;
ALTER TABLE "RhAdmissao" ADD COLUMN IF NOT EXISTS "primeiroEmprego" BOOLEAN;
