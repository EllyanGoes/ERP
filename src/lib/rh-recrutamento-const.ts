// Constantes do recrutamento e seleção (docs/rh-ciclo-vida-prd.md, fase 3) —
// sem dependência de servidor (usadas nas telas e na página pública /vagas).

export const MOTIVOS_VAGA: Record<string, string> = {
  AUMENTO_QUADRO: "Aumento de quadro",
  SUBSTITUICAO: "Substituição",
  TEMPORARIO: "Temporário / safra",
  NOVO_CARGO: "Novo cargo",
};

export const STATUS_REQUISICAO: Record<string, string> = {
  EM_APROVACAO: "Em aprovação",
  APROVADA: "Aprovada",
  REPROVADA: "Reprovada",
  CANCELADA: "Cancelada",
};

export const STATUS_VAGA: Record<string, string> = {
  ABERTA: "Aberta",
  PAUSADA: "Pausada",
  PREENCHIDA: "Preenchida",
  CANCELADA: "Cancelada",
};

export const ORIGENS_CANDIDATO: Record<string, string> = {
  SITE_VAGAS: "Página de vagas",
  INDICACAO: "Indicação",
  WHATSAPP: "WhatsApp",
  SINE: "SINE",
  PLACA: "Placa / faixa",
  REDE_SOCIAL: "Rede social",
  AGENCIA: "Agência",
  ESPONTANEO: "Currículo espontâneo",
  OUTRO: "Outro",
};

/** Funil padrão; "Contratado" não é coluna — é a saída do funil (admissão criada). */
export const ETAPAS_PADRAO = ["Triagem", "Entrevista RH", "Entrevista gestor", "Teste prático", "Proposta"];

export const SITUACOES_CANDIDATURA: Record<string, string> = {
  EM_ANDAMENTO: "Em andamento",
  CONTRATADO: "Contratado",
  REPROVADO: "Reprovado",
  DESISTIU: "Desistiu",
};

export const MOTIVOS_REPROVACAO: Record<string, string> = {
  PERFIL: "Perfil não aderente à vaga",
  EXPERIENCIA: "Falta de experiência",
  SALARIO: "Pretensão salarial acima",
  DISTANCIA: "Distância / deslocamento",
  DISPONIBILIDADE: "Disponibilidade de horário",
  ENTREVISTA: "Desempenho na entrevista",
  TESTE: "Desempenho no teste prático",
  ASO: "Inapto no exame admissional",
  NAO_COMPARECEU: "Não compareceu",
  VAGA_PREENCHIDA: "Vaga preenchida",
  OUTRO: "Outro",
};

export const RECOMENDACOES: Record<string, string> = {
  RECOMENDA: "Recomenda",
  COM_RESSALVAS: "Com ressalvas",
  NAO_RECOMENDA: "Não recomenda",
};

export const TIPOS_EVENTO: Record<string, string> = {
  CRIADA: "Candidatura",
  MUDOU_ETAPA: "Mudou de etapa",
  ENTREVISTA: "Entrevista agendada",
  PARECER: "Parecer",
  CONTATO: "Contato",
  PROPOSTA: "Proposta",
  NOTA: "Anotação",
  REPROVADO: "Reprovado",
  DESISTIU: "Desistiu",
  REABERTA: "Voltou ao funil",
  CONTRATADO: "Contratado",
};

/** LGPD: dados do candidato ficam 12 meses a partir do último contato/candidatura. */
export const RETENCAO_MESES = 12;
export const MAX_MB_CURRICULO = 4.5;

/** Mensagem pronta de retorno ao candidato (o sistema não envia sozinho). */
export function mensagemRetorno(nome: string, vaga: string, empresa: string) {
  const primeiro = nome.trim().split(/\s+/)[0] ?? nome;
  return `Olá, ${primeiro}! Obrigado por participar do processo seletivo para ${vaga} na ${empresa}. ` +
    `Neste momento seguimos com outro perfil, mas seu cadastro fica no nosso banco de talentos e podemos te chamar em uma próxima oportunidade. Boa sorte!`;
}

export const soDigitosTel = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");
/** Link do WhatsApp (assume Brasil quando vier sem DDI). */
export function linkWhatsapp(telefone: string | null | undefined, texto: string) {
  let d = soDigitosTel(telefone);
  if (!d) return null;
  if (d.length <= 11) d = "55" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
}
