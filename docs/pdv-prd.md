# PDV — balcão offline, caixa e crédito de clientes

## PDV ou ERP?
O PDV usa e mostra; o ERP cadastra e decide. Cada dado tem um dono só: o PDV lê o dado do ERP, sem segunda cópia para corrigir. Só para as empresas do grupo, então não há cadastro próprio de produto, preço ou entrada de estoque.

| Assunto | PDV (loja) | ERP (escritório) |
|---|---|---|
| Vendas | vender, descontar até o limite, trocar | tabela de preço, limite, entregas |
| Caixa | abrir, receber, sangria, fechar | contas, maquinetas, falta ou sobra |
| Estoque | consultar saldo | entrada, inventário, ajuste, custo |
| Financeiro | resumo da loja | plano de contas, contas a pagar, conciliação, DRE |
| Clientes | cadastro rápido, crédito, histórico | cadastro completo, cobrança |
| Fiscal | emitir a nota da venda (a fazer) | certificado, série, tributação |

Tela nova no PDV: só se o operador precisa dela com o cliente na frente, ou o gerente para fechar o dia.

O menu mostra só o que a pessoa pode usar (`NavItem.permissoes` em `src/lib/nav-menu.ts`).

## As 4 etapas da venda de balcão
O menu do PDV segue a ordem em que o pedido anda. Cada perfil vê só a sua etapa (permissões), e as telas com internet se atualizam a cada 5 s.

