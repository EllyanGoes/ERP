// Identidade visual por empresa nos documentos (PDF/folha A4 do pedido e do
// orçamento). Empresa sem marca cadastrada aqui usa o azul padrão do ERP.

type RGB = [number, number, number];
export type MarcaEmpresa = {
  /** Logo em /public (fundo da cor principal, texto branco). */
  logo: string | null;
  cor: RGB; corEscura: RGB; corClara: RGB; corBorda: RGB;
};

const hex = (c: RGB) => `#${c.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
export const corHex = hex;

const PADRAO: MarcaEmpresa = { logo: null, cor: [37, 99, 235], corEscura: [30, 58, 138], corClara: [239, 246, 255], corBorda: [191, 219, 254] };

const TRAMONTIN: MarcaEmpresa = {
  logo: "/logos/tramontin.png",
  cor: [0, 105, 92], corEscura: [0, 77, 64], corClara: [232, 245, 242], corBorda: [178, 219, 210],
};

const POR_ID: Record<string, MarcaEmpresa> = { emp_tramontin: TRAMONTIN };

/** Marca da empresa pelo id; sem id, reconhece pela razão social. */
export function marcaDaEmpresa(e: { id?: string | null; razaoSocial?: string | null } | null | undefined): MarcaEmpresa {
  if (!e) return PADRAO;
  if (e.id && POR_ID[e.id]) return POR_ID[e.id];
  if (/tramontin/i.test(e.razaoSocial ?? "")) return TRAMONTIN;
  return PADRAO;
}

/** Logo como data URL (para o jsPDF), com a proporção. null se não houver ou falhar. */
export async function logoDataUrl(src: string | null): Promise<{ url: string; proporcao: number } | null> {
  if (!src || typeof window === "undefined") return null;
  try {
    const blob = await (await fetch(src)).blob();
    const url = await new Promise<string>((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = erro; r.readAsDataURL(blob); });
    const proporcao = await new Promise<number>((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth / (i.naturalHeight || 1)); i.onerror = () => ok(1.9); i.src = url; });
    return { url, proporcao };
  } catch { return null; }
}
