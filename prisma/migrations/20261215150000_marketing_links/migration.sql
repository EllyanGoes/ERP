-- Página de links (estilo Linktree) com rastreio por canal — Marketing.
CREATE TABLE IF NOT EXISTS "LinkPagina" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "slug" TEXT NOT NULL, "titulo" TEXT NOT NULL,
  "descricao" TEXT, "whatsapp" TEXT, "mensagem" TEXT, "cor" TEXT, "ativo" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  "criadoPor" TEXT, "atualizadoPor" TEXT,
  CONSTRAINT "LinkPagina_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LinkPagina_slug_key" ON "LinkPagina"("slug");
CREATE INDEX IF NOT EXISTS "LinkPagina_empresaId_idx" ON "LinkPagina"("empresaId");

CREATE TABLE IF NOT EXISTS "LinkBotao" (
  "id" TEXT NOT NULL, "paginaId" TEXT NOT NULL, "tipo" TEXT NOT NULL, "rotulo" TEXT NOT NULL,
  "url" TEXT, "mensagem" TEXT, "ordem" INTEGER NOT NULL DEFAULT 0, "ativo" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "LinkBotao_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LinkBotao_paginaId_idx" ON "LinkBotao"("paginaId");

CREATE TABLE IF NOT EXISTS "LinkCanal" (
  "id" TEXT NOT NULL, "paginaId" TEXT NOT NULL, "codigo" TEXT NOT NULL, "nome" TEXT NOT NULL,
  "campanhaId" TEXT, "ativo" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LinkCanal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LinkCanal_paginaId_codigo_key" ON "LinkCanal"("paginaId", "codigo");

CREATE TABLE IF NOT EXISTS "LinkEvento" (
  "id" TEXT NOT NULL, "paginaId" TEXT NOT NULL, "canalId" TEXT, "botaoId" TEXT, "tipo" TEXT NOT NULL,
  "visitante" TEXT NOT NULL, "origem" TEXT, "aparelho" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LinkEvento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LinkEvento_paginaId_createdAt_idx" ON "LinkEvento"("paginaId", "createdAt");
CREATE INDEX IF NOT EXISTS "LinkEvento_canalId_createdAt_idx" ON "LinkEvento"("canalId", "createdAt");

DO $$ BEGIN ALTER TABLE "LinkPagina" ADD CONSTRAINT "LinkPagina_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LinkBotao" ADD CONSTRAINT "LinkBotao_paginaId_fkey" FOREIGN KEY ("paginaId") REFERENCES "LinkPagina"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LinkCanal" ADD CONSTRAINT "LinkCanal_paginaId_fkey" FOREIGN KEY ("paginaId") REFERENCES "LinkPagina"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LinkCanal" ADD CONSTRAINT "LinkCanal_campanhaId_fkey" FOREIGN KEY ("campanhaId") REFERENCES "Campanha"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LinkEvento" ADD CONSTRAINT "LinkEvento_paginaId_fkey" FOREIGN KEY ("paginaId") REFERENCES "LinkPagina"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LinkEvento" ADD CONSTRAINT "LinkEvento_canalId_fkey" FOREIGN KEY ("canalId") REFERENCES "LinkCanal"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "LinkEvento" ADD CONSTRAINT "LinkEvento_botaoId_fkey" FOREIGN KEY ("botaoId") REFERENCES "LinkBotao"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "LinkPagina" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LinkBotao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LinkCanal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LinkEvento" ENABLE ROW LEVEL SECURITY;