1. **Pedido de Venda (PDV)** (`/balcao`, `pdv.vendas.inserir`; antes "Pré-venda"): tela no modelo do pedido de balcão do ERP — cabeçalho (número que o pedido vai receber neste aparelho, emissão, cliente, **vendedor** obrigatório quando há cadastro, **tabela de preço** trocável — as tabelas vigentes vão no pacote do aparelho, o pedido grava `tabelaPrecoId`), linha de inclusão (produto, unitário, desc. unit. % / R$, unit. c/ desc., unidade, quantidade, saída, Incluir/Enter), grade (código, descrição, UN, qtd, saída, unitário, total, desc., unit. líq., total líq.) e totais (produtos, desconto, despesas/frete, total) só no painel da direita, que acompanha a rolagem (a lista pode ficar comprida). Desconto do item editável na própria linha (R$); estoque só o número ou "–". busca produto, monta o carrinho e escolhe **por item** como sai (`PedidoVendaItem.pdvSaida`): `AGORA` (leva na hora), `DEPOSITO` (retira no depósito) ou `ENTREGA` (com frete em `valorFrete`). Natureza financeira do pedido (`PdvConfig`): a da produção (`naturezaFinanceiraId`) ou, se o pedido é de revenda (itens com categoria de estoque MERCADORIA: cimento, areia, brita), a da revenda (`naturezaRevendaId`); pedido misto fica com a do que tem mais valor. O padrão vem da Configuração do PDV (`PdvConfig.saidaPadrao`: **Retira no depósito**, ou Leva agora); "Venda a entregar" troca os itens do depósito para Entrega e "Venda balcão" traz de volta. "Leva agora" só por escolha no item. Escolhe cliente ou só o **CPF na nota** (`cpfNota`, consumidor final), condição e forma de pagamento (droplists) e manda ao caixa com o código curto `B1-0042`. Entrega e prazo exigem cliente cadastrado. **Pagar agora × Faturar a prazo** (botões acima da condição): o padrão é da empresa (`PdvConfig.modoPadrao`: `CAIXA` na Cimento e Mix, `FATURAR` na Tramontin), e o vendedor troca no pedido. A prazo não passa pelo caixa: ao chegar no ERP o pedido é CONFIRMADO (título no Contas a Receber pela condição, `mudarStatusPedidoVenda`) (`src/lib/pdv/faturar.ts`). Os itens **Leva agora** saem na hora, como no caixa à vista: minuta de retirada já ENTREGUE com baixa do estoque (saldo negativo permitido, o material já saiu; mudou em 18/12). Retira no depósito e Entrega caem em Expedição › Itens pendentes, que mostra a saída de cada item (Leva agora, Depósito, Entrega). O pedido tem abas **Itens** e **Endereço de entrega** (`PedidoVenda.entrega*`; em branco = endereço do cadastro do cliente). A tela abre em popup sobre a lista dos últimos pedidos; o cadastro de cliente no PDV tem os campos do cadastro do ERP, também em popup. O pagamento depois é só no financeiro (decisão do dono); sem controle de limite de crédito por ora.
2. **Frente de caixa** (`/pdv`, `pdv.caixa.*`): abre o caixa com troco, puxa o pedido pelo código (Enter; aceita `1-42`), recebe pagamento misto, escolhe **NFC-e ou NF-e** (`documentoFiscal`; NF-e só com cliente) e imprime cupom + **vale-retirada** (itens do depósito). Itens `AGORA` saem na hora; `DEPOSITO` vira minuta RETIRADA pendente e `ENTREGA` vira minuta ENTREGA pendente (aparece também na Agenda de Entregas). O pedido fica CONFIRMADO até tudo sair.
3. **Expedição** (`/pdv/expedicao` e dentro do programa, `pdv.expedicao.ver|editar`), em três abas:
   - **Itens pendentes de entrega** (`GET /api/pdv/expedicao/pendentes`): item a item dos pedidos do PDV (pedido, entregue, em entrega, saldo = pedido − minuta ativa), filtros por busca, cidade e opção. Seleciona, ajusta "A entregar" (parcial) e **Gerar entrega** (popup: data de entrega + local de estoque, padrão = o de cada item) → `POST /api/pdv/expedicao/entregas` cria uma minuta por pedido e opção pela rota das minutas (que aceita `pdv.expedicao.editar` só para pedido do PDV).
   - **Entregas**: as minutas, como abaixo.
   - **Cargas** (`POST /api/pdv/expedicao/cargas`): junta entregas de clientes diferentes numa viagem (dia + motorista + placa, ordem de entrega). Sem cadastro de carga: é o mesmo agrupamento da Agenda de Entregas. Imprime romaneio e "Carregado: dar baixa" dá a saída de todas.
   Programa do PDV: barra de ícones no topo (Pedido de venda, Expedição, Caixa, Fiscal, Estoque, Tabela de preços, Clientes); "Este aparelho" no canto. Versão nova do programa: o service worker avisa e aparece "Versão nova do PDV: atualizar" (confere a cada 5 min e ao voltar para a aba).
   - **Fiscal** (módulo `fiscal`, online, `GET /api/pdv/fiscal`): pedidos do PDV com o documento escolhido e as notas deles; "NF-e a emitir" = marcado NF-e sem nota autorizada. "Emitir NF-e" abre `/fiscal/notas?pedido=…` em popup (modo `?popup=1`); `?nota=<id>` abre uma nota. NFC-e ainda não é emitida pelo ERP.
   - **Caixa (frente de caixa)**: o vendedor deixa forma e condição sugeridas no pedido (intenção); o caixa confirma ou troca (liquidação). Tela em duas colunas: pedido à esquerda; à direita A receber / Recebido / Falta ou Troco em destaque, botões das formas (clicar soma uma linha com o que falta; com uma linha só, troca a forma), linhas forma + conta/maquineta + valor, nota fiscal e "Finalizar" (F10). Depois de receber, "Emitir NF-e" abre o Fiscal em popup. Fora por ora: TEF/Pix dinâmico, NFC-e, juros/desconto por condição e limite de crédito.
   - **Fluxo do pedido (estilo Yzidro, 16/12):**
     1. O pedido tem só os dados gerais e os itens. Uma barra fixa embaixo mostra os totais e o botão "Finalizar pedido" (F10).
     2. A finalização abre num popup: desconto, frete, condição (todas numa lista), forma, crédito, documento, CPF e observação.
     3. Depois vem a pergunta "Deseja faturar o pedido?":
        - Sim (S): à vista, recebe neste caixa; a prazo, fatura.
        - Não (N): vai para a fila do caixa. Quando é a prazo, vai com `faturar: false` e o caixa abre na condição do vendedor.
        - Cancelar volta.
     - "Como o pedido abre" (modoPadrao) saiu da configuração.
   - **Configuração do PDV** (ERP › PDV › Configurações): é a antiga "Pedidos do dia", agora só com os padrões, aparelhos e instalação.
   - Colunas das tabelas do PDV redimensionáveis (ColumnResizer com raiz `pdv-main`).
   - **Atalhos** (quadro de legenda na tela, como nos PDVs de balcão): pedido F2 novo, F4 quantidade, F8 pesquisar produto, F9 cliente, Enter inclui, Ctrl+Del tira o último item, F10 finaliza, F3 caixa, Esc fecha. Caixa: um campo por forma com letra (D dinheiro, P Pix, C cheque, X crédito, A débito, B boleto, T transferência; as outras pegam a primeira letra livre); a letra vai ao campo e põe o saldo; F10 finaliza, Esc volta. Evitados F5/F6/F7/F11/F12 (o navegador usa).
   - **Tabela de preços** (offline): as tabelas vigentes do pacote do aparelho lado a lado com o preço do cadastro (diferença %, desconto máximo). Criar e mudar tabela é no ERP.
   Entregas: só pedidos pagos ou faturados com saída pendente. O estoquista confere item a item e dá a saída pela regra das minutas (`PATCH /api/comercial/minutas/[id]`, que aceita `pdv.expedicao.editar` só para mudar status de minuta do PDV). Retirada: PENDENTE→SAIU→ENTREGUE de uma vez; entrega: carregou (SAIU, baixa o estoque) e depois "cliente recebeu" (ENTREGUE, receita).
