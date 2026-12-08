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
  { tipo: "RG", nome: "RG (ou CNH)", obrigatorio: true },
  { tipo: "CPF", nome: "CPF", obrigatorio: true },
  { tipo: "CTPS", nome: "CTPS digital (print) ou número", obrigatorio: true },
  { tipo: "PIS", nome: "PIS / NIS", obrigatorio: true },
  { tipo: "TITULO", nome: "Título de eleitor", obrigatorio: true },
  { tipo: "RESERVISTA", nome: "Reservista (homens 18–45 anos)", obrigatorio: false },
  { tipo: "RESIDENCIA", nome: "Comprovante de residência", obrigatorio: true },
  { tipo: "FOTO", nome: "Foto 3×4", obrigatorio: false },
  { tipo: "BANCO", nome: "Dados bancários (conta salário) / PIX", obrigatorio: true },
  { tipo: "ESCOLARIDADE", nome: "Comprovante de escolaridade", obrigatorio: false },
  { tipo: "CNH", nome: "CNH (se o cargo exigir)", obrigatorio: false },
  { tipo: "CERTIDAO", nome: "Certidão de nascimento ou casamento", obrigatorio: true },
  { tipo: "FILHOS", nome: "Certidão e cartão de vacina dos filhos menores de 14 (salário-família)", obrigatorio: false },
];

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
