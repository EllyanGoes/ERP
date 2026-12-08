# PRD — RH: Ciclo de vida do colaborador

> Status: aprovado com ajustes (08/12/2026). Decisões do dono na seção 11. Implementação começa pela fase 1.
> Princípio central: **cada pessoa passa por um processo rastreável, da vaga ao desligamento**.
> Cada etapa tem dono, prazo e evidência. O sistema puxa as outras áreas (SST, almoxarifado,
> TI, financeiro) na hora certa, em vez de depender de alguém lembrar.

## 1. Contexto e objetivo

O ciclo de referência (aula "Gestão 120") tem nove etapas:

```
Recrutamento → Seleção → Contratação → Onboarding → Treinamento
   → Feedbacks semanais → Avaliação de desempenho → Pesquisa de clima → Entrevista de desligamento
```

**Este PRD cobre as etapas de processo:** recrutamento, seleção, contratação, onboarding,
treinamento e entrevista de desligamento (com o processo de desligamento em volta dela).
**As três rotinas contínuas ficam de fora por decisão do dono:** feedbacks semanais, avaliação
de desempenho e pesquisa de clima. O modelo deixa espaço para elas (seção 12).

### O que já existe no ERP

- **Cadastro do colaborador** (`Colaborador`): cargo em texto livre, setor, tipo (funcionário ou
  prestador), admissão/demissão, empresas, usuário do ERP, matrícula da folha e classificação de
  custo (MOD/MOI/ADMIN).
- **Histórico funcional** (`ColaboradorEvento`): admissão, demissão, afastamento, férias,
  mudança de cargo ou setor, advertência e suspensão.
- **Folha de pagamento e diárias** (`docs/rh-folha-pagamento-prd.md`).
- **SST** (`docs/sst-prd.md`):
  - função com GHE e requisitos (EPI, exame, treinamento);
  - ASO, agendamento de exames, entrega e ficha de EPI;
  - turmas de treinamento com lista de presença, DDS, motor de pendências.
- **Exclusão de colaborador sob aprovação**: excluir não é desligar (incidente de 17/10).
- **Infraestrutura comum**: GED, fluxos de aprovação, notificações (sino + Telegram) e página
  pública por token (`/externo`, `/api/publico`).

### O que acontece hoje (dores)

- **Vagas pedidas de boca.** Ninguém sabe quantas estão abertas, desde quando, quem aprovou e
  por qual salário.
- **Currículos espalhados** em WhatsApp e papel. Candidato bom de uma vaga se perde para a
  próxima. Ex-colaborador não recomendado é recontratado sem ninguém saber.
- **Admissão sem checklist.**
  - Falta documento.
  - ASO admissional feito depois do início, o que viola a NR-07.
  - Função SST, EPI e integração lembrados dias depois.
  - Usuário do ERP criado na hora em que a pessoa precisa dele.
- **Experiência vence sem decisão.** O contrato de 45+45 dias passa do prazo e vira
  indeterminado por omissão.
- **Desligamento sem roteiro.**
  - EPI e ferramenta não devolvidos.
  - Usuário do ERP ativo depois da saída.
  - Prazo de 10 dias da rescisão (CLT art. 477 §6º) e ASO demissional controlados de cabeça.
- **Ninguém registra por que as pessoas saem.** O turnover (rotatividade) não tem causa
  conhecida, então não há como agir.

### Objetivo

O ciclo de vida fica **previsível, auditável e mensurável**:

1. **Toda vaga nasce de uma requisição aprovada.** Todo candidato fica num funil com histórico e
   volta para o banco de talentos se não for contratado.
2. **Toda admissão segue um checklist.** O colaborador só passa a ativo com os documentos e o ASO
   apto. As tarefas das outras áreas (SST, almoxarifado, TI) são **disparadas sozinhas** com
   prazo.
3. **A experiência tem decisão explícita** (efetivar, prorrogar ou encerrar) antes de cada marco.
4. **Todo desligamento segue um checklist** (devoluções, ASO, acessos, prazo legal) e **termina
   com uma entrevista de desligamento**. A entrevista alimenta os indicadores de motivo de saída.
5. **Painel de RH** com headcount (número de colaboradores), admissões, desligamentos,
   turnover, tempo para contratar e motivos de saída, por empresa e setor.

## 2. Personas e usos

| Persona | O que precisa |
|---|---|
| Dono / diretoria | Aprovar vagas (quantas, salário, motivo). Ver headcount × quadro previsto, turnover e **por que as pessoas saem**. |
| Gestor de área | Pedir vaga. Entrevistar e dar parecer. Decidir a experiência. Pedir desligamento. Ver as tarefas do onboarding do seu pessoal. |
| RH / DP | Conduzir o funil, montar a admissão, cobrar documentos. Acompanhar checklists. Fazer a entrevista de desligamento. Controlar prazos legais. |
| SST | Receber a tarefa de ASO admissional ou demissional, função SST, entrega de EPI e integração no momento certo (já existe no SST, só passa a ser disparado). |
| Almoxarifado | Entregar uniforme e EPI na entrada. Receber EPI, uniforme e ferramenta de volta na saída. |
| TI / Admin do ERP | Criar o usuário e as permissões na admissão. Desativar e revogar sessões no desligamento. |
| Financeiro | (Fora por enquanto: a rescisão não gera título no ERP. Ver decisão 6.) |
| Candidato (externo) | Ver vagas abertas, se candidatar com currículo e consentimento LGPD. Na fase 4, enviar os documentos da admissão por link. |

