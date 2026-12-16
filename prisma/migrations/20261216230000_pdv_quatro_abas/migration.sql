-- PDV em 4 etapas (pré-venda, caixa, expedição, fechamento) — docs/pdv-prd.md. Idempotente.
ALTER TABLE "PedidoVendaItem" ADD COLUMN IF NOT EXISTS "pdvSaida" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "cpfNota" TEXT;
ALTER TABLE "PedidoVenda" ADD COLUMN IF NOT EXISTS "documentoFiscal" TEXT;

-- Quem já fecha o caixa (resumo da loja) passa a poder estornar venda do caixa.
INSERT INTO "Permissao" ("id", "usuarioId", "modulo")
SELECT 'pdv3_' || md5(u."usuarioId" || 'pdv.estorno.inserir'), u."usuarioId", 'pdv.estorno.inserir'
FROM (SELECT DISTINCT "usuarioId" FROM "Permissao" WHERE "modulo" = 'pdv.fechamentos.ver') u
ON CONFLICT ("usuarioId", "modulo") DO NOTHING;
