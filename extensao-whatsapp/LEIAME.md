# PDV no WhatsApp (extensão do Chrome)

Painel ao lado do WhatsApp Web. Ao abrir uma conversa, ele mostra:

- quem é o cliente no ERP (pelo telefone; sem telefone, pelo nome);
- os últimos pedidos e o que está em aberto no financeiro;
- o botão **Fazer pedido** que abre o PDV (`/balcao`) já com o contato. Lá dá para fazer o pedido, salvar orçamento ou cadastrar o cliente com nome e celular preenchidos.

No PDV, **Encaminhar PDF pelo WhatsApp** usa a extensão (versão 1.2+): ela abre o WhatsApp Web na lista de contatos (Nova conversa) com uma faixa azul no topo. A conversa que o vendedor abrir recebe o PDF do pedido anexado, com a mensagem na legenda; ele confere e envia. Se a conversa certa já estiver aberta, use "Anexar nesta conversa" na faixa; "Cancelar" desiste. Na versão 1.1 o PDF ia direto para a conversa do cliente do cadastro. Sem a extensão, o PDF é baixado e o WhatsApp abre só com a mensagem (o arquivo é arrastado à mão).

No **painel** da extensão, cada pedido da lista "Últimos pedidos" tem o botão verde **PDF**: a aba do PDV gera o PDF (abre uma em segundo plano se não houver) e ele entra anexado na conversa aberta, com a mensagem na legenda.

A extensão **lê** a conversa aberta e só **anexa** o PDF quando o PDV pede (para isso abre a lista "Nova conversa"). Não envia mensagens e não lê outras conversas.

Ela usa o login do ERP no mesmo Chrome e a empresa que estiver ativa nele. O computador precisa estar preparado como aparelho do PDV para o botão Fazer pedido funcionar.

## Instalar (carregada à mão, em cada computador)

1. No PDV, aba **WhatsApp** → **Extensão do WhatsApp Web** → **Baixar extensão**. Descompacte num lugar fixo (ex.: `Documentos/pdv-whatsapp`). Não apague nem mova a pasta depois: o Chrome lê dela.
2. No Chrome, abra `chrome://extensions`.
3. Ligue **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** e escolha a pasta.
5. Fixe a extensão na barra (ícone de quebra-cabeça → alfinete em "PDV no WhatsApp").
6. Entre no ERP (https://erp-ruby-sigma.vercel.app) nesse Chrome e abra o WhatsApp Web.
7. Clique no ícone da extensão: o painel abre ao lado.

## Atualizar (toda vez que o WhatsApp Web mudar)

**Toda vez que houver uma mudança no WhatsApp Web, a extensão precisa ser atualizada.** O sinal é o painel parar de mostrar o nome ou o telefone da conversa aberta.

1. Ajuste `seletores.js`. É o único arquivo que lê a página do WhatsApp.
2. Suba a `version` no `manifest.json` (ex.: 1.0.0 → 1.0.1).
3. Publique o ERP: o build empacota esta pasta (`scripts/zip-extensao.mjs`) no download da aba WhatsApp.
4. Em cada computador: baixe de novo pela aba WhatsApp do PDV, substitua os arquivos da pasta e clique no botão de recarregar da extensão em `chrome://extensions`.

A mesma recarga vale para qualquer outra mudança na extensão.

## Arquivos

| Arquivo | O que faz |
|---|---|
| `seletores.js` | Lê nome e telefone da conversa aberta e acha a caixa de mensagem e a legenda do anexo. **O que muda quando o WhatsApp muda.** |
| `whatsapp.js` | Avisa o painel quando a conversa aberta muda e anexa o PDF que veio do PDV. |
| `painel.html/.js/.css` | O painel lateral. Consulta `POST /api/pdv/extensao/contato` no ERP. |
| `background.js` | Liga o WhatsApp, o painel e a aba do PDV. |
| `ponte.js` | Roda na aba do PDV e entrega o contato à página (`pdv-ext-pedido`). |
| `config.js` | Endereços do ERP (Produção e Local para teste). |

## Limites conhecidos

- Contato salvo no celular e que o WhatsApp identifica só por um código interno (sem o número na página): o painel pede para digitar o telefone, ou busca pelo nome.
- Orçamentos do PDV ficam no aparelho, por isso o painel não lista orçamentos, só pedidos.

No painel, **Buscar cliente** (nome, CPF/CNPJ ou telefone) lista os cadastros: escolha um para ver os pedidos e abrir o pedido no PDV. Cliente novo: "Fazer pedido" abre o PDV com o nome e o telefone da conversa para cadastrar.
