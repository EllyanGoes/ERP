# PRD — WhatsApp no ERP (Marketing › Canais, fase 2)

> Status: **rascunho para aprovação** (15/12/2026). Nada implementado.
> Revisão 15/12: fase 2a passou a ser **somente leitura** (decisão do dono) — sem custo por mensagem.
> Fase 1 (feita): página de links por empresa, canais com link rastreado, `(ref: CÓDIGO)` na
> mensagem, lead com canal preenchido ao **colar** a mensagem (ponte manual).
> Princípio central: **a conversa do cliente é o começo do pedido**. O WhatsApp de vendas
> passa a chegar no ERP, o lead nasce sozinho com o canal de origem, e o orçamento/pedido sai
> da própria conversa, sem redigitar.

## 1. Contexto e objetivo

Hoje o cliente chega pelo link (Instagram, Google, QR…) e cai no WhatsApp Vendas do celular.
O ERP sabe **quantas pessoas clicaram** por canal, mas não **quem** mandou mensagem, nem se
comprou. Ligar as duas pontas depende do atendente colar a mensagem no Novo lead.

Problemas que isso deixa:

- **Atribuição incompleta**: lead só tem canal se o atendente lembrar de cadastrar.
- **Cliques sem conversa somem**: não dá para medir clique → mensagem → orçamento → pedido.
- **Atendimento no celular de alguém**: histórico preso num aparelho, sem visão do gestor, sem
  divisão entre atendentes, sem tempo de resposta.
- **Pedido redigitado**: o que o cliente pediu na conversa é digitado de novo no PDV/pedido.

**Objetivo:** o WhatsApp Vendas de cada empresa vira uma **caixa de atendimento dentro do
ERP**, com quatro propriedades:

1. Toda conversa nova cria/atualiza um **lead automaticamente**, com canal (pelo `ref`),
   telefone e nome do perfil — sem ação do atendente.
2. O atendente **vê a conversa no ERP** (somente leitura) com a ficha do cliente/lead ao lado e continua **respondendo pelo celular**.
3. Da conversa sai **orçamento e pedido** com o cliente já preenchido, e o link do PDF volta
   para a conversa abrindo o WhatsApp do atendente com a mensagem pronta.
4. O gestor vê **funil completo por canal**: cliques → conversas → leads → orçamentos →
   pedidos → R$.

**Fora do objetivo (v1):** chatbot/IA respondendo sozinho; disparo em massa de marketing;
múltiplos números por empresa; Instagram Direct/Messenger (podem entrar na mesma caixa
depois); ligações de voz.

## 2. Decisões já tomadas (dono, 15/12)

| Decisão | Consequência |
|---|---|
| Página de links **por empresa** | Caixa de WhatsApp também é por empresa (empresa ativa no topo). |
| **Um número só** por empresa (WhatsApp Vendas) | Sem roteamento entre números; filas por atendente dentro do mesmo número. |
| **Sem intermediário** (sem Z-API/Evolution/BSP) | Integração direta com a **API oficial da Meta (WhatsApp Cloud API)**. |
| Cliente vai **direto ao WhatsApp** (sem formulário antes) | Captura do lead acontece na primeira mensagem recebida. |
| **ERP só lê** (15/12); atendente responde pelo app | Sem custo por mensagem; requer coexistência; envio de orçamento via `wa.me` + link do PDF. |

## 3. Personas e usos

| Persona | O que precisa |
|---|---|
| Atendente / vendedor | Caixa com as conversas, responder rápido, ver quem é o cliente (histórico de pedidos, saldo, títulos em aberto), gerar orçamento/pedido sem sair da conversa. |
| Gestor comercial | Conversas sem resposta, tempo de primeira resposta, distribuição entre atendentes, conversão por canal e por atendente. |
| Dono / marketing | Quanto cada canal traz em **pedido e R$**, não só clique. |
| Financeiro | Mandar 2ª via de boleto/PIX e lembrete de vencimento pela mesma conversa (fase 2c). |

## 4. Conceitos

- **Número (WaNumero)**: o WhatsApp Vendas da empresa conectado à Cloud API
  (`phone_number_id`, WABA, token). Um por empresa.
- **Contato (WaContato)**: um telefone (E.164) que já falou com o número. Liga a **Lead** e/ou
  **Cliente** (o mesmo telefone pode virar cliente depois).
- **Conversa (WaConversa)**: o fio com um contato. Tem **status** (aberta, aguardando cliente,
  resolvida), **atendente responsável** e a **janela de 24h** (Meta só deixa mandar mensagem
  livre até 24h depois da última mensagem do cliente; fora dela, só **template aprovado**).
- **Mensagem (WaMensagem)**: entrada ou saída, tipo (texto, imagem, documento, áudio,
  localização, botão), status de entrega (enviada, entregue, lida, falhou), mídia guardada no
  Blob privado.
- **Atribuição**: a primeira mensagem com `(ref: CÓDIGO)` define o **canal** do lead; sem ref
  = canal WhatsApp (chamou direto). Conversa reaberta depois não troca o canal original
  (primeiro toque), mas registra o novo ref no histórico.

