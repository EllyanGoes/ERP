-- Anexos do Documento de Entrada (foto/scan do cupom, NF em papel, orçamento,
-- recibo). Sem o XML da NF-e, a conclusão exige ao menos um anexo.
CREATE TABLE IF NOT EXISTS "AnexoConferencia" (
  "id" TEXT NOT NULL,
  "conferenciaId" TEXT NOT NULL,
  "tipoDocumento" TEXT NOT NULL DEFAULT 'OUTRO',
  "nome" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "tamanho" INTEGER NOT NULL,
  "tipo" TEXT NOT NULL,
  "criadoPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnexoConferencia_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AnexoConferencia_conferenciaId_idx" ON "AnexoConferencia" ("conferenciaId");
DO $$ BEGIN
  ALTER TABLE "AnexoConferencia" ADD CONSTRAINT "AnexoConferencia_conferenciaId_fkey"
    FOREIGN KEY ("conferenciaId") REFERENCES "ConferenciaCompra"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- API pública do Supabase fechada (RLS em tudo; Prisma usa role com BYPASSRLS).
ALTER TABLE "AnexoConferencia" ENABLE ROW LEVEL SECURITY;
