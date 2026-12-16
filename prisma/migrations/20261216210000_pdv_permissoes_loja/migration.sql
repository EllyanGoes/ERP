-- PDV: telas Clientes e Estoque. Quem já vende, recebe ou cuida do crédito no
-- PDV ganha acesso; o admin pode tirar depois. Idempotente.
INSERT INTO "Permissao" ("id", "usuarioId", "modulo")
SELECT 'pdv2_' || md5(u."usuarioId" || p.chave), u."usuarioId", p.chave
FROM (SELECT DISTINCT "usuarioId" FROM "Permissao" WHERE "modulo" IN ('pdv.vendas.inserir', 'pdv.caixa.ver', 'pdv.caixa.inserir', 'pdv.creditos.ver')) u
CROSS JOIN (VALUES ('pdv.clientes.ver'), ('pdv.clientes.inserir'), ('pdv.estoque.ver')) AS p(chave)
ON CONFLICT ("usuarioId", "modulo") DO NOTHING;

UPDATE "PerfilAcesso" pa
SET "permissoes" = ARRAY(SELECT DISTINCT x FROM unnest(pa."permissoes" || ARRAY['pdv.clientes.ver', 'pdv.clientes.inserir', 'pdv.estoque.ver']) AS x)
WHERE pa."permissoes" && ARRAY['pdv.vendas.inserir', 'pdv.caixa.ver', 'pdv.caixa.inserir', 'pdv.creditos.ver'];
