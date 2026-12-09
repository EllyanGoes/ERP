// Texto do checkbox de aceite (tela do técnico e link do celular). É também a
// ADESÃO à assinatura eletrônica (MP 2.200-2, art. 10 §2º: vale quando "admitida
// pelas partes como válida") — dispensa termo de adesão em papel. O mesmo texto
// vai p/ a trilha (evento ASSINADA) e p/ o protocolo do PDF.
export function textoAceite(nItens: number): string {
  return `Li o termo acima e concordo com ele, inclusive com o recebimento do(s) ${nItens} item(ns) relacionado(s). Aceito assinar eletronicamente, com o mesmo valor da assinatura em papel (MP nº 2.200-2/2001, art. 10, § 2º). Autorizo o registro da minha selfie, assinatura, data/hora, aparelho e localização como prova desta assinatura (LGPD, art. 7º, II, e art. 11, II, “a” — cumprimento da NR-06).`;
}
