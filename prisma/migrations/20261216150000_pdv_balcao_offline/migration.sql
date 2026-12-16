-- Módulo PDV: balcão offline + caixa (docs/pdv-prd.md). Idempotente.
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "pdvChave" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "pdvNumero" TEXT;
ALTER TABLE "PedidoVendaItem" ADD COLUMN IF NOT EXISTS "descontoPdv" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "PedidoVendaItem" ADD COLUMN IF NOT EXISTS "descontoPdvItem" DECIMAL(15,2) NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS "PedidoVenda_pdvChave_key" ON "PedidoVenda"("pdvChave");

CREATE TABLE IF NOT EXISTS "PdvConfig" (
  "empresaId" TEXT NOT NULL,
  "naturezaFinanceiraId" TEXT,
  "tabelaPrecoId" TEXT,
  "condicaoVistaId" TEXT,
  "condicaoPrazoId" TEXT,
  "permitePrazo" BOOLEAN NOT NULL DEFAULT false,
  "permiteCredito" BOOLEAN NOT NULL DEFAULT true,
  "descontoMaxPct" DECIMAL(5,2) NOT NULL DEFAULT 5,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoPor" TEXT,
  CONSTRAINT "PdvConfig_pkey" PRIMARY KEY ("empresaId"),
  CONSTRAINT "PdvConfig_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
ALTER TABLE "PdvConfig" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "PdvTerminal" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" INTEGER NOT NULL,
  "nome" TEXT NOT NULL,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "ultimoAcessoEm" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "criadoPor" TEXT,
  CONSTRAINT "PdvTerminal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PdvTerminal_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PdvTerminal_empresaId_numero_key" ON "PdvTerminal"("empresaId", "numero");
ALTER TABLE "PdvTerminal" ENABLE ROW LEVEL SECURITY;

-- O Caixa saiu de Faturamento para o módulo PDV. Quem já o usava (qualquer
-- acesso ao módulo comercial) continua com ele. O Balcão é novo: o admin libera.
INSERT INTO "Permissao" ("id", "usuarioId", "modulo")
SELECT 'pdv_' || md5(u."usuarioId" || p.chave), u."usuarioId", p.chave
FROM (SELECT DISTINCT "usuarioId" FROM "Permissao" WHERE "modulo" = 'comercial' OR "modulo" LIKE 'comercial.%') u
CROSS JOIN (VALUES ('pdv.caixa.ver'), ('pdv.caixa.inserir')) AS p(chave)
ON CONFLICT ("usuarioId", "modulo") DO NOTHING;

UPDATE "PerfilAcesso" pa
SET "permissoes" = ARRAY(SELECT DISTINCT x FROM unnest(pa."permissoes" || ARRAY['pdv.caixa.ver', 'pdv.caixa.inserir']) AS x)
WHERE EXISTS (SELECT 1 FROM unnest(pa."permissoes") AS y WHERE y = 'comercial' OR y LIKE 'comercial.%');

-- Crédito do cliente: de onde veio e em qual venda foi usado.
ALTER TABLE "CreditoCliente" ADD COLUMN IF NOT EXISTS "origem" TEXT NOT NULL DEFAULT 'DEVOLUCAO';
ALTER TABLE "CreditoCliente" ADD COLUMN IF NOT EXISTS "forma" TEXT;
ALTER TABLE "CreditoCliente" ADD COLUMN IF NOT EXISTS "criadoPor" TEXT;
ALTER TABLE "LancamentoCaixa" ADD COLUMN IF NOT EXISTS "creditoClienteId" TEXT;
CREATE TABLE IF NOT EXISTS "CreditoClienteUso" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "creditoId" TEXT,
  "pedidoVendaId" TEXT NOT NULL,
  "valor" DECIMAL(15,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreditoClienteUso_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CreditoClienteUso_creditoId_fkey" FOREIGN KEY ("creditoId") REFERENCES "CreditoCliente"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CreditoClienteUso_pedidoVendaId_fkey" FOREIGN KEY ("pedidoVendaId") REFERENCES "PedidoVenda"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CreditoClienteUso_creditoId_idx" ON "CreditoClienteUso"("creditoId");
CREATE INDEX IF NOT EXISTS "CreditoClienteUso_pedidoVendaId_idx" ON "CreditoClienteUso"("pedidoVendaId");
ALTER TABLE "CreditoClienteUso" ENABLE ROW LEVEL SECURITY;

-- Usos antigos: o valor está nos pagamentos do pedido (sem saber qual vale).
INSERT INTO "CreditoClienteUso" ("id", "empresaId", "pedidoVendaId", "valor", "createdAt")
SELECT 'uso_' || pg."id", pv."empresaId", pv."id", pg."valor", COALESCE(pv."dataConclusao", pv."updatedAt")
FROM "PedidoVendaPagamento" pg JOIN "PedidoVenda" pv ON pv."id" = pg."pedidoVendaId"
WHERE pg."forma" = 'Crédito do cliente' AND pv."status" <> 'CANCELADO'
ON CONFLICT ("id") DO NOTHING;

ALTER TYPE "OrigemLancamento" ADD VALUE IF NOT EXISTS 'CREDITO_CLIENTE';
