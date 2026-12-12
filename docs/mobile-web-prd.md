# PRD — Layout mobile (web) do ERP

> Estado atual: o ERP é **desktop-first**. O shell (`src/app/(erp)/layout.tsx`) usa
> `Sidebar` em dois níveis (`src/components/layout/Sidebar.tsx` — strip de 64px +
> flyout redimensionável de 160–400px), `TabBar` com abas estilo navegador
> (`src/components/layout/TabBar.tsx`), `EmpresaSelector` e `CommandPalette`. Não há
> infraestrutura mobile: nenhum `useIsMobile`/`useMediaQuery`, só ~23 usos de
> breakpoints `sm:/md:` em todo o app, e as listagens (`src/components/shared/DataTable.tsx`,
> `src/components/ui/table.tsx`) apenas rolam lateralmente (`overflow-x-auto`), sem
> colapso de colunas nem modo cards. `CreateDrawer`/`Sheet`
> (`src/components/shared/CreateDrawer.tsx`) têm larguras fixas (`max-w-xl/3xl/5xl`),
> inviáveis em ~375px. Em telas de celular o app hoje é praticamente inutilizável.

Este documento descreve a **primeira versão** de uma experiência mobile **pela web**
(sem app nativo), usando o **ClickUp como referência** de UX (navegação por bottom tab
bar, listas em cards, ações curtas e tocáveis).

