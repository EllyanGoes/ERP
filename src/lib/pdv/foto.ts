// Foto de comprovação: diminui no aparelho (lado maior de 1280 px) antes de guardar ou enviar.
// A foto da câmera do celular tem 12 a 50 megapixels: abrir ela inteira estoura a
// memória dos aparelhos simples. Por isso a imagem já é lida reduzida (o navegador
// diminui enquanto lê) e a memória é liberada logo depois.
const LADO = 1280;
const pronta = (b: Blob) => b.size < 450_000 && /jpe?g/i.test(b.type);

async function lerReduzida(arquivo: Blob): Promise<{ img: CanvasImageSource; w: number; h: number; soltar: () => void }> {
  try {
    // Lê já com 1280 de largura; se a foto for em pé, a altura passa disso e o desenho abaixo ajusta.
    const bmp = await createImageBitmap(arquivo, { resizeWidth: LADO, resizeQuality: "medium" });
    return { img: bmp, w: bmp.width, h: bmp.height, soltar: () => bmp.close() };
  } catch {
    // Navegador sem leitura reduzida: usa a imagem comum.
    const url = URL.createObjectURL(arquivo);
    const img = new Image(); img.decoding = "async"; img.src = url;
    try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw e; }
    return { img, w: img.naturalWidth, h: img.naturalHeight, soltar: () => { img.src = ""; URL.revokeObjectURL(url); } };
  }
}

/** O que vai escrito na foto, como os aplicativos de "foto com data e local". */
export type Carimbo = { quando: Date; empresa: string; logo?: string | null; endereco?: string | null; posicao?: { lat: number; lng: number } | null; linha?: string };

const logos = new Map<string, Promise<HTMLImageElement | null>>();
function logoDe(url: string) {
  if (!logos.has(url)) logos.set(url, new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = url; }));
  return logos.get(url)!;
}

function quebrar(g: CanvasRenderingContext2D, texto: string, largura: number, max = 2): string[] {
  const out: string[] = []; let atual = "";
  for (const p of texto.split(" ")) { const t = atual ? `${atual} ${p}` : p; if (g.measureText(t).width <= largura || !atual) atual = t; else { out.push(atual); atual = p; } }
  if (atual) out.push(atual);
  return out.length > max ? [...out.slice(0, max - 1), `${out.slice(max - 1).join(" ").slice(0, 60)}…`] : out;
}

async function carimbar(c: HTMLCanvasElement, k: Carimbo) {
  const g = c.getContext("2d")!, W = c.width, H = c.height, s = Math.min(W, H) / 854, m = Math.round(28 * s);
  const fonte = (px: number, peso = 500) => `${peso} ${Math.round(px * s)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  // Escurece o pé da foto para o texto aparecer em qualquer fundo.
  const grad = g.createLinearGradient(0, H * 0.5, 0, H); grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,0.6)");
  g.fillStyle = grad; g.fillRect(0, H * 0.5, W, H * 0.5);
  g.textBaseline = "alphabetic"; g.shadowColor = "rgba(0,0,0,0.55)"; g.shadowBlur = 6 * s; g.fillStyle = "#fff";
  const hh = k.quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Belem" });
  const data = k.quando.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Belem" });
  const sem = k.quando.toLocaleDateString("pt-BR", { weekday: "short", timeZone: "America/Belem" }).replace(".", "");
  const lugar = k.endereco || (k.posicao ? `${k.posicao.lat.toFixed(5)}, ${k.posicao.lng.toFixed(5)}` : "Local não disponível");
  // De baixo para cima: empresa, linha (o que é e quem tirou), endereço, hora e data.
  let y = H - m;
  g.font = fonte(26, 600);
  const emp = `EMPRESA: ${k.empresa.toUpperCase()}`, ew = g.measureText(emp).width, ph = Math.round(42 * s);
  g.shadowBlur = 0; g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(m, y - ph, ew + 24 * s, ph); g.fillStyle = "#fff"; g.fillText(emp, m + 12 * s, y - 12 * s);
  g.shadowBlur = 6 * s; y -= ph + 14 * s;
  if (k.linha) { g.font = fonte(24); for (const l of quebrar(g, k.linha, W - 2 * m, 1).reverse()) { g.fillText(l, m, y); y -= 32 * s; } y -= 4 * s; }
  g.font = fonte(30);
  for (const l of quebrar(g, lugar, W * 0.62).reverse()) { g.fillText(l, m, y); y -= 40 * s; }
  y -= 10 * s;
  g.font = fonte(104, 300); g.fillText(hh, m, y); const hw = g.measureText(hh).width;
  const xb = m + hw + 22 * s; g.fillStyle = "#2f8f6b"; g.fillRect(xb, y - 92 * s, 4 * s, 100 * s); g.fillStyle = "#fff";
  g.font = fonte(32); g.fillText(data, xb + 20 * s, y - 52 * s); g.fillText(sem.charAt(0).toUpperCase() + sem.slice(1), xb + 20 * s, y);
  g.shadowBlur = 0;
  if (k.logo) {
    const img = await logoDe(k.logo);
    if (img) { const lw = Math.min(W * 0.26, 330 * s), lh = (img.naturalHeight / img.naturalWidth) * lw; g.drawImage(img, W - lw - m, m, lw, lh); }
  }
}

export async function comprimirFoto(arquivo: Blob, carimbo?: Carimbo): Promise<Blob> {
  if (!carimbo && pronta(arquivo)) return arquivo;
  const f = await lerReduzida(arquivo);
  const k = Math.min(1, LADO / Math.max(f.w, f.h));
  const c = document.createElement("canvas"); c.width = Math.round(f.w * k); c.height = Math.round(f.h * k);
  try {
    c.getContext("2d")!.drawImage(f.img, 0, 0, c.width, c.height);
  } finally { f.soltar(); }
  try {
    if (carimbo) await carimbar(c, carimbo).catch(() => {});
    return await new Promise<Blob>((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error("Foto inválida"))), "image/jpeg", 0.75));
  } finally { c.width = 0; c.height = 0; }
}

export type FotoPronta = { chave: string; tipo: string; tiradaEm: string; blob: Blob };
/** null = chegou; senão, a mensagem. `rede` = vale tentar de novo depois. */
export async function enviarFoto(f: FotoPronta, eventoChave: string): Promise<{ erro: string; rede: boolean; login?: boolean } | null> {
  const fd = new FormData();
  fd.set("chave", f.chave); fd.set("eventoChave", eventoChave); fd.set("tipo", f.tipo); fd.set("tiradaEm", f.tiradaEm); fd.set("arquivo", f.blob, "foto.jpg");
  try {
    const r = await fetch("/api/pdv/fotos", { method: "POST", body: fd });
    if (r.ok) return null;
    const j = await r.json().catch(() => ({}));
    return { erro: j.error ?? "A foto não foi aceita.", rede: r.status >= 500, login: r.status === 401 };
  } catch { return { erro: "Sem internet.", rede: true }; }
}