## 3. Conceitos e ciclo

```
Requisição de vaga ──aprovada──► Vaga ──► Candidaturas (funil) ──► Proposta aceita
        │                                         │
        │                                         └─► reprovado/desistiu → banco de talentos
        ▼
Admissão (documentos + ASO + cadastro) ──► Colaborador ATIVO
        │
        ├─► Onboarding (checklist por área, D-5 … D+90)
        ├─► Treinamentos (integração + requisitos do cargo/função SST)
        └─► Experiência (marco 1 = 45 d, marco 2 = 90 d → efetivar / prorrogar / encerrar)
                                   │
Desligamento (pedido → aprovação → checklist → rescisão) ──► Entrevista de desligamento
        │
        └─► Colaborador INATIVO (histórico preservado; elegível ou não à recontratação)
```

- **Cargo (RH).** O cargo que a empresa contrata: nome, CBO, setor, faixa salarial, descrição,
  requisitos. Liga-se a uma **função SST padrão**, que já carrega GHE, EPIs, exames e
  treinamentos. Hoje `Colaborador.cargo` é texto livre. Passa a ser cadastro, com o texto
  mantido como retrato do que existia antes.
- **Requisição de vaga.** O pedido do gestor: cargo, setor, quantidade, motivo (aumento de
  quadro, substituição de fulano, temporário), salário proposto e justificativa. Passa por um
  fluxo de aprovação.
- **Vaga.** A requisição aprovada em execução. Tem descrição pública, etapas do funil,
  responsável e status.
- **Candidato.** A pessoa, uma vez só, por CPF ou e-mail. Tem currículo, origem e consentimento
  LGPD. **Candidatura** é a ligação candidato × vaga, com etapa e histórico. O mesmo candidato
  pode concorrer a várias vagas.
- **Parecer de seleção.** O registro da entrevista ou do teste prático, com recomendação e
  observações. **Não é avaliação de desempenho**: é sobre o candidato, antes de contratar.
- **Admissão.** O processo entre "proposta aceita" e "colaborador ativo". Tem documentos, ASO
  admissional, dados contratuais e o checklist de admissão. Ao concluir, **cria ou reativa o
  `Colaborador`** e lança o evento ADMISSAO.
- **Checklist (modelo e instância).** Lista de tarefas por área, com prazo relativo a um marco:
  data de admissão ou data de desligamento. Os modelos são configuráveis por cargo ou setor.
  Algumas tarefas têm **ação automática**, que cria o registro na outra área (agendar ASO,
  vincular função SST, inscrever na integração) ou o checa: a tarefa se conclui sozinha quando
  a evidência aparece.
- **Experiência.** Contrato de experiência de até 90 dias, com **uma** prorrogação (CLT
  art. 445, parágrafo único, e art. 451). O padrão é 45+45 e é configurável na admissão.
- **Desligamento.** Processo com tipo, iniciativa, aviso prévio, datas, checklist, prazo da
  rescisão e entrevista. Ao concluir, lança o evento DEMISSAO e inativa o colaborador.
  **Nunca apaga nada.**
- **Entrevista de desligamento.** Questionário estruturado: motivo principal e secundários,
  notas por dimensão, se voltaria, se recomendaria e comentários. É **confidencial**: o gestor
  vê só os números agregados.

## 4. Modelo de dados (Prisma; migrations idempotentes, sem `db push` em produção)

Todos os modelos de topo são **escopados por empresa** (`empresaId` + lista do `prisma.ts`).
Têm `criadoPor`/`atualizadoPor` carimbados pelo proxy e número sequencial por empresa
(`proximaSequenciaDaEmpresa`).

### 4.1 Cargo

```prisma
model RhCargo {
  id               String   @id @default(cuid())
  empresaId        String
  nome             String              // "Operador de extrusora"
  cbo              String?
  setorId          String?             // setor padrão
  descricao        String?             // atividades (vai na vaga e na ficha)
  requisitos       String?             // escolaridade, experiência, CNH…
  salarioMin       Decimal? @db.Decimal(15, 2)
  salarioMax       Decimal? @db.Decimal(15, 2)
  sstFuncaoId      String?             // função SST padrão (GHE/EPI/exames/treinamentos)
  classificacaoCusto ClassificacaoCusto? // MOD/MOI/ADMIN padrão p/ a folha
  experienciaDias1 Int      @default(45)
  experienciaDias2 Int      @default(45)
  quadroPrevisto   Int?                // headcount alvo (fase 4)
  ativo            Boolean  @default(true)
  // + criadoPor/atualizadoPor/timestamps
  @@unique([empresaId, nome])
}
```

`Colaborador` ganha `cargoId String?` (FK). O `cargo` em texto continua até o backfill, que casa
cada colaborador ao cargo pelo nome e deixa uma lista para revisão manual. Os 26 cargos das
funções SST agrupadas por GHE servem de semente.

### 4.2 Recrutamento e seleção