4. **Fechamento** (`/pdv/fechamento`): sangria, suprimento e fechamento cego (`CaixaDoTurno`) e **estorno** (`pdv.estorno.inserir`) das vendas recebidas neste caixa: usa a devolução ESTORNO do ERP, devolve em dinheiro da gaveta (`turno.contaId`) só o que já saiu da loja, e a saída entra no caixa do aparelho como entrada negativa (o esperado cai junto).

Frete do PDV: receita reconhecida junto com a 1ª minuta de ENTREGA entregue (`contabilizarReceitaMinuta`), só para pedidos do PDV.
Documento: o caixa escolhe **Controle interno** (padrão, sem nota), **NFC-e** ou **NF-e** (`PedidoVenda.documentoFiscal`). NF-e: depois de receber, o botão "Emitir NF-e no Fiscal" abre Fiscal › Notas emitidas com o pedido escolhido (`?pedido=&numero=`). O rascunho nasce do pedido (com o CPF da nota), mas os itens se editam livremente (descrição, unidade, quantidade, preço, tirar item, frete) e **nada volta** para pedido, estoque ou financeiro: a nota às vezes precisa de valores diferentes para atender norma fiscal. NFC-e ainda não tem emissão no ERP (fica registrada no pedido).

## Partes
- **Programa do PDV** (`/balcao`): ver acima.
- **Caixa** (`/pdv`, no ERP): a fila com desconto, crédito e venda à ordem. Exige internet.
- **Receber no balcão**: quem tem `pdv.caixa.inserir` recebe no próprio aparelho, com ou sem internet.
- **Clientes** (`/pdv/clientes`): cadastro rápido (CPF/CNPJ obrigatório, como no ERP), histórico e crédito.
- **Estoque** (`/pdv/estoque`): consulta por local.
- **Resumo da loja** (`/pdv/resumo`): vendas do PDV, recebido por forma, mais vendidos e fechamentos, por período e loja.
- **Pedidos do dia** (`/pdv/balcao`): o que saiu do balcão no dia. O botão Configurar guarda padrões por empresa (`PdvConfig`) e aparelhos (`PdvTerminal`).