## Andamento
- **M0 — feito.** Shell `/m` (`src/app/m/layout.tsx`, `src/components/mobile/*`):
  barra inferior com 4 abas (**Início · Aprovações · Buscar · Mais**; "Campo" entra
  com a M4), topo com `EmpresaSelector`, `useIsMobile` (`src/lib/use-is-mobile.ts`),
  middleware leva `/`, `/inicio` e `/aprovacoes` para o app no celular, com escape
  hatch pelo cookie `erp_ui=desktop` ("Usar a versão completa"; o botão "Voltar ao
  app" da versão completa apaga). PWA: `src/app/manifest.ts`, `public/icons/*`,
  `public/sw.js` (só aviso de offline nas navegações, sem cache de dados).
- **M1 — feito.** `/m/aprovacoes`: as 4 filas do desktop (compras, exclusões,
  desligamentos, requisições de vaga) em cards, decisão por folha inferior com
  confirmação, aba Respondidas; `/m/aprovacoes/[id]`: resumo da compra, propostas
  comparadas e itens do fornecedor indicado. APIs reaproveitadas; só foi
  acrescentado `GET /api/aprovacoes/[id]` (mesma consulta da lista, em
  `src/lib/aprovacoes-include.ts`).
- **PCM (adiantado da M4) — feito.** Aba PCM na barra inferior (lugar de "Campo"):
  `/m/pcm` atalhos + painel da manutenção (`GET /api/pcm/painel`: máquinas paradas,
  SS, OS atrasadas/emergência/a validar, backlog, aderência, % corretiva, custo, OS
  urgentes); `/m/pcm/os` Minhas/Todas abertas com busca, tocar abre a página de
  execução `/os/<link>` (`POST /api/pcm/os/[id]/link`) já identificada (`?eu=` com o
  colaborador do usuário); `/m/pcm/ss` fila de triagem (PCM) ou minhas SS;
  `/m/pcm/ss/nova` abrir SS (qualquer usuário). Triagem e criação de OS seguem no
  desktop.
- **Foto na SS e QR pela câmera — feito.** Em `/m/pcm/ss/nova`: até 5 fotos
  (câmera ou galeria), comprimidas no aparelho (`src/lib/imagem.ts`, lado maior
  1600 px, JPEG) e enviadas depois de criada a SS (`POST
  /api/pcm/solicitacoes/[id]/anexos`, tabela `ManutSolicitacaoAnexo`, blob privado
  `manutencao/ss/…`). Na triagem (converter/anexar) as fotos viram anexos da OS com a
  mesma URL; apagar o anexo da OS só remove o blob se nada mais o usa. Leitor de QR
  (`components/mobile/LeitorQR.tsx`: BarcodeDetector nativo ou jsQR; sem câmera, lê
  de uma foto da etiqueta) → `GET /api/pcm/ativos/por-qr?token=` preenche o
  equipamento. Atalho "Ler QR do equipamento" em `/m/pcm` (`?qr=1`). Fotos aparecem
  na lista de SS do app e na triagem do desktop. Pendente: foto pela página pública
  do QR (`/ativo/<token>`, sem login).
- **Push — feito.** Web Push com chaves VAPID (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `VAPID_SUBJECT`; sem elas fica desligado). Tabela `PushInscricao` (uma por
  aparelho); `notificarUsuario` (todo aviso do sino) também envia push
  (`src/lib/push.ts`, com teto de 6 s), apaga inscrição expirada (404/410) e leva o
  toque para a tela do app (`linkNoApp`). APIs `/api/push/inscricao` (GET chave,
  POST, DELETE) e `/api/push/teste`. Ativar/testar/desativar em Mais → Notificações;
  convite no Início; sair da conta desinscreve o aparelho. iPhone: só com o app na
  Tela de Início (iOS 16.4+).
- **M2 (painéis) — feito.** Cartões "Financeiro" e "Faturamento" no Início (por
  permissão). `/m/financeiro` (módulo financeiro): saldo das contas (sem a
  transitória de compensação), a receber / a pagar em aberto — vencido, hoje, 7 e 30
  dias —, previsão de entradas × saídas dos próximos 14 dias e a lista de atrasados /
  vencendo hoje. Fonte nova e leve: `GET /api/financeiro/resumo` (só títulos em
  aberto, "hoje" em São Paulo). `/m/faturamento` (módulo comercial): mês com
  navegação, total, variação vs. o mesmo intervalo do mês anterior, pedidos, ticket
  médio, barras por dia e maiores clientes — mesma fonte/critério do relatório do
  desktop (`/api/comercial/relatorios/faturamento`). Gráficos em
  `components/mobile/Graficos.tsx` (recharts; série 1 azul, 2 laranja, legenda com
  totais, tooltip no toque).
- **"Minhas OS" como app do mecânico — feito.** Decisão: mecânico não precisa de
  login; o link pessoal (`/minhas-os/<token>`, HMAC do colaborador) vira o app dele.
  (1) Instalável: manifest por link (`/minhas-os/<token>/manifest.webmanifest`,
  start_url = o link, ícone laranja "OS", escopo `/` para as OS abrirem dentro do
  app) + faixa "Coloque na tela do celular" (Android: botão Instalar; iPhone: passo a
  passo do Safari). (2) Push do colaborador: `PushInscricao` ganhou `colaboradorId`
  (`usuarioId` ficou opcional), API pública `/api/publico/minhas-os/<token>/push`
  (GET chave, POST inscrição, POST ?teste=1, DELETE), service worker no escopo
  `/minhas-os/`. Aviso quando a OS passa a ser dele (responsável ou executante) ao
  criar OS, converter SS ou editar a OS — só para quem entrou agora; emergência com
  destaque; toque abre a OS já identificado (`lib/manutencao/aviso-executante.ts`).
  Preventivas geradas em lote não avisam (aparecem no Minhas OS). (3) "Pedir serviço" e
  "Ler QR da máquina" no Minhas OS (`/minhas-os/<token>/nova-ss`): mesmo formulário
  do app (`components/manutencao/FormNovaSS.tsx`), APIs públicas do link (ativos das
  empresas do colaborador, `?qr=`, SS com origem `MECANICO` — 20/dia —, fotos nas 2 h
  seguintes).
- **App do mecânico completo — feito.** `minhas-os/[token]/layout.tsx` valida o link
  uma vez. Sem barra de abas (decisão do usuário): a lista de OS é a tela principal e
  o cabeçalho dela traz os ícones **Ler QR** e **Pedir serviço** (canto superior
  direito) e a inicial do mecânico, que abre **Eu** (avisos liga/desliga/teste,
  instalar, sair deste celular). "Minhas SS" saiu: acompanhar SS só faz sentido para
  quem não é executante da manutenção (esses usam `/m/pcm/ss`).
  A OS abre dentro do app em `/minhas-os/<token>/os/<link>` (mesma tela pública
  `OSPublica`, com voltar); o push aponta para essa rota; o link antigo `/os/<link>`
  continua valendo. Lista atualiza a cada 60 s e ao voltar para o app. Sem internet:
  o service worker (escopo `/minhas-os/`) guarda as telas abertas (rede primeiro,
  cache se cair) e os arquivos estáticos; aparece a faixa "Sem internet — mostrando o
  que carregou por último"; registrar algo ainda precisa de sinal. Manifest tem
  atalhos (Pedir serviço, Ler QR).
- **M3 — Consultas — feito.** Telas de leitura, server components que leem o banco
  com o mesmo `prisma` com escopo de empresa (regras em `lib/mobile-consulta.ts`,
  peças em `components/mobile/Consulta.tsx`):
  `/m/produtos/<id>` (saldo próprio por local, mínimo/ponto de reposição com alerta,
  preço; custo só para compras/estoque; últimas movimentações),
  `/m/clientes/<id>` (só clientes do escopo; ligar/WhatsApp/e-mail/mapa, em aberto e
  vencido, títulos, últimos pedidos), `/m/pedidos` (lista com busca e filtro, via
  `/api/pedidos-venda`) e `/m/pedidos/<id>` (situação nas 3 dimensões, itens, entregas,
  recebimento), `/m/estoque` (busca por código/descrição/código de barras, "abaixo do
  mínimo", filtro de local — `GET /api/m/estoque`). Acesso: produto = estoque,
  comercial, compras, PCP ou cadastros; estoque = estoque, comercial, compras ou PCP;
  cliente = comercial, financeiro ou cadastros; pedido = comercial. O Buscar abre
  produto, cliente e pedido de venda no app (os demais registros, na versão completa);
  cartões Pedidos e Estoque no Início.
- **M4 — Entregas — feito.** `/m/entregas` (comercial): roteiro do dia por motorista
  na ordem das paradas, retiradas no balcão à parte, atrasadas no topo (abertas com
  data anterior a hoje), progresso do dia, filtro por motorista, ligar/WhatsApp/rota
  no mapa, itens e observação da minuta. Ações "Saiu p/ entrega" e "Entregue" (com
  confirmação) via `PATCH /api/comercial/minutas/<id>` — mesma regra do desktop
  (baixa de estoque na saída, conclusão do pedido na entrega); erro do servidor (ex.:
  saldo insuficiente) aparece na folha e orienta abrir a minuta na versão completa.
  Montar/arrastar o roteiro e agendar minutas sem data continuam na Agenda do desktop.
- **M4 — avaliado e fora do celular (por ora):** documento de entrada/conferência é
  fiscal-financeiro (NF, duplicatas, natureza, rateio) — fica no desktop; PDV/balcão
  idem (caixa). Candidato futuro: "Compras a receber" só leitura para o almoxarife.
- **PIN no app do mecânico — feito.** O link vira convite; no 1º acesso o mecânico cria
  um PIN de 4 a 6 números (sem sequência/todos iguais; bcrypt em
  `Colaborador.minhasOsPinHash`) e o celular fica conectado: cookie httpOnly
  `mos_<colaborador>` com segredo aleatório, banco guarda só o hash
  (`MinhasOsAparelho`; validade de 90 dias renovada no uso). O layout de
  `/minhas-os/<token>` mostra só a tela do PIN sem celular conectado; cada tela e as
  APIs públicas do mecânico (`colaboradorDoLink`) também exigem o celular. 5 PINs
  errados travam 15 min e avisam o PCM (sino + push). Link versionado
  (`minhasOsLinkVersao`: v0 mantém o formato antigo, então os links já enviados
  continuam valendo). PCM, em Backlog por executante › **Acesso**: celulares conectados
  (desconectar), liberar bloqueio, zerar PIN, gerar link novo (antigo para de valer,
  desconecta todos e apaga os avisos). Mecânico: "Sair deste celular" na aba Eu (limpa
  também a cópia offline). Avisos (push) ficam ligados ao celular (`PushInscricao.aparelhoId`).
  Fora do escopo: o link avulso da OS (`/os/<link>`, enviado por WhatsApp) segue sem PIN.

## Objetivo
Entregar uma experiência mobile **web** (PWA-ready) com **shell próprio** — navegação
repensada para o toque — que cobre um **subconjunto curado de workflows de alto valor**,
**reutilizando as APIs (`/api/...`) e a lógica de domínio (`src/lib/...`) já existentes**.
O mobile **complementa** o desktop: não tenta reproduzir telas densas (lançamentos
contábeis, PDV completo, cadastros longos), que continuam canônicas no desktop.

## Princípios
- **Shell dedicado, domínio compartilhado**: UI e navegação mobile são próprias, mas
  **zero duplicação de regra de negócio** — todo dado vem dos mesmos endpoints e libs.
- **Mobile = subset curado**: só o que faz sentido no celular. Telas fora do escopo
  redirecionam ou avisam ("abra no desktop"), nunca quebram.
- **Toque primeiro**: alvos ≥44px, bottom nav alcançável com o polegar, ações por
  gesto/swipe onde couber.
- **Leitura > digitação**: priorizar consulta, decisão e ações curtas (aprovar, conferir,
  marcar entrega) em vez de formulários longos.
- **Multiempresa preservado**: `EmpresaSelector` e o escopo de grupo (cookie `erp_escopo`)
  precisam existir no shell mobile (ver [[escopo-cross-empresa]] e [[multiempresa-projeto]]).
- **Sessão e permissões idênticas**: mesmo `session-context` e `canAccess(moduleId)`; o
  mobile só expõe os módulos a que o usuário tem acesso.

---

## Arquitetura proposta

### Roteamento
Novo prefixo **`/m`** com `src/app/m/layout.tsx` próprio (bottom tab bar + topbar enxuta),
separado do shell desktop em `src/app/(erp)/layout.tsx`.
- **Recomendação**: prefixo `/m` (URLs e shell explicitamente separados; não há risco de
  vazar o `Sidebar`/`TabBar` desktop para o mobile).
- **Alternativa documentada**: route group `(mobile)` com layout escolhido condicionalmente.
  Preterida por acoplar as duas árvores de shell na mesma URL.

### Detecção e entrada
`middleware.ts` detecta user-agent mobile e **sugere/redireciona** para `/m`, com um cookie
de "preferir desktop" como **escape hatch** (mesmo espírito do toggle de escopo). Login e
auth são reaproveitados sem alteração.

### Infra nova mínima
- **Hook `useIsMobile()`** (novo, em `src/hooks`) baseado em
  `matchMedia("(max-width: 767px)")`, para componentes de conteúdo compartilhados
  alternarem tabela↔cards.
- **Bottom tab bar** fixa (novo componente) com 4–5 destinos derivados dos fluxos
  prioritários: **Início/Dashboard · Aprovações · Buscar · Entregas/Campo · Mais**.
- **"Mais"** abre um `Sheet` com o restante dos módulos permitidos, reusando
  `route-registry.ts` e `canAccess` (`src/lib/modules.ts`).
- **Buscar** = `CommandPalette` em tela cheia, reusando `route-registry` e
  `src/components/ui/command.tsx`.
- **Sheets/Drawers fullscreen** em mobile: ajustar `src/components/ui/sheet.tsx` e
  `CreateDrawer` para `w-full` abaixo de `md`.
- **Sem `TabBar` desktop** no mobile; navegação por pilha/voltar.

### Conteúdo compartilhado responsivo
Onde for barato, telas de conteúdo (detalhe de pedido, cliente, produto) são reaproveitadas
com `useIsMobile` + breakpoints. Listagens densas ganham um **modo cards** (novo componente,
ex.: `MobileList`/`CardList`) em vez do `DataTable`.

---

## Fases (fatias finas, valor cedo)

### M0 — Fundação do shell
`src/app/m/layout.tsx`, bottom tab bar, topbar com `EmpresaSelector`, hook `useIsMobile`,
middleware de entrada + escape hatch, e a aba "Mais" listando os módulos permitidos. Sem
telas de negócio ainda além do esqueleto navegável.

### M1 — Aprovações  *(primeira entrega de valor)*
Lista "Minhas Aprovações" + detalhe da cotação/pedido com ações **Aprovar/Reprovar**
tocáveis. Complementa o canal Telegram já existente (ver [[aprovacao-compras-na-cotacao]]):
o usuário abre o detalhe completo e decide pelo celular.

### M2 — Dashboards / Relatórios
Dashboard inicial + fluxo de caixa e indicadores em cards/charts (`recharts` já é usado),
somente leitura.

### M3 — Consultas
Busca e detalhe de **produto, cliente, pedido e posição de estoque** — leitura em campo.

### M4 — Operação de campo
Agenda de entregas, conferências/doc. de entrada e PDV/balcão simplificado (ações tocáveis).
Avaliar caso a caso o que realmente cabe no celular.

### Transversal
PWA (manifest + ícones), estados de offline/erro, e telas fora de escopo com aviso.

---

## Mapeamento de reuso
- **APIs**: `src/app/api/aprovacoes/...`, `src/app/api/suprimentos/cotacoes/...`, e os
  endpoints de dashboards/consultas existentes — consumidos sem alteração.
- **Domínio**: `src/lib/*` (ex.: `src/lib/aprovacao-cotacao.ts`),
  `src/lib/route-registry.ts`, `session-context`, `canAccess` de `src/lib/modules.ts`.
- **UI base**: `src/components/ui/{sheet,dialog,command,button,card,badge}.tsx`. Criar
  variantes mobile só onde necessário (bottom nav, card list, sheet fullscreen).

## Fora de escopo (v1)
Lançamentos contábeis, conciliação OFX, telas densas de cadastro/configuração e edição longa
de formulários — permanecem **desktop-only**, com aviso no mobile.

## Critérios de aceite
- Acesso por UA mobile cai no shell `/m` com bottom nav e escape hatch para desktop.
- Multiempresa/escopo (`erp_escopo`) funcionam no mobile.
- **M1**: aprovar/reprovar uma cotação inteiramente pelo celular, refletindo no desktop.
- Nenhuma regra de negócio duplicada — tudo via API/lib existentes.
- Telas fora de escopo não quebram: redirecionam ou avisam.

## Questões em aberto
- Conjunto final de abas da bottom bar (4 vs 5) e o que entra em "Mais".
- PWA agora ou depois — incluindo push notifications de aprovação?
- Profundidade do PDV/balcão mobile em M4.
