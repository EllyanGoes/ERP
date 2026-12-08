// Constantes do desligamento (seguras p/ o cliente — sem prisma).
// Regras e acesso a dados ficam em rh-desligamento.ts.
export const PRAZO_RESCISAO_DIAS = 10;

// ── Tipos ────────────────────────────────────────────────────────────────────

/** Tipo → rótulo, iniciativa padrão, se pede aprovação e o motivo do evento DEMISSAO. */
export const TIPOS_DESLIGAMENTO: Record<string, { label: string; iniciativa: "EMPRESA" | "COLABORADOR" | "OUTRA"; aprovacao: boolean; motivoEvento: string; aviso: boolean }> = {
  SEM_JUSTA_CAUSA:     { label: "Dispensa sem justa causa", iniciativa: "EMPRESA", aprovacao: true, motivoEvento: "SEM_JUSTA_CAUSA", aviso: true },
  PEDIDO_DEMISSAO:     { label: "Pedido de demissão", iniciativa: "COLABORADOR", aprovacao: false, motivoEvento: "PEDIDO", aviso: true },
  JUSTA_CAUSA:         { label: "Dispensa por justa causa", iniciativa: "EMPRESA", aprovacao: true, motivoEvento: "JUSTA_CAUSA", aviso: false },
  ACORDO_484A:         { label: "Acordo (art. 484-A)", iniciativa: "EMPRESA", aprovacao: true, motivoEvento: "ACORDO", aviso: true },
  TERMINO_EXPERIENCIA: { label: "Término da experiência", iniciativa: "EMPRESA", aprovacao: false, motivoEvento: "FIM_CONTRATO", aviso: false },
  TERMINO_CONTRATO:    { label: "Término de contrato a prazo", iniciativa: "EMPRESA", aprovacao: false, motivoEvento: "FIM_CONTRATO", aviso: false },
  FALECIMENTO:         { label: "Falecimento", iniciativa: "OUTRA", aprovacao: false, motivoEvento: "FALECIMENTO", aviso: false },
  APOSENTADORIA:       { label: "Aposentadoria", iniciativa: "COLABORADOR", aprovacao: false, motivoEvento: "OUTRO", aviso: false },
  FIM_PRESTACAO:       { label: "Fim da prestação (diarista/prestador)", iniciativa: "EMPRESA", aprovacao: false, motivoEvento: "FIM_CONTRATO", aviso: false },
};

export const AVISO_PREVIO: Record<string, string> = {
  TRABALHADO: "Trabalhado", INDENIZADO: "Indenizado", DISPENSADO: "Dispensado", NAO_SE_APLICA: "Não se aplica",
};

export const STATUS_DESLIGAMENTO: Record<string, string> = {
  SOLICITADO: "Aguardando aprovação", EM_ANDAMENTO: "Em andamento", CONCLUIDO: "Concluído", REPROVADO: "Reprovado", CANCELADO: "Cancelado",
};

/** Motivos de saída (lista fixa — o Pareto não fragmenta). */
export const MOTIVOS_SAIDA: Record<string, { label: string; lado: "COLABORADOR" | "EMPRESA" | "OUTRO" }> = {
  SALARIO: { label: "Salário", lado: "COLABORADOR" },
  OPORTUNIDADE_EXTERNA: { label: "Oportunidade em outra empresa", lado: "COLABORADOR" },
  LIDERANCA: { label: "Liderança / chefia", lado: "COLABORADOR" },
  AMBIENTE: { label: "Ambiente / colegas", lado: "COLABORADOR" },
  CONDICOES_TRABALHO: { label: "Condições de trabalho (calor, esforço, risco)", lado: "COLABORADOR" },
  JORNADA: { label: "Jornada / turno", lado: "COLABORADOR" },
  DISTANCIA: { label: "Distância / transporte", lado: "COLABORADOR" },
  SAUDE: { label: "Saúde", lado: "COLABORADOR" },
  PESSOAL: { label: "Motivos pessoais / familiares", lado: "COLABORADOR" },
  MUDANCA_CIDADE: { label: "Mudança de cidade", lado: "COLABORADOR" },
  ESTUDOS: { label: "Estudos", lado: "COLABORADOR" },
  DESEMPENHO: { label: "Desempenho", lado: "EMPRESA" },
  COMPORTAMENTO: { label: "Comportamento / disciplina", lado: "EMPRESA" },
  FALTAS: { label: "Faltas", lado: "EMPRESA" },
  REESTRUTURACAO: { label: "Reestruturação / redução de quadro", lado: "EMPRESA" },
  FIM_CONTRATO: { label: "Término de contrato / experiência", lado: "EMPRESA" },
  OUTRO: { label: "Outro", lado: "OUTRO" },
};

/** Dimensões avaliadas de 1 a 5 na entrevista. */
export const DIMENSOES_ENTREVISTA: Record<string, string> = {
  lideranca: "Liderança", ambiente: "Ambiente e colegas", remuneracao: "Remuneração", beneficios: "Benefícios",
  condicoesTrabalho: "Condições de trabalho", jornada: "Jornada", treinamento: "Treinamento recebido", comunicacao: "Comunicação",
};

export const AREAS_TAREFA: Record<string, string> = {
  RH: "RH", SST: "SST", ALMOXARIFADO: "Almoxarifado", TI: "TI / ERP", GESTOR: "Gestor", FINANCEIRO: "Financeiro",
};

export const ACOES_TAREFA: Record<string, string> = {
  ASO: "Conclui sozinha com o ASO demissional (ou dispensa pela NR-07)",
  EPI: "Conclui sozinha quando não houver EPI em posse",
  USUARIO_ERP: "Conclui sozinha quando o usuário do ERP estiver desativado",
  RESCISAO_PAGA: "Conclui ao informar a data do pagamento da rescisão",
  ENTREVISTA: "Conclui ao registrar a entrevista (ou a recusa)",
};

/** Ações automáticas da admissão/onboarding (fase 2). */
export const ACOES_ADMISSAO: Record<string, string> = {
  DOCUMENTOS: "Conclui quando os documentos obrigatórios forem recebidos (ou dispensados)",
  ASO: "Conclui com o ASO admissional apto lançado no SST",
  EPI: "Conclui quando os EPIs obrigatórios da função forem entregues",
  INTEGRACAO: "Conclui quando ele estiver numa turma de Integração no SST",
  USUARIO_ERP: "Conclui quando o colaborador tiver usuário no ERP",
  TREINAMENTOS_CARGO: "Conclui quando não houver treinamento da função pendente",
};

/** Ações automáticas por tipo de processo/checklist. */
export const ACOES_POR_PROCESSO: Record<string, Record<string, string>> = { DESLIGAMENTO: ACOES_TAREFA, ADMISSAO: ACOES_ADMISSAO };

export const TIPOS_CHECKLIST: Record<string, string> = { ADMISSAO: "Admissão e onboarding", DESLIGAMENTO: "Desligamento" };

/** Aviso prévio proporcional (Lei 12.506/2011): 30 dias + 3 por ano completo, máx. 90. */
export function avisoDiasSugerido(admissao: Date | null, comunicacao: Date): number {
  if (!admissao) return 30;
  let anos = comunicacao.getUTCFullYear() - admissao.getUTCFullYear();
  const aniversario = new Date(Date.UTC(comunicacao.getUTCFullYear(), admissao.getUTCMonth(), admissao.getUTCDate()));
  if (comunicacao < aniversario) anos -= 1;
  return Math.min(90, 30 + 3 * Math.max(0, anos));
}