```prisma
model RhRequisicaoVaga {
  id, empresaId, numero            // REQ-0001
  cargoId, setorId, quantidade Int @default(1)
  motivo          MotivoVaga       // AUMENTO_QUADRO | SUBSTITUICAO | TEMPORARIO | NOVO_CARGO
  substituiColaboradorId String?   // quando SUBSTITUICAO (liga ao desligamento)
  salarioProposto Decimal?
  tipoContrato    TipoContratoRh   // CLT | TEMPORARIO | ESTAGIO | APRENDIZ | PRESTADOR
  justificativa   String?
  dataDesejada    DateTime?
  solicitanteId   String           // Usuario
  status          StatusRequisicaoVaga // RASCUNHO | EM_APROVACAO | APROVADA | REPROVADA | CANCELADA
  // aprovação pelo motor de fluxos (tipo novo REQUISICAO_VAGA)
}

model RhVaga {
  id, empresaId, numero            // VAG-0001
  requisicaoId    String?          // vaga sem requisição só p/ ADMIN (banco de talentos contínuo)
  cargoId, setorId, quantidade
  titulo          String           // nome público
  descricaoPublica String?         // atividades, requisitos, benefícios, local, horário
  publicada       Boolean @default(false)  // aparece em /vagas
  slug            String  @unique
  responsavelId   String           // RH que conduz
  etapas          String[]         // funil; padrão abaixo, editável por vaga
  status          StatusVaga       // ABERTA | PAUSADA | PREENCHIDA | CANCELADA
  abertaEm, fechadaEm DateTime?
}

model RhCandidato {                // NÃO escopado: banco de talentos do grupo
  id, nome, cpf String? @unique, email, telefone, cidade, bairro
  dataNascimento  DateTime?
  origem          OrigemCandidato  // SITE_VAGAS | INDICACAO | WHATSAPP | SINE | PLACA | REDE_SOCIAL | AGENCIA | ESPONTANEO | OUTRO
  indicadoPorId   String?          // Colaborador que indicou
  curriculoDocumentoId String?     // GED › RH › Currículos (confidencial)
  pretensaoSalarial Decimal?
  observacoes     String?
  consentimentoEm DateTime?        // LGPD: aceite do termo (página pública ou registrado pelo RH)
  retencaoAte     DateTime?        // consentimento + 12 meses (decisão aberta)
  colaboradorId   String?          // ex-colaborador ou contratado
  bloqueioRecontratacao Boolean @default(false) // espelha o desligamento
}

model RhCandidatura {
  id, vagaId, candidatoId
  etapa           String           // uma das etapas da vaga
  situacao        SituacaoCandidatura // EM_ANDAMENTO | APROVADO | CONTRATADO | REPROVADO | DESISTIU
  motivoReprovacao String?         // lista fixa + texto
  ordem           Int              // posição no kanban
  @@unique([vagaId, candidatoId])
}

model RhCandidaturaEvento {        // linha do tempo da candidatura
  id, candidaturaId
  tipo            String           // MUDOU_ETAPA | ENTREVISTA_AGENDADA | PARECER | CONTATO | PROPOSTA | NOTA
  data            DateTime
  agendadoPara    DateTime?        // entrevista/teste
  entrevistadorId String?
  recomendacao    String?          // RECOMENDA | COM_RESSALVAS | NAO_RECOMENDA (parecer)
  texto           String?
  proposta        Json?            // salário, início, benefícios (tipo PROPOSTA)
}
```

**Etapas padrão do funil:** Triagem → Entrevista RH → Entrevista gestor → Teste prático
(opcional) → Proposta → Contratado. Reprovar ou desistir tira o candidato do funil e o
mantém no banco de talentos.

### 4.3 Admissão

```prisma
model RhAdmissao {
  id, empresaId, numero            // ADM-0001
  candidaturaId   String?          // vem do funil (ou admissão direta)
  candidatoId     String?
  colaboradorId   String?          // preenchido ao concluir (ou recontratação)
  nome, cpf                        // retrato p/ admissão direta
  cargoId, setorId, sstFuncaoId
  tipoContrato    TipoContratoRh
  salario         Decimal
  dataPrevistaInicio DateTime
  jornadaId       String?          // horário de trabalho (RH › Horários)
  experienciaDias1 Int, experienciaDias2 Int
  gestorId        String?          // Colaborador/Usuario responsável direto
  status          StatusAdmissao   // DOCUMENTACAO | AGUARDANDO_ASO | PRONTA | CONCLUIDA | CANCELADA
  concluidaEm     DateTime?
}

model RhAdmissaoDocumento {
  id, admissaoId
  tipo            String           // ver lista abaixo
  obrigatorio     Boolean
  status          String           // PENDENTE | RECEBIDO | DISPENSADO
  documentoId     String?          // GED › RH › Admissão (confidencial)
  observacao      String?
}
```

**Documentos padrão** (configuráveis por tipo de contrato):
- RG, CPF, CTPS digital ou número, título de eleitor, reservista (homens), PIS/NIS;
- comprovante de residência, foto, dados bancários (conta salário), escolaridade, CNH (se o cargo
  exigir);
- certidão de casamento ou nascimento;
- certidão de nascimento e cartão de vacina dos filhos menores (salário-família).

O ASO admissional **não** é documento daqui: vem do SST (`SstAso` tipo ADMISSIONAL ligado ao
colaborador).

### 4.4 Checklists (admissão, onboarding e desligamento)