## 5. Escopo por fases

### Fase 2a — Espelho somente leitura + lead automático (MVP, **decisão do dono 15/12**)

> O ERP **só lê**. O atendente continua respondendo pelo **app WhatsApp Business no celular**
> (ou WhatsApp Web ligado a ele). Assim não há cobrança por mensagem (o ERP não envia nada pela
> API; receber é grátis) e não há risco de banimento (caminho oficial). Requer **coexistência**
> (app Business + Cloud API no mesmo número).

1. **Conectar o número** (Configurações › WhatsApp, por empresa) pelo cadastro incorporado da
   Meta: no app WhatsApp Business do celular de vendas, ler o QR code da coexistência. Token da
   Meta **cifrado no cofre**; botão "Testar conexão"; alerta se a conexão cair.
2. **Webhook** `POST /api/webhooks/whatsapp-cloud`: valida `X-Hub-Signature-256`, idempotente
   por `message.id`; recebe **mensagens do cliente** e os **ecos das mensagens enviadas pelo
   app** (o que o atendente respondeu no celular), grava e baixa mídia para o Blob privado.
   Histórico de até 6 meses importado na conexão.
3. **Lead automático**: contato novo → cria Lead (nome do perfil, telefone, canal pelo `ref`,
   etapa inicial, observação = 1ª mensagem). Telefone que já é Cliente → liga ao cliente, sem
   lead duplicado. Mesmo telefone voltando → mesma conversa/lead.
4. **Conversas (somente leitura)**: lista e conversa estilo WhatsApp Web dentro do ERP, sem
   caixa de resposta. Botão **"Responder no WhatsApp"** abre `wa.me/<cliente>` (Web/app).
   Ficha ao lado: lead/cliente, canal de origem, pedidos recentes, títulos em aberto,
   "Converter em cliente".
5. **Métricas**: coluna **Conversas** por canal na tela de Canais; funil
   cliques → conversas → leads → orçamentos → pedidos → R$; **tempo de primeira resposta**
   (calculado pelos ecos do app).
6. **Orçamento pela conversa (sem API)**: na conversa/lead, "Gerar orçamento" abre o pedido
   com o cliente preenchido; **"Enviar pelo WhatsApp"** abre `wa.me/<cliente>?text=...` com a
   mensagem pronta e o **link seguro do PDF** (token público revogável, padrão `/externo`). O
   atendente só aperta enviar no próprio WhatsApp. (O link `wa.me` não anexa arquivo — por isso
   o PDF vai por link.) Lead → GANHO quando o pedido é confirmado.

### Fase 2b — Responder pelo ERP (opcional, só se o dono quiser)

Caixa de resposta no ERP (texto/foto/PDF, respostas rápidas, assumir/transferir conversa).
**Cada resposta enviada pelo ERP é cobrada pela Meta** (seção 7). Só entra se o ganho
(atendimento centralizado, vários atendentes no mesmo número sem compartilhar celular)
compensar o custo.

### Fase 2c — Templates e pós-venda (opcional)

Templates aprovados para falar fora da janela de 24h (retomar orçamento, aviso de entrega,
2ª via de boleto/PIX), com opt-in e teto de custo mensal.

## 6. Modelo de dados (proposta)

```
WaNumero     id, empresaId (único), phoneNumberId, wabaId, numeroExibicao, tokenCifrado,
             ativo, conectadoEm, criadoPor
WaContato    id, empresaId, telefone (E.164), nomePerfil, leadId?, clienteId?,
             optInMarketing (bool + data), createdAt     @@unique([empresaId, telefone])
WaConversa   id, empresaId, contatoId, status (ABERTA|AGUARDANDO|RESOLVIDA),
             atendenteId?, canalOrigemId? (LinkCanal), ultimaMensagemEm, ultimaDoClienteEm
             (janela 24h), naoLidas, createdAt
WaMensagem   id, conversaId, metaId (único, idempotência), direcao (IN|OUT), tipo, texto?,
             midiaPath? (Blob privado), midiaMime?, status (ENVIADA|ENTREGUE|LIDA|FALHOU),
             erro?, enviadaPor?, createdAt
WaRespostaRapida  id, empresaId, atalho, texto
```

- `Lead.linkCanalId` (fase 1) continua sendo a atribuição; `WaConversa.canalOrigemId` guarda
  o ref da conversa.
- Tudo com `empresaId` e no escopo automático; RLS ligado nas tabelas novas (padrão do
  projeto, API pública fechada).
- Migrations idempotentes, sem `db push` em prod.

## 7. Integração com a Meta

- **Conta**: Meta Business Manager da empresa → app no developers.facebook.com → produto
  WhatsApp → número de vendas registrado → **System User** com token permanente.
  Quem é o dono do Business Manager precisa ser definido (seção 11).
- **Webhook**: assinatura `messages` (mensagens e status); URL única do ERP; verificação
  `hub.verify_token`; validação de assinatura obrigatória (fail-closed, como os outros
  webhooks).
