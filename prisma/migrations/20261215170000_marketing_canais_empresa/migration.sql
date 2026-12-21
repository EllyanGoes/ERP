-- Gestão de canais da empresa: LinkCanal ganha tipo/valor/botão; o WhatsApp vira canal.
ALTER TABLE "LinkCanal" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'OUTRO';
ALTER TABLE "LinkCanal" ADD COLUMN IF NOT EXISTS "valor" TEXT;
ALTER TABLE "LinkCanal" ADD COLUMN IF NOT EXISTS "rotulo" TEXT;
ALTER TABLE "LinkCanal" ADD COLUMN IF NOT EXISTS "naPagina" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LinkCanal" ADD COLUMN IF NOT EXISTS "ordem" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LinkEvento" ADD COLUMN IF NOT EXISTS "destinoId" TEXT;

-- Tipos dos canais padrão já criados.
UPDATE "LinkCanal" SET "tipo" = CASE "codigo"
  WHEN 'ig-bio' THEN 'INSTAGRAM' WHEN 'ig-stories' THEN 'INSTAGRAM' WHEN 'anuncio' THEN 'ANUNCIO'
  WHEN 'google' THEN 'GOOGLE' WHEN 'qr' THEN 'IMPRESSO' ELSE "tipo" END
WHERE "tipo" = 'OUTRO';

-- O WhatsApp da página vira o canal WhatsApp (botão principal).
INSERT INTO "LinkCanal" ("id", "paginaId", "tipo", "codigo", "nome", "valor", "rotulo", "naPagina", "ordem", "ativo", "createdAt")
SELECT 'lcw_' || substr(md5(p."id"), 1, 20), p."id", 'WHATSAPP', 'whatsapp', 'WhatsApp', p."whatsapp",
       COALESCE((SELECT b."rotulo" FROM "LinkBotao" b WHERE b."paginaId" = p."id" AND b."tipo" = 'WHATSAPP' AND b."ativo" ORDER BY b."ordem" LIMIT 1), 'Fazer orçamento no WhatsApp'),
       true, 0, true, CURRENT_TIMESTAMP
FROM "LinkPagina" p
WHERE p."whatsapp" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "LinkCanal" c WHERE c."paginaId" = p."id" AND c."tipo" = 'WHATSAPP')
ON CONFLICT ("paginaId", "codigo") DO NOTHING;
UPDATE "LinkCanal" SET "ordem" = 10 WHERE "tipo" <> 'WHATSAPP' AND "ordem" = 0;
