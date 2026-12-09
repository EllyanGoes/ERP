-- Adesão à assinatura eletrônica passou a ser o checkbox de aceite na própria
-- assinatura (sem termo em papel): colunas criadas em 20261209160000 saem (vazias).
ALTER TABLE "Colaborador" DROP COLUMN IF EXISTS "adesaoAssinaturaEm";
ALTER TABLE "Colaborador" DROP COLUMN IF EXISTS "adesaoAssinaturaDocId";
ALTER TABLE "Colaborador" DROP COLUMN IF EXISTS "adesaoAssinaturaTelefone";
