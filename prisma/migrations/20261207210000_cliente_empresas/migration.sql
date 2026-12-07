-- Visibilidade do cliente por empresa (cadastro segue único no grupo).
ALTER TABLE "Cliente" ADD COLUMN IF NOT EXISTS "empresas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX IF NOT EXISTS "Cliente_empresas_idx" ON "Cliente" USING GIN ("empresas");

-- Backfill: empresas onde o cliente já foi usado.
UPDATE "Cliente" c SET "empresas" = sub.emps FROM (
  SELECT "clienteId" AS id, array_agg(DISTINCT "empresaId") AS emps FROM (
    SELECT "clienteId", "empresaId" FROM "PedidoVenda" WHERE "clienteId" IS NOT NULL
    UNION SELECT "clienteFinalId", "empresaId" FROM "PedidoVenda" WHERE "clienteFinalId" IS NOT NULL
    UNION SELECT "clienteId", "empresaId" FROM "ContaReceber" WHERE "clienteId" IS NOT NULL
    UNION SELECT "clienteId", "empresaId" FROM "Contrato" WHERE "clienteId" IS NOT NULL
    UNION SELECT "clienteId", "empresaId" FROM "ClienteAsaas"
    UNION SELECT "clienteId", "empresaId" FROM "NotaFiscal" WHERE "clienteId" IS NOT NULL
  ) u GROUP BY "clienteId"
) sub WHERE c.id = sub.id AND c."empresas" = ARRAY[]::TEXT[];

-- Sem uso nenhum: cadastro histórico da Tramontin (antes do multiempresa).
UPDATE "Cliente" SET "empresas" = ARRAY['emp_tramontin'] WHERE "empresas" = ARRAY[]::TEXT[];