```prisma
model RhChecklistModelo {
  id, empresaId, nome
  tipo            String           // ADMISSAO_ONBOARDING | DESLIGAMENTO
  cargoIds        String[]         // vazio = todos
  setorIds        String[]
  tiposContrato   String[]
  ativo
  itens           RhChecklistModeloItem[]
}

model RhChecklistModeloItem {
  id, modeloId, ordem
  titulo          String           // "Entregar uniforme e EPIs da função"
  area            String           // RH | SST | ALMOXARIFADO | TI | GESTOR | FINANCEIRO
  responsavelId   String?          // usuário padrão da área (senão, quem tem o módulo)
  marco           String           // INICIO | DESLIGAMENTO
  prazoDias       Int              // relativo ao marco (−5 = 5 dias antes; +30 = 30 dias depois)
  obrigatorio     Boolean          // bloqueia concluir o processo
  acao            String?          // ação automática (tabela abaixo)
}

model RhTarefa {                   // instância
  id, empresaId
  processoTipo    String           // ADMISSAO | DESLIGAMENTO
  processoId      String
  colaboradorId   String?
  modeloItemId    String?
  titulo, area, responsavelId, prazo DateTime, obrigatorio, acao
  concluidaEm     DateTime?
  concluidaPor    String?
  automatica      Boolean @default(false) // concluída pela evidência (não por clique)
  dispensadaMotivo String?
  evidenciaDocumentoId String?
  registroRef     String?          // id do registro criado/checado (ASO, entrega, turma, usuário…)
}
```

**Ações automáticas:**

| Ação | Na admissão | No desligamento |
|---|---|---|
| `ASO` | Cria agendamento ADMISSIONAL (SST › Agendamentos) e conclui quando o ASO apto existir | Cria agendamento DEMISSIONAL, ou conclui como dispensado se o último ASO estiver dentro do prazo da NR-07 |
| `FUNCAO_SST` | Vincula a função SST do cargo na data de início | Encerra a vigência da função |
| `EPI` | Abre a entrega da ficha com o kit da função e conclui ao entregar | Lista os EPIs em posse (entregues e não devolvidos) e conclui ao registrar a devolução ou a baixa |
| `INTEGRACAO` | Inscreve o colaborador na próxima turma de "Integração de segurança" e conclui quando estiver na lista assinada | — |
| `USUARIO_ERP` | Cria o usuário com o perfil de acesso do cargo (decisão aberta) | Desativa o usuário e revoga as sessões |
| `TREINAMENTOS_CARGO` | Mostra os treinamentos exigidos pela função e conclui quando não houver pendência no motor do SST | — |
| `RESCISAO_PAGA` | — | Tarefa manual "rescisão paga" (data informada), com prazo = prazo legal. **Sem valor e sem título no CP por enquanto** (decisão 6) |
| `ENTREVISTA` | — | Conclui quando a entrevista de desligamento for registrada |

Tarefas sem ação, como "apresentar a equipe", "padrinho definido", "conversa de 30 dias" ou
"devolver crachá", são marcadas manualmente, com evidência opcional.

### 4.5 Experiência

```prisma
model RhExperienciaDecisao {
  id, colaboradorId, admissaoId?
  marco           Int              // 1 ou 2
  venceEm         DateTime         // início + dias1 (marco 1) / + dias1 + dias2 (marco 2)
  decisao         String?          // EFETIVAR | PRORROGAR | ENCERRAR (null = pendente)
  decididoPorId   String?
  decididoEm      DateTime?
  observacao      String?
}
```

A admissão concluída cria os dois marcos.
- **Efetivar no marco 1** cancela o marco 2.
- **Encerrar** abre um desligamento do tipo TERMINO_EXPERIENCIA com o último dia preenchido.
- **Prorrogar** só vale no marco 1; a CLT permite uma única prorrogação.
- **Sem decisão** até o vencimento: o motor cobra com severidade CRÍTICA. O contrato vira
  indeterminado por omissão, e o sistema registra o fato.

### 4.6 Desligamento e entrevista

```prisma
model RhDesligamento {
  id, empresaId, numero            // DES-0001
  colaboradorId
  tipo            String           // SEM_JUSTA_CAUSA | PEDIDO_DEMISSAO | JUSTA_CAUSA | ACORDO_484A
                                   // | TERMINO_EXPERIENCIA | TERMINO_CONTRATO | FALECIMENTO | APOSENTADORIA
  iniciativa      String           // EMPRESA | COLABORADOR
  avisoPrevio     String?          // TRABALHADO | INDENIZADO | DISPENSADO | NAO_SE_APLICA
  avisoDias       Int?             // 30 + 3/ano (Lei 12.506/2011), sugerido pelo tempo de casa
  dataComunicacao DateTime
  ultimoDiaTrabalhado DateTime?
  dataDesligamento DateTime        // término do contrato
  prazoRescisao   DateTime         // dataDesligamento + 10 dias (CLT art. 477 §6º)
  rescisaoPagaEm  DateTime?        // só a data (decisão 6: sem valor/título no ERP por enquanto)
  motivoResumo    String?          // p/ justa causa/advertências: referência ao histórico
  elegivelRecontratacao Boolean @default(true)
  motivoNaoElegivel String?
  solicitadoPorId String
  status          String           // SOLICITADO | APROVADO | EM_ANDAMENTO | CONCLUIDO | CANCELADO
  // aprovação pelo motor de fluxos (tipo novo DESLIGAMENTO) quando a iniciativa é da empresa
  requisicaoSubstituicaoId String? // "abrir vaga de substituição" a partir daqui
}

model RhEntrevistaDesligamento {
  id, desligamentoId @unique
  realizadaEm     DateTime
  conduzidaPorId  String
  formato         String           // PRESENCIAL | TELEFONE | FORMULARIO_LINK
  motivoPrincipal String           // lista abaixo
  motivosSecundarios String[]
  notas           Json             // { lideranca, ambiente, remuneracao, beneficios, condicoesTrabalho, jornada, treinamentoRecebido, comunicacao } 1–5
  voltaria        String?          // SIM | NAO | TALVEZ
  recomendaria    String?          // SIM | NAO | TALVEZ
  oQueManter      String?
  oQueMudar       String?
  comentarios     String?
  recusou         Boolean @default(false) // colaborador não quis responder (conta no indicador)
}
```