## Programa do PDV (`/balcao`)
- O módulo inteiro num app que se instala (Chrome, Edge, Android, iPhone) e abre sem internet: Vender, Caixa, Pedidos, Clientes, Estoque, Resumo da loja e Este aparelho (baixar e conferir se está pronto). WhatsApp e configuração continuam no ERP.
- Clientes, Estoque, Pedidos do dia e Resumo são os mesmos componentes do ERP (`src/components/pdv/telas`). Elas leem por `lerPdv` (`src/lib/pdv/leitura.ts`): rede primeiro; sem ela, `responderLocal` (`local.ts`) devolve o mesmo formato a partir do IndexedDB e a tela avisa a hora dos dados.
- Guardado: `GET /api/pdv/dados` (a cada 5 min) e `GET /api/pdv/historico` (31 dias, a cada 30 min), só com a aba visível. Cada usuário recebe apenas o que já vê no ERP. Do documento dos clientes fica só o final.
- Entra quem tem `pdv.vendas.inserir` ou `pdv.caixa.inserir`.
- Teclas: F2 vender, F3 caixa, F10 receber ou finalizar.
- O aparelho é de uma empresa. Com outra ativa no ERP, as telas usam o que está guardado e um aviso oferece trocar.

## Regras do offline
- Ordem de envio: caixas, clientes novos, vendas, pagamentos da fila.
- Cliente novo sem internet tem id `novo:…` até o ERP responder; recusado, a venda vai como consumidor final com o nome nas observações. Ele não compra a prazo antes de chegar ao ERP.
- Pagamento de pedido da fila: `POST /api/pdv/pedidos/[id]/receber`, idempotente por `chave`. Se outro caixa recebeu primeiro, não registra de novo: avisa o operador e anota no pedido.
- Recusa 403 (quem entrou não pode enviar) deixa a venda esperando.
- A venda é gravada no IndexedDB (`src/lib/pdv/banco.ts`) antes de qualquer chamada de rede.
- Número provisório `B<aparelho>-<sequência>`; o `PV` nasce no envio.
- `PedidoVenda.pdvChave` (única) torna o reenvio seguro: a mesma venda devolve o mesmo PV.
- O preço cobrado vale mesmo se a tabela mudou; a diferença vai para as observações do pedido.
- Recusa 4xx vira "Não aceito" (decisão humana). Sem rede, 5xx e 401 continuam na fila.
- O total é calculado por `src/lib/pdv/calculo.ts` no aparelho e no servidor.
- `public/sw-balcao.js` guarda só a tela. `public/sw.js` não pode apagar caches `balcao-*`.

## Recebimento offline
- A mesma máquina vende e recebe. Sem internet, dois aparelhos não se enxergam: o pedido de um não aparece no outro.
- O envio leva `recebimento`; `POST /api/pdv/pedidos` grava o pedido e chama a rota do Caixa (`/api/pedidos-venda/[id]/balcao`), sem duplicar a regra financeira.
- Recusa do Caixa não perde o dinheiro: o pedido fica na fila com `pdvRecebimento.motivo` para conferência. Venda recebida não pode ser excluída do aparelho.
- O estoque pode ficar negativo: o material já saiu.
- Crédito do cliente não é usado offline, para não gastar o mesmo saldo em dois lugares.
- O estoque mostrado desconta o que o aparelho entregou desde a última atualização.

## Abertura e fechamento de caixa
- O caixa (`PdvTurno`) é do aparelho: Balcão e tela Caixa no mesmo navegador usam a mesma gaveta. Vive no IndexedDB e funciona sem internet.
- Receber pelo PDV exige caixa aberto. O balcão grava a venda e a entrada no caixa na mesma transação.
- `POST /api/pdv/turnos` recebe o caixa inteiro e grava só o que falta: reenvio não duplica.
- Sangria ou suprimento com outra conta vira transferência (`TRANSFERENCIA_CAIXA`). Sem conta ("cofre" ou gasto já lançado), não mexe no financeiro.
- Conta de destino desativada não perde o movimento: fica com `pendencia`.
- Esperado = troco inicial + dinheiro recebido (sem o troco) + suprimentos - sangrias. O operador conta antes de ver o esperado; diferença exige explicação.
- A diferença só é registrada. Não há lançamento automático de falta ou sobra.
- `PedidoVenda.pdvTurnoId` e `CreditoCliente.pdvTurnoId` permitem comparar o dinheiro do aparelho com o do ERP no Resumo da loja.

