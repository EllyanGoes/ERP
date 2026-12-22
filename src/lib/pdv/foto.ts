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

export async function comprimirFoto(arquivo: Blob): Promise<Blob> {
  if (pronta(arquivo)) return arquivo;
  const f = await lerReduzida(arquivo);
  const k = Math.min(1, LADO / Math.max(f.w, f.h));
  const c = document.createElement("canvas"); c.width = Math.round(f.w * k); c.height = Math.round(f.h * k);
  try {
    c.getContext("2d")!.drawImage(f.img, 0, 0, c.width, c.height);
  } finally { f.soltar(); }
  try {
    return await new Promise<Blob>((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error("Foto inválida"))), "image/jpeg", 0.72));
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
