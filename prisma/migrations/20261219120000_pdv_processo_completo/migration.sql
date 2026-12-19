-- PDV: processo completo (romaneio, apps do estoquista e do motorista, fotos,
-- retorno de material, acerto por cliente). Só acrescenta.
ALTER TABLE "PdvConfig" ADD COLUMN "appEstoquista" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "appMotorista" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "fotoObrigatoria" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "condicaoCombinarId" TEXT,
  ADD COLUMN "condicaoEntregaId" TEXT;
ALTER TABLE "Minuta" ADD COLUMN "cargaId" TEXT;
ALTER TABLE "MinutaItem" ADD COLUMN "carregado" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PedidoVenda" ADD COLUMN "cobrarNaEntrega" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Usuario" ADD COLUMN "cpf" TEXT;
ALTER TABLE "Motorista" ADD COLUMN "usuarioId" TEXT;
ALTER TABLE "InventarioMaterialItem" ADD COLUMN "contadoEm" TIMESTAMP(3);

CREATE TABLE "PdvCarga" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "numero" TEXT NOT NULL, "motoristaId" TEXT NOT NULL,
  "placa" TEXT, "veiculo" TEXT, "pesoMax" DECIMAL(12,2), "dataSaida" TIMESTAMP(3) NOT NULL, "horaPrevista" TEXT,
  "status" TEXT NOT NULL DEFAULT 'MONTADA', "carregadaEm" TIMESTAMP(3), "carregadaPor" TEXT, "saiuEm" TIMESTAMP(3), "saiuPor" TEXT,
  "encerradaEm" TIMESTAMP(3), "encerradaPor" TEXT, "dinheiroEm" TIMESTAMP(3), "dinheiroPor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL, "criadoPor" TEXT,
  CONSTRAINT "PdvCarga_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PdvEvento" (
  "id" TEXT NOT NULL, "chave" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "tipo" TEXT NOT NULL, "pedidoVendaId" TEXT, "minutaId" TEXT,
  "cargaId" TEXT, "feitoEm" TIMESTAMP(3) NOT NULL, "responsavel" TEXT NOT NULL, "usuarioId" TEXT, "pessoa" TEXT, "placa" TEXT, "motivo" TEXT,
  "itens" JSONB, "recebido" JSONB, "detalhe" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PdvEvento_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PdvFoto" (
  "id" TEXT NOT NULL, "chave" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "eventoChave" TEXT NOT NULL, "tipo" TEXT NOT NULL, "url" TEXT NOT NULL,
  "contentType" TEXT NOT NULL, "tiradaEm" TIMESTAMP(3) NOT NULL, "autor" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PdvFoto_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PdvRetorno" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "eventoChave" TEXT NOT NULL, "cargaId" TEXT, "pedidoVendaId" TEXT, "itemId" TEXT NOT NULL,
  "quantidade" DECIMAL(15,3) NOT NULL, "motivo" TEXT, "status" TEXT NOT NULL DEFAULT 'PENDENTE', "estado" TEXT, "conferido" DECIMAL(15,3),
  "conferidoEm" TIMESTAMP(3), "conferidoPor" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PdvRetorno_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PdvAcerto" (
  "id" TEXT NOT NULL, "empresaId" TEXT NOT NULL, "numero" TEXT NOT NULL, "clienteId" TEXT NOT NULL, "vencimento" TIMESTAMP(3) NOT NULL,
  "forma" TEXT, "valor" DECIMAL(15,2) NOT NULL, "titulos" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "criadoPor" TEXT,
  CONSTRAINT "PdvAcerto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Usuario_cpf_key" ON "Usuario"("cpf");
CREATE UNIQUE INDEX "Motorista_usuarioId_key" ON "Motorista"("usuarioId");
CREATE INDEX "Minuta_cargaId_idx" ON "Minuta"("cargaId");
CREATE UNIQUE INDEX "PdvCarga_empresaId_numero_key" ON "PdvCarga"("empresaId", "numero");
CREATE INDEX "PdvCarga_empresaId_status_idx" ON "PdvCarga"("empresaId", "status");
CREATE INDEX "PdvCarga_motoristaId_status_idx" ON "PdvCarga"("motoristaId", "status");
CREATE UNIQUE INDEX "PdvEvento_chave_key" ON "PdvEvento"("chave");
CREATE INDEX "PdvEvento_empresaId_pedidoVendaId_idx" ON "PdvEvento"("empresaId", "pedidoVendaId");
CREATE INDEX "PdvEvento_cargaId_idx" ON "PdvEvento"("cargaId");
CREATE INDEX "PdvEvento_empresaId_tipo_feitoEm_idx" ON "PdvEvento"("empresaId", "tipo", "feitoEm");
CREATE UNIQUE INDEX "PdvFoto_chave_key" ON "PdvFoto"("chave");
CREATE INDEX "PdvFoto_eventoChave_idx" ON "PdvFoto"("eventoChave");
CREATE INDEX "PdvRetorno_empresaId_status_idx" ON "PdvRetorno"("empresaId", "status");
CREATE INDEX "PdvRetorno_eventoChave_idx" ON "PdvRetorno"("eventoChave");
CREATE UNIQUE INDEX "PdvAcerto_empresaId_numero_key" ON "PdvAcerto"("empresaId", "numero");
CREATE INDEX "PdvAcerto_clienteId_idx" ON "PdvAcerto"("clienteId");

ALTER TABLE "PdvCarga" ADD CONSTRAINT "PdvCarga_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PdvCarga" ADD CONSTRAINT "PdvCarga_motoristaId_fkey" FOREIGN KEY ("motoristaId") REFERENCES "Motorista"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Minuta" ADD CONSTRAINT "Minuta_cargaId_fkey" FOREIGN KEY ("cargaId") REFERENCES "PdvCarga"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Motorista" ADD CONSTRAINT "Motorista_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Condições do balcão: "A combinar" (usa a sem vencimento que já existir) e
-- "Receber na entrega" (o motorista recebe; o título nasce sem data).
INSERT INTO "CondicaoPagamento" ("id", "nome", "descricao", "numeroParcelas", "semVencimento", "ativo", "updatedAt")
SELECT 'cond_a_combinar', 'A combinar', 'Sem vencimento: a data sai no acerto com o cliente', 1, true, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "CondicaoPagamento" WHERE "semVencimento" = true AND "ativo" = true);
INSERT INTO "CondicaoPagamento" ("id", "nome", "descricao", "numeroParcelas", "semVencimento", "ativo", "updatedAt")
VALUES ('cond_receber_entrega', 'Receber na entrega', 'O motorista recebe do cliente e presta contas no caixa', 1, true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
UPDATE "PdvConfig" SET "condicaoEntregaId" = 'cond_receber_entrega',
  "condicaoCombinarId" = (SELECT "id" FROM "CondicaoPagamento" WHERE "semVencimento" = true AND "ativo" = true AND "id" <> 'cond_receber_entrega' ORDER BY "createdAt" LIMIT 1);