## Várias lojas
- Loja com gestão própria = empresa do grupo. Aparelhos, caixas, preços, estoque, crédito e padrões já são por empresa.
- Resumo da loja mostra todas as empresas do usuário; quem tem acesso a uma só vê a dela.
- Filial da mesma empresa ainda não é diferenciada no PDV.

## Tela do balcão
- Lista digitada pelo teclado: busca, Enter adiciona e vai para a quantidade, Enter volta para a busca.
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
`pdv.vendas.inserir`, `pdv.caixa.ver|inserir`, `pdv.fechamentos.ver` (resumo da loja), `pdv.clientes.ver|inserir`, `pdv.estoque.ver`, `pdv.desconto.inserir`, `pdv.creditos.ver|inserir|excluir`, `pdv.configuracao.ver|editar`.

## Fora desta versão
NFC-e, sincronização entre aparelhos sem internet, crédito pago em cartão e lançamento automático da diferença de caixa.

## Central da loja (aparelhos ligados sem internet)

Programa de Windows (`central/`, Go sem dependências) que um computador da loja roda. Quando a internet cai, os aparelhos na mesma rede continuam vendo os pedidos e pagamentos uns dos outros.

- **O que ela é:** um quadro de recados. Guarda textos cifrados por até 3 dias e avisa quando chega um novo. Não conhece pedido, preço nem cliente, e nunca fala com o ERP: quem envia continua sendo cada aparelho (`src/lib/pdv/envio.ts`).
- **Chaves:** `PdvCentral.chave` nasce no ERP e vai para os aparelhos em `/api/pdv/dados`. Dela saem duas: uma assina os pedidos (a central confere) e outra cifra o conteúdo (a central nunca recebe).
- **O que circula** (`rede-dados.ts`): `p:<número>` é um pedido; `r:<número ou id>` é um pagamento. `pegar` reserva o pedido aberto no caixa por 5 minutos.
- **Quem recebe leva ao ERP:** o caixa envia o pedido do outro aparelho (mesma `pdvChave`, então não duplica) e depois o pagamento. O pedido continua em nome de quem vendeu, com a observação de quem enviou.
- **Sem a central**, cada aparelho trabalha sozinho, como antes.
- **Navegador:** Chrome e Edge pedem permissão de rede local uma vez por aparelho. O iPhone não deixa um site seguro falar com a rede local.
- **Gerar o .exe:** `central/gerar.sh`. O GitHub (`central.yml`) confere que o arquivo publicado é o do código e o instala num Windows de verdade.

## PDF pelo WhatsApp
- Celular: compartilhar nativo com o PDF anexado.
- Computador com a extensão "PDV no WhatsApp" 1.1+ (`extensao-whatsapp/`): o PDV entrega o PDF à extensão (`ponte.js`), que abre a conversa do cliente no WhatsApp Web, cola o PDF e põe a mensagem na legenda. O vendedor confere e envia.
- Sem a extensão: baixa o PDF e abre o WhatsApp Web com a mensagem (o arquivo é arrastado à mão).

### Troca da saída do item (18/12)
- Expedição › Itens pendentes: a etiqueta de saída virou seletor (Depósito / Entrega / Leva agora), com `pdv.expedicao.editar` (o admin passa).
- Detalhe do pedido no PDV: coluna Saída; o admin troca mesmo com o pedido faturado.
- Só troca o que não está em minuta ativa (o que já saiu se desfaz excluindo a minuta). Virar "Leva agora" num pedido faturado/recebido dá a saída na hora (minuta RETIRADA ENTREGUE), com confirmação na Expedição. `necessidadeEntrega` acompanha; o frete não muda.

