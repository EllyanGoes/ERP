"use client";

// Captura da assinatura eletrônica: selfie (câmera frontal) e quadro de
// assinatura com o dedo (traço vetorial c/ tempo). Usado no aparelho do técnico
// (AssinaturaEpiDialog) e na página do link no celular do colaborador.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Camera, Eraser, RotateCcw } from "lucide-react";

// ── Selfie (câmera frontal; sem câmera: arquivo com capture) ───────────────
export function Selfie({ foto, onFoto }: { foto: Blob | null; onFoto: (b: Blob | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [semCamera, setSemCamera] = useState(false);
  const url = useRef<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (foto) { if (url.current) URL.revokeObjectURL(url.current); url.current = URL.createObjectURL(foto); setPreview(url.current); return; }
    setPreview(null);
    if (!navigator.mediaDevices?.getUserMedia) { setSemCamera(true); return; }
    let s: MediaStream | null = null, vivo = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 960 } }, audio: false })
      .then((m) => { if (!vivo) { m.getTracks().forEach((t) => t.stop()); return; } s = m; setStream(m); if (video.current) { video.current.srcObject = m; video.current.play().catch(() => {}); } })
      .catch(() => setSemCamera(true));
    return () => { vivo = false; s?.getTracks().forEach((t) => t.stop()); setStream(null); };
  }, [foto]);
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current); }, []);

  function capturar() {
    const v = video.current; if (!v || !v.videoWidth) return;
    const esc = Math.min(1, 720 / v.videoWidth);
    const cv = document.createElement("canvas");
    cv.width = Math.round(v.videoWidth * esc); cv.height = Math.round(v.videoHeight * esc);
    cv.getContext("2d")!.drawImage(v, 0, 0, cv.width, cv.height);
    cv.toBlob((b) => b && onFoto(b), "image/jpeg", 0.85);
  }
  async function arquivo(f: File | undefined) {
    if (!f) return;
    // Normaliza p/ JPEG reduzido (o servidor só aceita JPEG até 2,5 MB).
    const img = await createImageBitmap(f);
    const esc = Math.min(1, 720 / img.width);
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.width * esc); cv.height = Math.round(img.height * esc);
    cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
    cv.toBlob((b) => b && onFoto(b), "image/jpeg", 0.85);
  }

  if (preview) return (
    <div className="space-y-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- blob local */}
      <img src={preview} alt="Selfie" className="max-h-[40vh] rounded-lg border border-border mx-auto" />
      <div className="text-center"><Button variant="outline" size="sm" onClick={() => onFoto(null)} className="gap-1.5"><RotateCcw className="w-4 h-4" /> Tirar outra</Button></div>
    </div>
  );
  if (semCamera) return (
    <label className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground cursor-pointer hover:bg-muted/40">
      <Camera className="w-6 h-6" /> Câmera indisponível no navegador — toque para tirar a foto
      <input type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => arquivo(e.target.files?.[0])} />
    </label>
  );
  return (
    <div className="space-y-2">
      <video ref={video} playsInline muted className="max-h-[40vh] w-full rounded-lg border border-border bg-black object-contain -scale-x-100" />
      <div className="text-center"><Button onClick={capturar} disabled={!stream} className="gap-1.5"><Camera className="w-4 h-4" /> Tirar selfie</Button></div>
    </div>
  );
}

// ── Quadro de assinatura (traço vetorial c/ tempo) ─────────────────────────
type Ponto = { x: number; y: number; t: number };
export type PadHandle = { vazio: () => boolean; exportar: () => Promise<{ png: Blob; pontos: Ponto[][] } | null> };