**Motivos de saída** (lista fixa, para o Pareto não fragmentar):
- **Iniciativa do colaborador:** salário, oportunidade externa, liderança, ambiente ou colegas,
  condições de trabalho (calor, esforço, risco), jornada ou turno, distância ou transporte,
  saúde, motivos pessoais ou familiares, mudança de cidade, estudos.
- **Iniciativa da empresa:** desempenho, comportamento ou disciplina, faltas, reestruturação ou
  redução de quadro, término de contrato ou experiência.
- Outro.

### 4.7 GED

Pastas de sistema (por slug, via `garantirPastaSistema`) dentro de "RH":
- `rh-curriculos` (confidencial);
- `rh-admissao` (confidencial, por colaborador);
- `rh-desligamento` (aviso, termo de rescisão, termo de devolução; confidencial).

Com a leitura pelo módulo dono (08/12), quem tem o módulo `rh` abre esses documentos sem
precisar do módulo Documentos.

## 5. Motor (`src/lib/rh-ciclo.ts`)

Mesmo desenho do motor do SST: funções puras que devolvem **pendências** com severidade, prazo
e link. Elas são consumidas pelo painel, pelo cron diário e pela ficha do colaborador.

| Pendência | Regra | Severidade |
|---|---|---|
| `REQUISICAO_PARADA` | Em aprovação há mais de 3 dias úteis | MÉDIA |
| `VAGA_ABERTA_LONGA` | Aberta há mais de 30 dias (configurável por cargo) | MÉDIA |
| `CANDIDATO_SEM_RETORNO` | Candidatura em andamento sem evento há mais de 7 dias | BAIXA |
| `ADMISSAO_DOC_FALTANDO` | Documento obrigatório pendente a 3 dias do início | ALTA |
| `ADMISSAO_SEM_ASO` | Início em 2 dias ou menos sem ASO admissional apto. **Bloqueia concluir** (NR-07: exame antes de assumir as atividades) | CRÍTICA |
| `ADMISSAO_SEM_REGISTRO` | Começou a trabalhar com a admissão não concluída (CLT art. 41: registro antes do início) | CRÍTICA |
| `TAREFA_ATRASADA` | Tarefa de checklist com prazo vencido | por área: ALTA se obrigatória |
| `EXPERIENCIA_VENCENDO` | Marco em 10 dias ou menos sem decisão (aviso ao gestor em 10, 5 e 1 dia) | ALTA → CRÍTICA |
| `DESLIGAMENTO_PRAZO_RESCISAO` | Faltam 3 dias ou menos para o prazo, ou ele já venceu, sem a data de pagamento da rescisão informada | CRÍTICA |
| `DESLIGAMENTO_SEM_ASO` | Mais de 10 dias do término sem ASO demissional, salvo dispensa (último ASO há menos de 135 dias em grau 1–2 ou menos de 90 dias em grau 3–4, NR-07) | ALTA |
| `DESLIGADO_COM_ACESSO` | Colaborador inativo com usuário do ERP ativo | CRÍTICA |
| `DESLIGADO_COM_EPI` | EPI não descartável em posse sem devolução ou baixa | MÉDIA |
| `ENTREVISTA_PENDENTE` | Desligamento concluído há mais de 7 dias sem entrevista (nem recusa registrada) | BAIXA |

**Indicadores** (função `indicadoresRh(empresaId, periodo)`):
- **Headcount:** no início e no fim do período, médio, por setor e cargo; ao lado do quadro
  previsto na fase 4.
- **Turnover mensal:** ((admissões + desligamentos) / 2) / headcount médio. Também separado
  em voluntário (iniciativa do colaborador) e involuntário.
- **Turnover precoce:** percentual de desligamentos com menos de 90 dias de casa.
- **Tempo para preencher:** da requisição aprovada à admissão concluída. **Tempo para
  contratar:** da candidatura à proposta aceita.
- **Funil por vaga:** conversão entre etapas e motivos de reprovação.
- **Origem que funciona:** contratados por origem e quantos continuam na empresa depois de
  90 e 180 dias.
- **Motivos de saída:** Pareto do motivo principal; média das notas por dimensão; percentual
  que "voltaria".
- **Pontualidade dos processos:** percentual de admissões com ASO antes do início, percentual
  de rescisões no prazo, percentual de checklists concluídos no prazo.

## 6. Processos

### 6.1 Requisição → vaga
1. O gestor (ou o RH) cria a requisição: cargo (a faixa salarial vem do cadastro), setor,
   quantidade, motivo e salário proposto. Na substituição, escolhe quem está saindo; vindo de
   um desligamento, tudo isso já chega preenchido.
2. Fluxo de aprovação `REQUISICAO_VAGA` pelo motor de fluxos, nos dois canais (sino e
   Telegram). Salário fora da faixa do cargo exige justificativa e é destacado ao aprovador.
