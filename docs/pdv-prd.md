# PDV — balcão offline, caixa e crédito de clientes

## Partes
- **Balcão** (`/balcao`, app instalável): emite o pedido, com ou sem internet.
- **Caixa** (`/pdv`): recebe, baixa estoque, lança o financeiro. Exige internet.
- **Crédito de Clientes** (`/pdv/creditos`): adiantamento, conta corrente, troca/devolução e extrato.
- **Configuração** (`/pdv/balcao`): padrões por empresa (`PdvConfig`) e aparelhos (`PdvTerminal`).

## Regras do offline
- A venda é gravada no IndexedDB (`src/lib/pdv/banco.ts`) antes de qualquer chamada de rede.
- Número provisório `B<aparelho>-<sequência>`; o `PV` nasce no envio.
- `PedidoVenda.pdvChave` (única) torna o reenvio seguro: a mesma venda devolve o mesmo PV.
- O preço cobrado vale mesmo se a tabela mudou; a diferença vai para as observações do pedido.
- Recusa 4xx vira "Não aceito" (decisão humana). Sem rede, 5xx e 401 continuam na fila.
- O total é calculado por `src/lib/pdv/calculo.ts` no aparelho e no servidor.
- `public/sw-balcao.js` guarda só a tela. `public/sw.js` não pode apagar caches `balcao-*`.

## Tela do balcão
- Dois formatos, escolhidos no aparelho (`localStorage`): cartões ou lista (grade digitada pelo teclado).
- Estoque = saldo próprio da empresa nos locais ativos, na última atualização. Passar do estoque avisa, mas não impede: quem confirma é o caixa.

## Desconto
- No pedido inteiro ou num produto só (R$ ou %), no balcão ou no caixa, até `PdvConfig.descontoMaxPct`. O limite vale para cada produto e para a soma.
- Na linha: `descontoPdv` (parte do pedido, rateada) e `descontoPdvItem` (só do produto); os dois já estão em `valorDesconto`.
- `pdv.desconto.inserir` libera passar do limite.
- Rateado entre as linhas (`ratearDesconto`): receita, devolução e relatórios leem o valor do item. Não usar `PedidoVenda.valorDesconto`.
- Pedido offline acima do limite atual entra com aviso nas observações; o caixa vê antes de cobrar.
- Devolução credita o valor pago, já com o desconto.

## Crédito
- Entrada de dinheiro: `CreditoCliente` + `LancamentoFinanceiro` + D Caixa / C Créditos de Clientes. Não é receita.
- Uso: cada abatimento gera `CreditoClienteUso`; D Créditos de Clientes / C Clientes a Receber.
- O faturamento e o status financeiro do pedido contam o crédito usado como pago.
- Cancelar ou excluir a venda devolve o crédito ao cliente.

## Permissões
`pdv.vendas.inserir`, `pdv.caixa.ver|inserir`, `pdv.desconto.inserir`, `pdv.creditos.ver|inserir|excluir`, `pdv.configuracao.ver|editar`.

## Fora desta versão
NFC-e, recebimento offline, crédito pago em cartão, abertura/fechamento de caixa e sangria.
