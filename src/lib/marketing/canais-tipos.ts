// Tipos de canal da empresa — sem dependência de servidor (usado também no cliente).
/** Tipos de canal da empresa (mesma família dos canais dos Competidores). */
export const TIPOS_CANAL = [
  { value: "WHATSAPP", label: "WhatsApp", linkavel: true },
  { value: "INSTAGRAM", label: "Instagram", linkavel: true },
  { value: "FACEBOOK", label: "Facebook", linkavel: true },
  { value: "GOOGLE", label: "Google (perfil da empresa)", linkavel: true },
  { value: "SITE", label: "Site", linkavel: true },
  { value: "ANUNCIO", label: "Anúncio", linkavel: false },
  { value: "IMPRESSO", label: "QR / impresso / caminhão", linkavel: false },
  { value: "LOCALIZACAO", label: "Loja física", linkavel: true },
  { value: "MARKETPLACE", label: "Marketplace", linkavel: true },
  { value: "TELEFONE", label: "Telefone", linkavel: true },
  { value: "EMAIL", label: "E-mail", linkavel: true },
  { value: "INDICACAO", label: "Indicação", linkavel: false },
  { value: "OUTRO", label: "Outro", linkavel: true },
] as const;
export const labelTipoCanal = (t: string) => TIPOS_CANAL.find((x) => x.value === t)?.label ?? t;
