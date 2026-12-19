// Foto de comprovação: diminui no aparelho (lado maior de 1280 px) antes de guardar ou enviar.
export async function comprimirFoto(arquivo: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(arquivo), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error("Foto inválida"))), "image/jpeg", 0.72));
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
