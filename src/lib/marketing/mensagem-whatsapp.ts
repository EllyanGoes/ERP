// Lê uma mensagem copiada do WhatsApp (celular, Web ou Desktop) e tira o que
// dá para o lead: código do canal "(ref: IG-BIO)", nome/telefone do remetente
// e o texto. Sem dependência de servidor (roda no formulário).
//
// Formatos aceitos:
//   "[14:32, 15/12/2026] João Silva: Olá! ... (ref: IG-BIO)"   (Web/Desktop)
//   "[14:32, 15/12/2026] +55 96 99110-1397: Olá! ..."         (contato não salvo)
//   "15/12/2026 14:32 - João Silva: Olá! ..."                  (exportar conversa)
//   só o texto: "Olá! ... (ref: IG-BIO)"

export type MensagemLida = {
  ref: string | null; // código do canal, minúsculo (ig-bio)
  nome: string | null;
  telefone: string | null; // só dígitos, com DDI quando veio
  texto: string; // mensagem sem o cabeçalho
};

const CABECALHOS = [
  /^\s*\[\d{1,2}:\d{2}(?::\d{2})?,?\s*\d{1,2}\/\d{1,2}\/\d{2,4}\]\s*([^:\n]{1,60}):\s*/,
  /^\s*\d{1,2}\/\d{1,2}\/\d{2,4},?\s*\d{1,2}:\d{2}\s*-\s*([^:\n]{1,60}):\s*/,
];
const REF = /\(\s*ref\s*:\s*([a-z0-9][a-z0-9-]{0,39})\s*\)/i;
const FONE = /(?:\+?55[\s.-]?)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}/;

const digitos = (s: string) => s.replace(/\D/g, "");

export function lerMensagemWhatsapp(bruto: string): MensagemLida {
  let texto = (bruto ?? "").trim();
  let remetente: string | null = null;
  for (const re of CABECALHOS) {
    const m = texto.match(re);
    if (m) { remetente = m[1].trim(); texto = texto.slice(m[0].length).trim(); break; }
  }
  const ref = texto.match(REF)?.[1]?.toLowerCase() ?? bruto.match(REF)?.[1]?.toLowerCase() ?? null;

  let nome: string | null = null;
  let telefone: string | null = null;
  if (remetente) {
    // Contato não salvo aparece como o número.
    if (/^[+\d\s().-]+$/.test(remetente) && digitos(remetente).length >= 10) telefone = digitos(remetente);
    else nome = remetente.replace(/^~\s*/, "");
  }
  if (!telefone) {
    const f = texto.match(FONE)?.[0];
    if (f && digitos(f).length >= 10) telefone = digitos(f);
  }
  return { ref, nome, telefone, texto: texto.replace(REF, "").trim() };
}

/** 5596991101397 → (96) 99110-1397 */
export function formatarTelefone(d: string | null): string {
  const n = digitos(d ?? "").replace(/^55(?=\d{10,11}$)/, "");
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return d ?? "";
}