export const PadAssinatura = forwardRef<PadHandle, { desabilitado?: boolean }>(function PadAssinatura({ desabilitado }, ref) {
  const cv = useRef<HTMLCanvasElement>(null);
  const tracos = useRef<Ponto[][]>([]);
  const inicio = useRef<number>(0);
  const desenhando = useRef(false);
  const [n, setN] = useState(0);

  const redesenhar = useCallback(() => {
    const c = cv.current; if (!c) return;
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = 2.4; g.strokeStyle = "#111";
    for (const t of tracos.current) {
      g.beginPath();
      t.forEach((p, i) => (i ? g.lineTo(p.x * r.width, p.y * r.height) : g.moveTo(p.x * r.width, p.y * r.height)));
      if (t.length === 1) g.lineTo(t[0].x * r.width + 0.1, t[0].y * r.height);
      g.stroke();
    }
  }, []);
  useEffect(() => { redesenhar(); window.addEventListener("resize", redesenhar); return () => window.removeEventListener("resize", redesenhar); }, [redesenhar]);

  const ponto = (e: React.PointerEvent): Ponto => {
    const r = cv.current!.getBoundingClientRect();
    return { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4), t: Math.round(performance.now() - inicio.current) };
  };
  function down(e: React.PointerEvent) {
    if (desabilitado) return;
    e.preventDefault(); cv.current!.setPointerCapture(e.pointerId);
    if (!tracos.current.length) inicio.current = performance.now();
    desenhando.current = true; tracos.current.push([ponto(e)]); redesenhar();
  }
  function move(e: React.PointerEvent) {
    if (!desenhando.current) return;
    e.preventDefault();
    const t = tracos.current[tracos.current.length - 1];
    t.push(ponto(e));
    const c = cv.current!, r = c.getBoundingClientRect(), g = c.getContext("2d")!;
    const a = t[t.length - 2], b = t[t.length - 1];
    g.beginPath(); g.moveTo(a.x * r.width, a.y * r.height); g.lineTo(b.x * r.width, b.y * r.height); g.stroke();
  }
  function up() { if (desenhando.current) { desenhando.current = false; setN(tracos.current.length); } }

  useImperativeHandle(ref, () => ({
    vazio: () => tracos.current.flat().length < 10,
    exportar: async () => {
      if (tracos.current.flat().length < 10) return null;
      // PNG limpo, recortado na área assinada, fundo transparente.
      const pts = tracos.current.flat(), W = 900, H = 300;
      const box = cv.current?.getBoundingClientRect();
      const ar = box && box.height ? box.width / box.height : 3; // x/y normalizados: volta à proporção real
      const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x)), minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
      const bw = Math.max(maxX - minX, 0.01), bh = Math.max(maxY - minY, 0.01);
      const esc = Math.min((W - 40) / (bw * ar), (H - 40) / bh);
      const out = document.createElement("canvas"); out.width = W; out.height = H;
      const g = out.getContext("2d")!;
      g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = 4; g.strokeStyle = "#0b1f4d";
      const ox = (W - bw * ar * esc) / 2, oy = (H - bh * esc) / 2;
      for (const t of tracos.current) {
        g.beginPath();
        t.forEach((p, i) => { const x = ox + (p.x - minX) * ar * esc, y = oy + (p.y - minY) * esc; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.stroke();
      }
      const png = await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
      return png ? { png, pontos: tracos.current } : null;
    },
  }), []);

  return (
    <div className="space-y-1.5">
      <div className="relative rounded-lg border-2 border-dashed border-border bg-white">
        <canvas ref={cv} className="block w-full h-[38vh] min-h-[180px] max-h-[320px] touch-none cursor-crosshair"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} />
        {n === 0 && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">assine aqui</span>}
        <span className="pointer-events-none absolute left-6 right-6 bottom-10 border-b border-gray-300" />
      </div>
      <button type="button" disabled={desabilitado} onClick={() => { tracos.current = []; setN(0); redesenhar(); }} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Eraser className="w-3.5 h-3.5" /> Limpar</button>
    </div>
  );
});

/** Evidências do aparelho enviadas junto (o servidor grava IP e user-agent por conta própria). */
export function evidenciasDoAparelho(geo: { lat: number; lng: number; precisao: number } | null, geoNegada: boolean) {
  return JSON.stringify({ userAgent: navigator.userAgent, tela: `${screen.width}x${screen.height}@${devicePixelRatio}`, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone, idioma: navigator.language, geo, geoNegada });
}

/** Localização opcional (negar não bloqueia). */
export function useLocalizacao(ativo: boolean) {
  const [geo, setGeo] = useState<{ lat: number; lng: number; precisao: number } | null>(null);
  const [negada, setNegada] = useState(false);
  useEffect(() => {
    if (!ativo || geo || negada || typeof navigator === "undefined" || !("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setGeo({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
      () => setNegada(true),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }, [ativo, geo, negada]);
  return { geo, negada };
}

/** CPF com máscara enquanto digita. */
export const mascaraCpf = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
};
