-- Lead ganha o canal da empresa de onde veio (ref do WhatsApp).
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "linkCanalId" TEXT;
CREATE INDEX IF NOT EXISTS "Lead_linkCanalId_idx" ON "Lead"("linkCanalId");
DO $$ BEGIN
  ALTER TABLE "Lead" ADD CONSTRAINT "Lead_linkCanalId_fkey" FOREIGN KEY ("linkCanalId") REFERENCES "LinkCanal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
