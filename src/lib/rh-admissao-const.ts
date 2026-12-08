// Constantes da admissão / experiência (seguras p/ o cliente — sem prisma).

export const STATUS_ADMISSAO: Record<string, string> = {
  EM_ANDAMENTO: "Em andamento", CONCLUIDA: "Concluída", CANCELADA: "Cancelada",
};

/** Tipo de contrato → rótulo e se tem experiência. PRESTACAO é o fluxo simplificado (diarista/prestador). */
export const TIPOS_CONTRATO: Record<string, { label: string; experiencia: boolean; funcionario: boolean }> = {
  EXPERIENCIA: { label: "Experiência (depois indeterminado)", experiencia: true, funcionario: true },
  INDETERMINADO: { label: "Prazo indeterminado (sem experiência)", experiencia: false, funcionario: true },
  PRAZO_DETERMINADO: { label: "Prazo determinado / temporário", experiencia: false, funcionario: true },
  PRESTACAO: { label: "Diarista / prestador", experiencia: false, funcionario: false },
};

type DocPadrao = { tipo: string; nome: string; obrigatorio: boolean };

/** Documentos padrão da admissão CLT (configuráveis na própria admissão: dispensar/adicionar). */
export const DOCUMENTOS_FUNCIONARIO: DocPadrao[] = [
  // Base: checklist "Medidas para admissão" do RH (Ivanete, 2017) + o que o eSocial/S-2200 pede.
  { tipo: "CTPS", nome: "Carteira de Trabalho (CTPS digital — print ou número)", obrigatorio: true },
  { tipo: "CTPS_ANTERIOR", nome: "Cópia dos registros anteriores da CTPS", obrigatorio: false },
  { tipo: "PIS", nome: "PIS / PASEP / NIS", obrigatorio: true },
  { tipo: "FOTO", nome: "Foto 3×4", obrigatorio: true },
  { tipo: "RG", nome: "Carteira de identidade (RG)", obrigatorio: true },
  { tipo: "CPF", nome: "CPF", obrigatorio: true },
  { tipo: "CNH", nome: "CNH (se tiver / se o cargo exigir)", obrigatorio: false },
  { tipo: "RESIDENCIA", nome: "Comprovante de endereço atual", obrigatorio: true },
  { tipo: "CERTIDAO", nome: "Certidão de casamento (se casado) ou de nascimento", obrigatorio: false },
  { tipo: "TITULO", nome: "Título de eleitor", obrigatorio: true },
  { tipo: "VACINA", nome: "Carteira de vacina (febre amarela e tétano)", obrigatorio: true },
  { tipo: "CARTEIRA_SAUDE", nome: "Carteira de saúde", obrigatorio: false },
  { tipo: "SUS", nome: "Cartão do SUS", obrigatorio: true },
  { tipo: "RESERVISTA", nome: "Certificado de reservista (homens 18–45 anos)", obrigatorio: false },
  { tipo: "ANTECEDENTES", nome: "Certidão de antecedentes criminais (só se a função justificar)", obrigatorio: false },
  { tipo: "RECOMENDACAO", nome: "Carta de recomendação", obrigatorio: false },
  { tipo: "ESCOLARIDADE", nome: "Comprovante de escolaridade", obrigatorio: false },
  { tipo: "BANCO", nome: "Dados bancários (conta salário) / PIX", obrigatorio: true },
  { tipo: "FILHOS_CERTIDAO", nome: "Certidão de nascimento dos filhos menores de 14 anos", obrigatorio: false },
  { tipo: "FILHOS_VACINA", nome: "Carteira de vacinação dos filhos até 6 anos", obrigatorio: false },
  { tipo: "FILHOS_ESCOLA", nome: "Declaração de frequência escolar dos filhos (a partir de 4 anos)", obrigatorio: false },
];

export const ESCOLARIDADES: Record<string, string> = {
  ANALFABETO: "Analfabeto", FUND_INCOMPLETO: "Fundamental incompleto", FUND_COMPLETO: "Fundamental completo",
  MEDIO_INCOMPLETO: "Médio incompleto", MEDIO_COMPLETO: "Médio completo", SUPERIOR_INCOMPLETO: "Superior incompleto",
  SUPERIOR_COMPLETO: "Superior completo", POS: "Pós-graduação",
};

export const DOCUMENTOS_PRESTADOR: DocPadrao[] = [
  { tipo: "RG", nome: "RG (ou CNH)", obrigatorio: true },
  { tipo: "CPF", nome: "CPF", obrigatorio: true },
  { tipo: "RESIDENCIA", nome: "Comprovante de residência", obrigatorio: false },
  { tipo: "BANCO", nome: "Dados bancários / PIX", obrigatorio: true },
];

export const DECISOES_EXPERIENCIA: Record<string, string> = {
  EFETIVAR: "Efetivar", PRORROGAR: "Prorrogar", ENCERRAR: "Encerrar o contrato", NAO_SE_APLICA: "Não se aplica",
};

export const soDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Validação do CPF (dígitos verificadores). */
export function cpfValido(cpf: string): boolean {
  const d = soDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export const formatarCpf = (cpf: string) => {
  const d = soDigitos(cpf);
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : cpf;
};
