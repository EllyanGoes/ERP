-- Item informado pelo mecânico dispensado de requisição (libera a conclusão da OS). Idempotente.
ALTER TABLE "ManutOrdemMaterial" ADD COLUMN IF NOT EXISTS "dispensadoMotivo" TEXT;
ALTER TABLE "ManutOrdemMaterial" ADD COLUMN IF NOT EXISTS "dispensadoPor" TEXT;
ALTER TABLE "ManutOrdemMaterial" ADD COLUMN IF NOT EXISTS "dispensadoEm" TIMESTAMP(3);
