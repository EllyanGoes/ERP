-- WhatsApp espelho somente leitura (docs/whatsapp-inbox-prd.md fase 2a).
CREATE TABLE IF NOT EXISTS "WaNumero" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "phoneNumberId" TEXT NOT NULL, "wabaId" TEXT,
  "numeroExibicao" TEXT, "tokenCifrado" TEXT, "ativo" BOOLEAN NOT NULL DEFAULT true, "ultimoEventoEm" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "criadoPor" TEXT, "atualizadoPor" TEXT,
  CONSTRAINT "WaNumero_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WaNumero_empresaId_key" ON "WaNumero"("empresaId");
CREATE UNIQUE INDEX IF NOT EXISTS "WaNumero_phoneNumberId_key" ON "WaNumero"("phoneNumberId");

CREATE TABLE IF NOT EXISTS "WaContato" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "telefone" TEXT NOT NULL, "nomePerfil" TEXT,
  "leadId" TEXT, "clienteId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaContato_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WaContato_empresaId_telefone_key" ON "WaContato"("empresaId", "telefone");
CREATE INDEX IF NOT EXISTS "WaContato_clienteId_idx" ON "WaContato"("clienteId");

CREATE TABLE IF NOT EXISTS "WaConversa" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "numeroId" TEXT NOT NULL, "contatoId" TEXT NOT NULL,
  "canalOrigemId" TEXT, "ultimaMensagemEm" TIMESTAMP(3), "ultimaDoClienteEm" TIMESTAMP(3), "primeiraRespostaEm" TIMESTAMP(3),
  "naoLidas" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaConversa_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WaConversa_contatoId_key" ON "WaConversa"("contatoId");
CREATE INDEX IF NOT EXISTS "WaConversa_empresaId_ultimaMensagemEm_idx" ON "WaConversa"("empresaId", "ultimaMensagemEm");

CREATE TABLE IF NOT EXISTS "WaMensagem" (
  "id" TEXT NOT NULL, "conversaId" TEXT NOT NULL, "metaId" TEXT NOT NULL, "direcao" TEXT NOT NULL, "tipo" TEXT NOT NULL,
  "texto" TEXT, "midiaId" TEXT, "midiaPath" TEXT, "midiaMime" TEXT, "midiaNome" TEXT, "enviadaEm" TIMESTAMP(3) NOT NULL,
  "historico" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaMensagem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WaMensagem_metaId_key" ON "WaMensagem"("metaId");
CREATE INDEX IF NOT EXISTS "WaMensagem_conversaId_enviadaEm_idx" ON "WaMensagem"("conversaId", "enviadaEm");

DO $$ BEGIN ALTER TABLE "WaNumero" ADD CONSTRAINT "WaNumero_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "WaContato" ADD CONSTRAINT "WaContato_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "WaConversa" ADD CONSTRAINT "WaConversa_numeroId_fkey" FOREIGN KEY ("numeroId") REFERENCES "WaNumero"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "WaConversa" ADD CONSTRAINT "WaConversa_contatoId_fkey" FOREIGN KEY ("contatoId") REFERENCES "WaContato"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "WaConversa" ADD CONSTRAINT "WaConversa_canalOrigemId_fkey" FOREIGN KEY ("canalOrigemId") REFERENCES "LinkCanal"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "WaMensagem" ADD CONSTRAINT "WaMensagem_conversaId_fkey" FOREIGN KEY ("conversaId") REFERENCES "WaConversa"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- API pública do Supabase fechada: RLS ligado, sem política (Prisma usa role com BYPASSRLS).
ALTER TABLE "WaNumero" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WaContato" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WaConversa" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WaMensagem" ENABLE ROW LEVEL SECURITY;
