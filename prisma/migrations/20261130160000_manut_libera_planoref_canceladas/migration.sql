-- OS de plano CANCELADA não pode segurar a referência do vencimento
-- (@@unique planoAtivoId+planoRef): libera para a preventiva ser gerada de novo.
UPDATE "ManutOrdem" SET "planoRef" = NULL WHERE "status" = 'CANCELADA' AND "planoRef" IS NOT NULL;