3. Aprovada, o RH abre a vaga (título e descrição pública vêm do cargo) e decide se publica.

### 6.2 Recrutamento
- **Página pública `/vagas`** (prefixo público novo):
  - lista as vagas publicadas por empresa e mostra o detalhe;
  - formulário com nome, CPF, contato, cidade, currículo (PDF ou foto, até 4,5 MB) e aceite do
    termo LGPD, que registra `consentimentoEm`;
  - anti-spam com honeypot e limite por IP. **Sem CAPTCHA** de terceiros.
- **Cadastro interno:** o RH registra quem chegou por WhatsApp, indicação ou papel, escolhendo a
  origem (ou o colaborador que indicou).
- **Deduplicação:** o candidato é casado por CPF, depois por e-mail, depois por telefone. Se for
  ex-colaborador, aparece o selo "ex-colaborador" com a data de saída. Se estiver **marcado como
  não elegível**, aparece um alerta vermelho com o motivo (o motivo só para quem tem o módulo
  `rh`).

### 6.3 Seleção
- **Kanban da vaga:** colunas são as etapas da vaga; arrastar o cartão registra a mudança de
  etapa.
- **Cartão:** currículo inline, linha do tempo, "agendar entrevista" (data, hora e
  entrevistador, que recebe notificação) e "registrar parecer" (recomendação + texto).
- **Reprovar** pede o motivo e, opcionalmente, gera uma mensagem pronta de retorno ao candidato
  (copiar ou abrir no WhatsApp, como a mensagem de compra). O sistema **não envia sozinho**.
- **Proposta:** registra salário, data de início e observações. "Proposta aceita" cria a
  **admissão** já preenchida. Quando a vaga atinge a quantidade, ela passa a PREENCHIDA e os
  demais candidatos voltam ao banco de talentos com o motivo "vaga preenchida".

### 6.4 Contratação (admissão)
1. A admissão nasce da proposta ou é criada direto, para recontratação ou indicação sem
   processo.
2. A lista de documentos é gerada pelo tipo de contrato. O RH anexa cada um (na fase 4, o
   candidato envia pelo link externo).
3. O checklist é gerado pelos modelos que se aplicam (cargo, setor e tipo de contrato), com os
   prazos calculados a partir da data prevista de início. As ações automáticas disparam: o ASO
   admissional cai em SST › Agendamentos e o almoxarifado recebe a tarefa de separar o kit.
4. **Concluir admissão** só é possível com os documentos obrigatórios recebidos ou dispensados
   com motivo e o **ASO apto**. Ao concluir:
   - cria ou reativa o `Colaborador` (cargo, setor, empresa, tipo, salário no histórico,
     classificação de custo do cargo, jornada);
   - lança o evento ADMISSAO (que já sincroniza a data);
   - vincula a função SST;
   - cria os dois marcos de experiência e libera as tarefas do onboarding que dependiam do
     cadastro.
5. Ficha de registro do empregado em PDF, para o arquivo.

### 6.5 Onboarding
- Mesmo checklist, nas tarefas com marco INÍCIO e prazo D0 a D+90. Exemplos: D0 integração
  de segurança, crachá, apresentação à equipe, padrinho definido; D+1 acesso ao ERP; D+30 e
  D+60 conversa de acompanhamento do gestor.
- As conversas são **tarefas de acompanhamento**, sem formulário de avaliação (que fica fora,
  seção 12).
- Cada área vê **"Minhas tarefas de RH"** no painel e no sino. O gestor vê o onboarding do seu
  pessoal.

