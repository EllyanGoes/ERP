# PRD — WhatsApp no ERP (Marketing › Canais, fase 2)

> Status: **rascunho para aprovação** (15/12/2026). Nada implementado.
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
2. O atendente **responde pelo ERP** (texto, foto, PDF), com a ficha do cliente/lead ao lado.
3. Da conversa sai **orçamento e pedido** com o cliente já preenchido, e o PDF volta para a
   conversa em um clique.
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

### Fase 2a — Caixa + lead automático (MVP)

1. **Conectar o número** (Configurações › WhatsApp, por empresa): cadastro do
   `phone_number_id`, WABA id, token permanente (System User) — **cifrado no cofre**, nunca
   exibido de volta; botão "Testar conexão".
2. **Webhook de entrada** `POST /api/webhooks/whatsapp-cloud`: valida
   `X-Hub-Signature-256` (app secret), idempotente por `message.id` da Meta, grava mensagem,
   baixa mídia para o Blob privado, atualiza status de entrega.
3. **Lead automático**: contato novo → cria Lead (nome do perfil, telefone, canal pelo ref,
   etapa inicial do funil, observação = 1ª mensagem). Telefone que já é Cliente → liga ao
   cliente e não cria lead duplicado. Mesmo telefone voltando → mesma conversa/lead.
4. **Caixa** (Marketing › Atendimento ou módulo próprio "WhatsApp"): lista de conversas
   (não lidas primeiro), filtro por status/atendente/canal, conversa estilo WhatsApp, envio de
   texto/foto/PDF, indicador da janela de 24h, respostas rápidas salvas.
5. **Ficha ao lado**: lead/cliente, canal de origem, pedidos recentes, títulos em aberto,
   botão "Converter em cliente".
6. **Atribuição de atendente**: "assumir conversa", transferir, fila "sem dono". Notificação
   in-app (Notificacao) para conversa nova/sem resposta.
7. **Métricas na tela de Canais**: coluna **Conversas** por canal; funil
   cliques → conversas → leads → ganhos.

### Fase 2b — Pedido pela conversa

1. Botão **"Orçamento"** na conversa abre o pedido (fluxo atual de PedidoVenda) com cliente
   preenchido; se é lead sem cliente, cria o cliente pelo fluxo de conversão.
2. **Enviar PDF** do orçamento/pedido na conversa (documento) + link de confirmação.
3. Lead → **GANHO** quando o pedido é confirmado (ligado por `pedidoVendaId`, já existe).
4. Catálogo rápido: buscar produto e mandar preço/foto na conversa.

### Fase 2c — Templates e pós-venda

1. **Templates aprovados** (Meta) para falar fora da janela de 24h: retomar orçamento,
   aviso de entrega/minuta saindo, 2ª via de boleto/PIX, lembrete de vencimento.
2. Disparo a partir dos processos (entrega, CR) com opt-in do cliente.
3. Relatório de tempo de resposta e SLA por atendente.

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
| Coexistência indisponível para o número | Atender 100% pelo ERP (desktop + app mobile do ERP); avisar o time antes da migração. |
| Bloqueio/qualidade do número pela Meta | Não fazer disparo em massa; templates só com opt-in; monitorar quality rating. |
| Verificação de empresa na Meta demora | Começar o cadastro do Business Manager antes do desenvolvimento. |
| Webhook fora do ar perde mensagem | Meta reenvia por até 7 dias; idempotência por `metaId`; alerta se não chega nada em X horas no horário comercial. |
| Custos de templates crescerem | Fase 2c só com relatório de custo por categoria e teto mensal. |

## 13. Ordem sugerida

1. Dono responde a seção 11 e cria/confirma o Business Manager (em paralelo).
2. Fase 2a (caixa + lead automático) — entrega o principal: **lead com canal sem digitar**.
3. Fase 2b (pedido pela conversa).
4. Fase 2c (templates/pós-venda), depois de confirmar custos.
