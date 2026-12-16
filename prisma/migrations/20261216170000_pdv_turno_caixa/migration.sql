-- Abertura e fechamento de caixa no PDV (docs/pdv-prd.md). Idempotente.
CREATE TABLE IF NOT EXISTS "PdvTurno" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "aparelho" TEXT NOT NULL,
  "contaId" TEXT NOT NULL,
  "usuarioId" TEXT NOT NULL,
  "operador" TEXT NOT NULL,
  "abertoEm" TIMESTAMP(3) NOT NULL,
  "inicial" DECIMAL(15,2) NOT NULL,
  "fechadoEm" TIMESTAMP(3),
  "fechadoPor" TEXT,
  "esperado" DECIMAL(15,2),
  "contado" DECIMAL(15,2),
  "formas" JSONB,
  "observacao" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PdvTurno_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PdvTurno_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PdvTurno_empresaId_abertoEm_idx" ON "PdvTurno"("empresaId", "abertoEm");
ALTER TABLE "PdvTurno" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "PdvTurnoMovimento" (
  "id" TEXT NOT NULL,
  "turnoId" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "valor" DECIMAL(15,2) NOT NULL,
  "motivo" TEXT NOT NULL,
  "contaId" TEXT,
  "operador" TEXT NOT NULL,
  "feitoEm" TIMESTAMP(3) NOT NULL,
  "lancamentoId" TEXT,
  "pendencia" TEXT,
  CONSTRAINT "PdvTurnoMovimento_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PdvTurnoMovimento_turnoId_fkey" FOREIGN KEY ("turnoId") REFERENCES "PdvTurno"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "PdvTurnoMovimento_turnoId_idx" ON "PdvTurnoMovimento"("turnoId");
ALTER TABLE "PdvTurnoMovimento" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "pdvTurnoId" TEXT;
CREATE INDEX IF NOT EXISTS "PedidoVenda_pdvTurnoId_idx" ON "PedidoVenda"("pdvTurnoId");
ALTER TABLE "CreditoCliente" ADD COLUMN IF NOT EXISTS "pdvTurnoId" TEXT;
CREATE INDEX IF NOT EXISTS "CreditoCliente_pdvTurnoId_idx" ON "CreditoCliente"("pdvTurnoId");
