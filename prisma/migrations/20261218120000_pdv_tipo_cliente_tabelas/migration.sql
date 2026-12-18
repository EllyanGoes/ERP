-- PDV (dez/2026, benchmark Horus). Só adiciona colunas.
-- Tipo do cliente para a tabela de preço do PDV: CONSUMIDOR | REVENDEDOR (null = consumidor).
ALTER TABLE "Cliente" ADD COLUMN IF NOT EXISTS "tipoCliente" TEXT;
-- Observação por item do pedido (vai na impressão).
ALTER TABLE "PedidoVendaItem" ADD COLUMN IF NOT EXISTS "observacao" TEXT;
-- Orçamentos do PDV compartilhados entre os aparelhos da empresa.
CREATE TABLE IF NOT EXISTS "PdvOrcamento" (
  "chave" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "numero" TEXT NOT NULL,
  "terminalId" TEXT,
  "criadoPor" TEXT,
  "atualizadoPor" TEXT,
  "dados" JSONB NOT NULL,
  "criadoEm" TIMESTAMP(3) NOT NULL,
  "atualizadoEm" TIMESTAMP(3) NOT NULL,
  "convertidoEm" TIMESTAMP(3),
  "excluidoEm" TIMESTAMP(3),
  CONSTRAINT "PdvOrcamento_pkey" PRIMARY KEY ("chave")
);
CREATE INDEX IF NOT EXISTS "PdvOrcamento_empresaId_criadoEm_idx" ON "PdvOrcamento"("empresaId", "criadoEm");
-- API pública do Supabase fechada (RLS em tudo; o Prisma usa o postgres).
ALTER TABLE "PdvOrcamento" ENABLE ROW LEVEL SECURITY;
