"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";

// Leitor de QR pela câmera traseira. Usa o BarcodeDetector nativo quando o
// navegador tem (Chrome/Android) e o jsQR nos demais (Safari/iPhone). Sem
// acesso à câmera, dá para tirar uma foto da etiqueta e ler dela.

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type Leitor = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => Promise<string | null>;

async function criarLeitor(): Promise<Leitor> {
  const BD = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (BD) {
    try {
      const formatos = (await BD.getSupportedFormats?.()) ?? ["qr_code"];
      if (formatos.includes("qr_code")) {
        const det = new BD({ formats: ["qr_code"] });
        return async (_ctx, canvas) => (await det.detect(canvas))[0]?.rawValue ?? null;
      }
    } catch { /* cai no jsQR */ }
  }
  const jsQR = (await import("jsqr")).default;
  return async (ctx, canvas) => {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

function desenhar(fonte: CanvasImageSource, w: number, h: number, canvas: HTMLCanvasElement) {
  const escala = Math.min(1, 800 / Math.max(w, h));
  canvas.width = Math.round(w * escala);
  canvas.height = Math.round(h * escala);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height);
  return ctx;
}

export default function LeitorQR({ onLer, onFechar, titulo = "Aponte para o QR da etiqueta" }: {
  onLer: (texto: string) => void;
  onFechar: () => void;
  titulo?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [estado, setEstado] = useState<"abrindo" | "lendo" | "sem-camera">("abrindo");
  const [msg, setMsg] = useState("");
  const lidoRef = useRef(false);
  const onLerRef = useRef(onLer);
  onLerRef.current = onLer;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let parar = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement("canvas");

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setEstado("sem-camera"); setMsg("Este navegador não libera a câmera aqui."); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (e) {
        const nome = e instanceof DOMException ? e.name : "";
        setEstado("sem-camera");
        setMsg(nome === "NotAllowedError" ? "A câmera foi bloqueada. Libere nas configurações do navegador ou tire uma foto da etiqueta." : "Não foi possível abrir a câmera.");
        return;
      }
      if (parar) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});
      setEstado("lendo");
      const ler = await criarLeitor();
      const passo = async () => {
        if (parar || lidoRef.current) return;
        if (v.readyState >= 2 && v.videoWidth) {
          const ctx = desenhar(v, v.videoWidth, v.videoHeight, canvas);
          const txt = await ler(ctx, canvas).catch(() => null);
          if (txt && !lidoRef.current) { lidoRef.current = true; navigator.vibrate?.(60); onLerRef.current(txt); return; }
        }
        timer = setTimeout(passo, 180);
      };
      passo();
    })();

    return () => {
      parar = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function lerDaFoto(file: File | undefined) {
    if (!file) return;
    setMsg("Lendo a foto…");
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const canvas = document.createElement("canvas");
      const ctx = desenhar(bmp, bmp.width, bmp.height, canvas);
      const txt = await (await criarLeitor())(ctx, canvas);
      if (txt) { lidoRef.current = true; onLerRef.current(txt); } else setMsg("Não achei um QR na foto. Tente de mais perto, com luz.");
    } catch {
      setMsg("Não deu para ler a foto.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center gap-2 p-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <p className="flex-1 font-medium">{titulo}</p>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 active:bg-white/20">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
        {estado === "lendo" && <div className="relative h-64 w-64 rounded-3xl border-4 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" aria-hidden />}
        {estado === "abrindo" && <Loader2 className="h-8 w-8 animate-spin" />}
        {estado === "sem-camera" && <p className="relative max-w-xs px-6 text-center text-sm text-white/90">{msg}</p>}
      </div>
      <div className="space-y-3 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        {estado !== "sem-camera" && msg && <p className="text-center text-sm text-white/90">{msg}</p>}
        <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-white/10 font-medium active:bg-white/20">
          <Camera className="h-5 w-5" /> Tirar foto da etiqueta
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => lerDaFoto(e.target.files?.[0])} />
        </label>
      </div>
    </div>
  );
}

/** Token da etiqueta a partir do texto lido (URL …/ativo/<token> ou o próprio código). */
export function tokenDoQR(texto: string): string | null {
  const t = texto.trim();
  const m = t.match(/\/ativo\/([a-f0-9]{16,64})(?:[/?#]|$)/i);
  if (m) return m[1];
  return /^[a-f0-9]{16,64}$/i.test(t) ? t : null;
}