### 6.6 Treinamento
O SST continua sendo a fonte dos treinamentos (turmas, listas, certificados, validade). O RH
acrescenta:
- **Integração obrigatória** na admissão (ação `INTEGRACAO`).
- **Treinamentos do cargo além das NRs** (capacitação operacional, por exemplo "operação da
  extrusora"). São `SstTreinamentoTipo` com `categoria = CAPACITACAO` (campo novo). Entram como
  requisito pelo cargo (`RhCargoTreinamento`), além da função SST, e o motor do SST passa a
  cobrá-los.
- A ficha do colaborador mostra os treinamentos feitos, os pendentes e o próximo vencimento,
  já exibidos pelo SST.

### 6.7 Experiência
O gestor recebe o aviso 10 dias antes de cada marco e decide em um clique: efetivar, prorrogar
(só no marco 1) ou encerrar, com observação opcional. O RH vê a lista de todos os marcos dos
próximos 30 dias.

### 6.8 Desligamento
1. **Pedido.**
   - O gestor ou o RH abre o pedido: tipo, iniciativa, datas, aviso prévio (dias sugeridos pelo
     tempo de casa, Lei 12.506/2011) e se o colaborador é elegível para recontratação.
   - No pedido de demissão, anexar a carta.
   - Iniciativa da empresa passa pelo fluxo `DESLIGAMENTO`. Pedido do colaborador e fim de
     experiência entram direto como APROVADO.
2. **Checklist de desligamento** (marco DESLIGAMENTO):
   - comunicar e assinar o aviso;
   - ASO demissional (agendar ou dispensar pela regra);
   - devolução de EPI, uniforme e ferramentas (lista do que está em posse, vinda do SST e do
     almoxarifado);
   - crachá e chaves;
   - desativar usuário e revogar sessões;
   - informar o contador / gerar a rescisão;
   - informar a data em que a rescisão foi paga (o pagamento em si segue fora do ERP por enquanto);
   - entrevista de desligamento;
   - arquivar o termo de rescisão assinado.
3. **Concluir:**
   - lança o evento DEMISSAO (data);
   - inativa o colaborador, mas **ele não é excluído** e o histórico continua;
   - encerra a função SST;
   - se não for elegível, marca o bloqueio de recontratação no candidato ligado.
4. **"Abrir vaga de substituição"** cria a requisição já preenchida (cargo, setor, salário e
   quem está saindo).

### 6.9 Entrevista de desligamento
- **Feita pelo RH**, nunca pelo gestor direto, para a resposta ser franca. Pode ser presencial,
  por telefone ou por **formulário com link**, que o colaborador responde no celular (fase 4).
- **Formato:** motivo principal, motivos secundários, notas de 1 a 5 em 8 dimensões, se
  voltaria, se recomendaria, "o que devemos manter" e "o que devemos mudar".
- **Recusa** é registrada como recusa e não conta como pendência.

## 7. Telas (rotas em `/rh/*`; padrão do sistema)

Padrões: CreateDrawer, DataTable com paginação e colunas persistidas, SeletorVisao
(lista/kanban), FiltroPeriodo, DatePicker, ComboboxWithCreate, popup de registro e entrada no
`nav-menu`/⌘K.

| Rota | Conteúdo |
|---|---|
| `/rh` | **Painel do ciclo**: KPIs em uma linha (headcount, vagas abertas, admissões em curso, experiências a decidir, desligamentos em curso, turnover do mês); pendências do motor agrupadas; "minhas tarefas". |
| `/rh/requisicoes` | Requisições de vaga (lista), com o status da aprovação. |
| `/rh/vagas` | Vagas (lista/kanban por status); botão "Publicar"; link da página pública. |
| `/rh/vagas/[id]` | Kanban do funil, cartão da candidatura em popup (currículo, linha do tempo, parecer, proposta). |
| `/rh/candidatos` | Banco de talentos: busca por nome, cidade, cargo de interesse e origem; candidaturas anteriores; selo de ex-colaborador. |
| `/rh/admissoes` e `/rh/admissoes/[id]` | Lista; detalhe em abas: Dados · Documentos · Checklist · ASO (status vindo do SST). |
| `/rh/experiencia` | Marcos dos próximos 30/60 dias com a decisão em linha. |
| `/rh/desligamentos` e `/rh/desligamentos/[id]` | Lista; detalhe em abas: Dados · Checklist · Rescisão · Entrevista. |
| `/rh/indicadores` | Turnover (geral, voluntário e precoce) por mês e setor; motivos de saída (Pareto); notas por dimensão; funil e origem; pontualidade dos processos. |
| `/rh/configuracoes` | Cargos; modelos de checklist; lista de documentos por tipo de contrato; etapas padrão do funil; textos da página pública e do termo LGPD. |
| `/vagas`, `/vagas/[slug]` (públicas) | Página de vagas por empresa (logo e textos), detalhe e formulário de candidatura. |

A **ficha do colaborador** (`/empresa/colaboradores/[id]`) ganha o bloco "Ciclo": de onde veio
(vaga e origem), admissão, marcos de experiência, desligamento e entrevista (a entrevista só
para quem tem o módulo `rh`).

## 8. Integrações com o que já existe

- **Colaborador / ColaboradorEvento:** admissão e desligamento passam a ser **a única forma
  recomendada** de ativar ou inativar. O lançamento manual de evento continua para ajustes, com
  aviso.
- **SST:**
  - agendamento ADMISSIONAL/DEMISSIONAL e a regra de dispensa (já há `SstTipoAso`);
  - vínculo de função; ficha de EPI (entrega e posse para a devolução);
  - turma de integração; motor de treinamentos (nova categoria CAPACITACAO).
- **Almoxarifado:** a devolução de EPI ou uniforme reutilizável vira **entrada no estoque** pelo
  local de origem. O não reutilizável é baixado como perda.
- **Usuários e permissões:** criar e desativar usuário; revogar sessões (já existe em
  Dispositivos); perfil de acesso padrão por cargo (`PerfilAcesso`).
- **Folha:** matrícula e salário da admissão; classificação de custo do cargo; o desligado sai
  das próximas folhas.
- **Financeiro:** fora por enquanto (decisão 6). A rescisão não gera título nem lançamento no
  ERP; o RH só registra a data do pagamento para o controle do prazo legal. Quando entrar, o
  caminho previsto é o pagamento por colaborador do RH, como a folha.
- **Aprovações:** fluxos novos `REQUISICAO_VAGA` e `DESLIGAMENTO` no motor existente. O
  `EXCLUSAO_COLABORADOR` continua para cadastros errados ou duplicados.
- **GED:** pastas da seção 4.7; leitura pelo módulo dono.
- **Notificações:** sino + Telegram para aprovador, entrevistador, responsáveis de tarefa e
  gestor (experiência).
- **Página pública:** mesma infraestrutura de `/externo` e `/api/publico` (prefixo público,
  validação no servidor e limite de envio).

## 9. Relatórios

- Ficha de registro do empregado (PDF da admissão).
- Checklist de admissão ou desligamento assinado (PDF com responsáveis e datas).
- Termo de devolução de EPI, uniforme e ferramentas.
- Relatório de turnover mensal (planilha) e motivos de saída do período.
- Funil por vaga (conversão e tempo por etapa) e efetividade da origem.

## 10. Fases

| Fase | Escopo | Por que nessa ordem |
|---|---|---|
| **1 — Saída** | Cargos (cadastro + backfill do texto); desligamento com tipos, prazos legais, checklist e ações (ASO demissional, EPI, usuário, prazo da rescisão); entrevista de desligamento; indicadores de turnover e motivos | Mais barata e com valor imediato. Fecha os riscos legais (prazo da rescisão, ASO, acesso de desligado) e começa a medir **por que as pessoas saem** antes de investir em recrutamento. |
| **2 — Entrada** | Admissão (documentos, bloqueio do ASO, criação do colaborador); modelos de checklist; onboarding com ações automáticas; marcos de experiência | Usa os cargos e o checklist da fase 1. Acaba com o "começou sem ASO ou sem registro". |
| **3 — Recrutamento e seleção** | Requisição com aprovação; vagas; funil kanban; candidatos e banco de talentos; página pública `/vagas` com LGPD | Fica completo com a fase 2: proposta aceita vira admissão. |
| **4 — Refinos** | Capacitações por cargo (categoria nova no SST); link externo para o candidato enviar documentos e para responder a entrevista; quadro previsto × real; pré-eSocial S-2200/S-2299 (exportação, como o S-2210/S-2220) | Melhorias sobre uma base que já roda. |

## 11. Decisões do dono (08/12/2026) e pontos ainda abertos

**Decididas:**

1. **Cargo × função SST: cadastros separados e ligados.** Um cargo tem **uma** função SST
   padrão, porque a função é por GHE e pode haver o mesmo cargo em GHEs diferentes.
2. **ASO bloqueia a conclusão da admissão: sim.** Bloqueio duro, com exceção só para ADMIN com
   motivo registrado (NR-07).
3. **Aprovação da requisição de vaga:** o dono aprova aumento de quadro e cargo novo; o
   diretor da área aprova substituição dentro da faixa. Configurável no motor de fluxos.
4. **Diaristas e prestadores entram no ciclo, com fluxo simplificado:** admissão sem
   experiência nem CTPS, checklist próprio, desligamento sem rescisão e entrevista opcional.
6. **Rescisão: fora do ERP por enquanto.** Nem cálculo, nem valor, nem título no CP. O ERP
   controla só o **prazo legal** (data de pagamento informada pelo RH) e o checklist. O item 7
   abaixo fica para quando isso entrar.

**Ainda abertos** (decidir antes da fase em que aparecem):

5. **Retenção de currículos (LGPD).** Proposta: 12 meses após o último contato, com aviso de
   expiração e exclusão automática do arquivo (o cadastro mínimo fica anonimizado).
7. **Pagamento da rescisão** (quando a decisão 6 mudar). Pelo CP normal (financeiro) ou pela seção de pagamentos do RH,
   como a folha, para manter o razão por colaborador? Recomendo o fluxo do RH, por coerência
   com a folha.
8. **Quem vê a entrevista de desligamento?** Recomendo RH e diretoria no detalhe; o gestor vê
   **só os agregados** do seu setor, com no mínimo 3 respostas para não identificar ninguém.
9. **Usuário do ERP na admissão.** Criação automática com o perfil do cargo, ou só uma tarefa
   para o admin? Recomendo uma tarefa com botão "criar com perfil do cargo", sem criação
   silenciosa.
10. **Página pública de vagas.** Ela fica no domínio do ERP (`erp-ruby-sigma.vercel.app/vagas`).
    Para divulgar, vale um domínio ou subdomínio próprio (por exemplo `vagas.tramontin…`), a
    definir.

## 12. Fora de escopo (explicitamente)

- **Feedbacks semanais, avaliação de desempenho e pesquisa de clima organizacional.** São as
  rotinas do ciclo de referência; ficam de fora por decisão do dono. Ganchos deixados para uma
  fase futura:
  - as tarefas "conversa de 30 e 60 dias" podem virar formulário;
  - `RhCargo` pode receber competências;
  - a entrevista de desligamento já usa as mesmas dimensões que uma pesquisa de clima usaria,
    o que permite comparar depois.
- Cálculo de folha, férias e rescisão (fica com a Senior e o contador; o ERP já importa a folha).
- Controle de ponto, banco de horas e escalas além do que já existe em Horários.
- Gestão de benefícios (VT, VA, plano de saúde) além do CP do fornecedor.
- Transmissão real ao eSocial (depende do certificado A1, como no SST).
- Assinatura eletrônica embutida, testes psicológicos e integração com portais de emprego
  (Indeed, LinkedIn, InfoJobs). Divulgação é colar o link da vaga.

## 13. Métricas de sucesso

- **100%** das admissões com ASO admissional **antes** do primeiro dia (hoje não é medido).
- **100%** das rescisões pagas no prazo de 10 dias.
- **Zero** usuário do ERP ativo de colaborador desligado há mais de 1 dia.
- **Zero** experiência que vira indeterminado sem decisão registrada.
- **≥ 80%** dos desligamentos com entrevista realizada ou recusa registrada.
- Turnover, turnover precoce e motivos de saída disponíveis por mês e setor a partir da fase 1,
  com uma ação definida pela diretoria para o principal motivo a cada trimestre.
- Tempo para preencher vagas operacionais medido a partir da fase 3, com meta definida depois de
  3 meses de base.