### Encaminhar PDF pelo WhatsApp (extensão 1.2, 18/12)
- PDV → "Encaminhar PDF pelo WhatsApp" → WhatsApp Web abre na lista de contatos (Nova conversa) com faixa azul → a conversa escolhida recebe o PDF anexado com a mensagem na legenda → o vendedor envia.
- O PDV lê a versão no ping: 1.2+ encaminha (sem telefone); 1.1 segue abrindo a conversa do cliente do cadastro (senão colaria na conversa aberta).
- Painel da extensão (1.2.1): botão verde "PDF" em cada pedido dos Últimos pedidos → a aba do PDV gera o PDF (`pdfParaExtensao`, rota /api/pdv/extensao/pedido-print) → anexa na conversa aberta. A ponte roda em todas as páginas do ERP. Se a extensão falhar, o PDV mostra o motivo e baixa o PDF.
- Botões de WhatsApp no verde da marca (`shared/WhatsAppIcone` + `BOTAO_WHATSAPP`).
- Expedição: coluna Pedido no padrão da lista (PV em negrito, código do aparelho embaixo).
- 18/12: tipo de frete OBRIGATÓRIO (sem "Automático"; a tabela automática usa entrega→CIF só como prévia até escolher). Frete CIF exige endereço de entrega (rua, número, bairro, cidade, UF) — bloqueia Finalizar e Salvar orçamento. Consulta do cliente em abas (Títulos em aberto / Últimos pedidos).
- 18/12: endereços de entrega do cliente (`ClienteEndereco`, migração aditiva 20261218190000): cadastro do ERP › Endereços de entrega; no PDV, aba Transporte lista principal + extras para escolher, "Outro endereço" digita e pode "Guardar no cadastro" (dedupe por rua+número+cidade). Extensão 1.2.2: Buscar cliente no painel; legenda do PDF mantém as quebras de linha (cola como texto).


## Processo completo (19/12)
Substitui o que acima fala de "Itens pendentes", "Cargas", "Leva agora" e baixa no caixa.

**Pedido.** Saída por item só Retira ou Entrega (com Entrega, o endereço é obrigatório). Condição abre em "A combinar" (sem vencimento) para cliente cadastrado; a prazo fatura direto, à vista vai à fila do caixa. Vender nunca baixa estoque: o disponível é pátio menos vendido a entregar.

**Expedição** (`GET /api/pdv/expedicao`), quatro abas: Retiradas; Expedição e romaneio (`ROM-089`, sem ano); Entregas (por motorista, cargas encerradas, o que voltou); Ocorrências. Regras em `lib/pdv/expedir.ts`: o estoque baixa na retirada confirmada ou na saída do caminhão; venda com NF-e só sai com nota autorizada; o que volta só entra no saldo depois da conferência (bom ou perda).

**App de campo** (`/campo`, `components/campo`, `public/sw-campo.js`): um endereço, login por CPF, papel por permissão (`pdv.estoquista.inserir`, `pdv.motorista.inserir` + `Motorista.usuarioId`). Quem só tem essas permissões recebe `soCampo` na sessão e o middleware barra o resto do ERP. Sem internet, registros e fotos ficam no IndexedDB (`campo/fila.ts`) e seguem na ordem; a `chave` do `PdvEvento` impede repetir. Registro recusado fica marcado para a pessoa resolver.

**Registros.** `PdvEvento` (quem, quando, o quê), `PdvFoto` (ligada por `eventoChave`), `PdvRetorno`, `PdvCarga`, `PdvAcerto`.

**Alterar, cancelar, devolver.** Vendedor só os próprios, sem nota e sem entrega; depois, gerente (`pdv.gerente.editar`). Motivo obrigatório, com antes e depois. Entregue em parte muda só o que falta; entregue tudo, Devolução.

**Acerto** (Clientes › Em aberto): junta títulos sem vencimento do cliente numa cobrança, só do que foi entregue. **Receber do motorista** (Caixa): dinheiro contado, Pix conferido, diferença registrada.

**Fiscal › Corrigir**: cancela nas primeiras 24 h e se o material não saiu; senão, carta de correção ou devolução.

**Configuração**: chaves App do estoquista, App do motorista e Foto obrigatória; o computador sempre pode confirmar. Fora: emissão de MDF-e e preço por item.
