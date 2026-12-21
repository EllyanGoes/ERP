-- PDV: quanto o vendedor liberou para retirar na venda (minuta de retirada).
-- Nulo nos pedidos de antes: libera tudo, como era. Só acrescenta.
ALTER TABLE "PedidoVendaItem" ADD COLUMN "pdvLiberar" DECIMAL(15,3);
