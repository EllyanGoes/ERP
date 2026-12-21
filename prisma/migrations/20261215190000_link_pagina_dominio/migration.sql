-- Domínio próprio da página de links (link.empresa.com.br → sem /l/<slug>).
ALTER TABLE "LinkPagina" ADD COLUMN IF NOT EXISTS "dominio" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "LinkPagina_dominio_key" ON "LinkPagina"("dominio");