- **Envio**: `POST graph.facebook.com/<versão>/<phone_number_id>/messages` (o `lib/whatsapp.ts`
  já tem o caminho `meta`; a caixa usa a configuração **por empresa**, não a global usada hoje
  nas aprovações de compra).
- **Mídia**: entrada vem como `media_id` → baixar com o token → Blob privado (`uploadBlob`),
  servida pelo proxy `/api/arquivos`. Limite e tipos conforme a Meta.
- **Janela de 24h**: fora dela a caixa bloqueia texto livre e oferece templates.
- **Coexistência (app no celular + API no mesmo número)** — **a confirmar para o Brasil e
  para o número de vendas**. Se disponível: o time pode continuar usando o app no celular e
  as mensagens aparecem no ERP também (histórico de até 6 meses pode ser sincronizado). Se
  não: o número sai do app e passa a ser atendido só pelo ERP (e pelo app mobile do ERP).
- **Custo (atualizado 15/12)** — a Meta cobra a **empresa** (cartão no Business Manager), **por
  mensagem entregue**, por categoria e país. Desde **1º/10/2026** as respostas dentro da janela
  de 24h (antes grátis) **também são cobradas**, a preço de utilidade (Brasil ≈ US$ 0,007–0,008
  por mensagem, ≈ R$ 0,04 — confirmar na tabela oficial em BRL). Mensagens do cliente são
  grátis. Exceção: janela aberta por **anúncio Clicar-para-WhatsApp** é gratuita. Templates
  fora da janela: utilidade ≈ R$ 0,04, marketing ≈ R$ 0,35.
  Estimativa: 30 conversas/dia × 8 respostas ≈ R$ 10/dia ≈ R$ 200–250/mês.
  Com **coexistência**, respostas enviadas pelo **app** no celular continuam grátis; só as
  enviadas pelo ERP são cobradas. A caixa deve mostrar o **custo estimado do mês** e
  incentivar resposta única em vez de várias mensagens curtas.

## 8. Permissões

- Recurso novo em `modules.ts`: **Atendimento WhatsApp** (ver/responder) e **Configurar
  WhatsApp** (conectar número, templates). Gestor vê todas as conversas da empresa; atendente
  vê as suas + fila sem dono (configurável).
- Tela entra em `lib/nav-menu.ts` (aparece no ⌘K).

## 9. LGPD e segurança

- Token da Meta só cifrado (padrão do cofre do módulo E-mail/Processos).
- Mídia em Blob **privado**; nada público.
- Contato pode pedir para **parar de receber** (opt-out) — bloqueia templates de marketing.
- Retenção: definir prazo (proposta: conversas resolvidas há > 24 meses viram resumo).
- Webhook nunca confia no payload sem assinatura válida.

## 10. Métricas de sucesso

- ≥ 90% dos leads com **canal preenchido automaticamente** (hoje depende do atendente).
- Tempo de primeira resposta medido e visível; meta definida pelo gestor.
- Funil por canal até **R$ em pedidos** na tela de Canais.
- Zero orçamento redigitado para pedidos que nasceram no WhatsApp (fase 2b).

## 11. Perguntas em aberto (para o dono)

1. O WhatsApp Vendas (96) 99110-1397 está hoje no **app WhatsApp Business** ou no WhatsApp
   comum? (Coexistência só vale para número que já está no app Business.)
2. **Quantos atendentes** vão usar a caixa, e quem são? Cada um com usuário no ERP?
3. O time quer **continuar respondendo pelo celular** também (coexistência), ou pode passar a
   atender só pelo ERP?
4. Quem será o **dono do Meta Business Manager** da Cerâmica (pessoa/e-mail administrador) e
   a empresa já tem a verificação de empresa feita na Meta?
5. Começar só pela **Cerâmica** e depois replicar para as outras empresas?
6. Horário de atendimento: mensagem automática fora do horário?

## 12. Riscos

| Risco | Mitigação |
|---|---|
| App precisa ser aberto a cada ~14 dias na coexistência (a confirmar) | Uso diário do celular de vendas já cobre; alerta no ERP se a conexão cair. |
| Coexistência indisponível para o número | Atender 100% pelo ERP (desktop + app mobile do ERP); avisar o time antes da migração. |
| Bloqueio/qualidade do número pela Meta | Não fazer disparo em massa; templates só com opt-in; monitorar quality rating. |
| Verificação de empresa na Meta demora | Começar o cadastro do Business Manager antes do desenvolvimento. |
| Webhook fora do ar perde mensagem | Meta reenvia por até 7 dias; idempotência por `metaId`; alerta se não chega nada em X horas no horário comercial. |
| Custos de templates crescerem | Fase 2c só com relatório de custo por categoria e teto mensal. |

## 13. Ordem sugerida

1. Dono responde a seção 11 e cria/confirma o Business Manager (em paralelo).
2. Fase 2a (espelho somente leitura + lead automático + orçamento via `wa.me`) — entrega o
   principal: **lead com canal sem digitar, custo zero**.
3. Fase 2b (responder pelo ERP) e 2c (templates) só se o dono decidir, depois de medir custos.
