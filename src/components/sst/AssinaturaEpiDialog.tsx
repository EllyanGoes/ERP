"use client";

// Assinatura eletrônica do recebimento de EPI, na tela do tablet/celular do
// técnico. Etapas: termo → celular → código (WhatsApp) → selfie → assinatura
// com o dedo + aceite. Ao concluir o servidor gera o PDF com o protocolo, sela
// com o A1 da empresa e arquiva no GED (SST — Termo de EPI).
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Camera, CheckCircle2, Eraser, FileText, Loader2, MessageCircle, RotateCcw, ShieldCheck, Smartphone } from "lucide-react";

type Item = { id: string; data: string; tipo: string; quantidade: number; epi: string; ca: string | null; tamanho: string | null; motivo: string | null };
type Conteudo = { colaborador: { nome: string; cpf: string | null }; itens: Item[]; declaracao: string[]; ficha: { numero: number; historico: boolean } | null };
type Aberta = { id: string; codigo: string; titulo: string; conteudo: Conteudo; telefone: string };
type Resultado = { codigo: string; pdfUrl: string; selado: boolean; urlVerificacao: string; documentoId: string | null };
type Etapa = "termo" | "celular" | "codigo" | "selfie" | "assinar" | "enviando" | "pronto";

const ETAPAS: { k: Etapa; rot: string }[] = [
  { k: "termo", rot: "Termo" }, { k: "celular", rot: "Celular" }, { k: "codigo", rot: "Código" }, { k: "selfie", rot: "Selfie" }, { k: "assinar", rot: "Assinatura" },
];
const fmtTel = (v: string) => {
  const d = v.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};
const fmtData = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });

export default function AssinaturaEpiDialog({ entregaIds, onClose, onAssinado }: {
  /** Linhas a assinar (null = fechado). */
  entregaIds: string[] | null;
  onClose: () => void;
  onAssinado?: (r: Resultado) => void;
}) {
  const aberto = !!entregaIds?.length;
  const [a, setA] = useState<Aberta | null>(null);
  const [etapa, setEtapa] = useState<Etapa>("termo");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [tel, setTel] = useState("");
  const [celularMasc, setCelularMasc] = useState("");
  const [codigo, setCodigo] = useState("");
  const [espera, setEspera] = useState(0);
  const [selfie, setSelfie] = useState<Blob | null>(null);
  const [aceite, setAceite] = useState(false);
  const [geo, setGeo] = useState<{ lat: number; lng: number; precisao: number } | null>(null);
  const [geoNegada, setGeoNegada] = useState(false);
  const [res, setRes] = useState<Resultado | null>(null);
  const pad = useRef<PadHandle>(null);
  const chave = entregaIds?.join(",") ?? "";

  // Abre a assinatura no servidor quando o diálogo abre.
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    setA(null); setEtapa("termo"); setErro(""); setCodigo(""); setSelfie(null); setAceite(false); setRes(null); setGeo(null); setGeoNegada(false);
    fetch("/api/sst/assinaturas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entregaIds: chave.split(",") }) })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!vivo) return; if (!r.ok) { setErro(j.error || "Erro ao abrir a assinatura"); return; } setA(j.data); setTel(fmtTel(j.data.telefone ?? "")); })
      .catch(() => vivo && setErro("Sem conexão."));
    return () => { vivo = false; };
  }, [chave]);

  useEffect(() => { if (espera <= 0) return; const t = setTimeout(() => setEspera((s) => s - 1), 1000); return () => clearTimeout(t); }, [espera]);

  // Localização: pedida ao chegar na assinatura (opcional — negar não bloqueia).
  useEffect(() => {
    if (etapa !== "assinar" || geo || geoNegada || !("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setGeo({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
      () => setGeoNegada(true),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }, [etapa, geo, geoNegada]);

  const fechar = useCallback(() => {
    // Pendente abandonada é cancelada (fica na trilha).
    if (a && etapa !== "pronto") fetch(`/api/sst/assinaturas/${a.id}`, { method: "DELETE" }).catch(() => {});
    onClose();
  }, [a, etapa, onClose]);

  async function post(url: string, body: unknown) {
    setOcupado(true); setErro("");
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    setOcupado(false);
    if (!r?.ok) { setErro(j.error || "Erro"); return null; }
    return j;
  }
  async function enviarCodigo() {
    if (!a) return;
    const j = await post(`/api/sst/assinaturas/${a.id}/codigo`, { telefone: tel });
    if (!j) return;
    setCelularMasc(j.celular); setEspera(j.reenviarEm ?? 60); setCodigo(""); setEtapa("codigo");
  }
  async function validar() {
    if (!a) return;
    const j = await post(`/api/sst/assinaturas/${a.id}/validar`, { codigo });
    if (j) setEtapa("selfie");
  }
  async function concluir() {
    if (!a || !selfie) return;
    if (!pad.current || pad.current.vazio()) { setErro("Peça ao colaborador para assinar no quadro."); return; }
    if (!aceite) { setErro("Marque o aceite antes de concluir."); return; }
    const t = await pad.current.exportar();
    if (!t) { setErro("Assinatura muito curta: assine de novo."); return; }
    setEtapa("enviando"); setErro("");
    const fd = new FormData();
    fd.set("selfie", new File([selfie], "selfie.jpg", { type: "image/jpeg" }));
    fd.set("traco", new File([t.png], "traco.png", { type: "image/png" }));
    fd.set("tracoPontos", JSON.stringify(t.pontos));
    fd.set("aceite", "1");
    fd.set("evidencias", JSON.stringify({ userAgent: navigator.userAgent, tela: `${screen.width}x${screen.height}@${devicePixelRatio}`, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone, idioma: navigator.language, geo, geoNegada }));
    const r = await fetch(`/api/sst/assinaturas/${a.id}/concluir`, { method: "POST", body: fd }).catch(() => null);
    const j = await r?.json().catch(() => ({})) ?? {};
    if (!r?.ok) { setErro(j.error || "Erro ao concluir"); setEtapa("assinar"); return; }
    setRes(j.data); setEtapa("pronto"); onAssinado?.(j.data);
  }

  const c = a?.conteudo;
  const idx = ETAPAS.findIndex((e) => e.k === etapa);

  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o && etapa !== "enviando") fechar(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[96vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-primary" /> Assinatura eletrônica — recebimento de EPI</DialogTitle></DialogHeader>

        {etapa !== "pronto" && (
          <ol className="flex items-center gap-1 text-xs">
            {ETAPAS.map((e, i) => (
              <li key={e.k} className="flex items-center gap-1">
                <span className={cn("rounded-full px-2 py-0.5 border", i < idx || etapa === "enviando" ? "border-success/40 bg-success/10 text-success" : i === idx ? "border-primary bg-primary/10 text-primary font-medium" : "border-border text-muted-foreground")}>{i + 1}. {e.rot}</span>
                {i < ETAPAS.length - 1 && <span className="text-muted-foreground">›</span>}
              </li>
            ))}
          </ol>
        )}

        {!a && !erro && <div className="flex items-center gap-2 py-10 justify-center text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Preparando o documento…</div>}

        {c && etapa === "termo" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Entregue o aparelho ao colaborador para ele ler o termo. Depois ele confirma o celular, recebe um código no WhatsApp, tira uma selfie e assina com o dedo.</p>
            <div className="rounded-lg border border-border max-h-[42vh] overflow-y-auto p-3 space-y-2 text-[13px] leading-relaxed text-foreground bg-muted/20">
              {c.declaracao.map((d, i) => <p key={i}>{d}</p>)}
            </div>
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground"><tr><th className="text-left py-1">Data</th><th className="text-left py-1">EPI</th><th className="text-left py-1">CA</th><th className="text-left py-1">Tam./cor</th><th className="text-right py-1">Qtd.</th></tr></thead>
              <tbody>
                {c.itens.map((i) => (
                  <tr key={i.id} className="border-t border-border/60">
                    <td className="py-1.5 text-muted-foreground">{fmtData(i.data)}</td>
                    <td className="py-1.5 text-foreground">{i.epi}{i.tipo === "TROCA" ? " (troca)" : i.tipo === "DEVOLUCAO" ? " (devolução)" : ""}</td>
                    <td className="py-1.5 text-muted-foreground">{i.ca ?? "—"}</td>
                    <td className="py-1.5 text-muted-foreground">{i.tamanho ?? "—"}</td>
                    <td className="py-1.5 text-right tabular-nums">{i.quantidade}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <DialogFooter><Button variant="outline" onClick={fechar}>Cancelar</Button><Button onClick={() => setEtapa("celular")}>Li o termo — continuar</Button></DialogFooter>
          </div>
        )}

        {c && etapa === "celular" && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
              <Smartphone className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div><p className="font-medium text-foreground">{c.colaborador.nome}, confirme o SEU celular.</p>
                <p className="text-muted-foreground mt-0.5">O código chega no WhatsApp desse número. Ele é a sua assinatura: só você deve ver.</p></div>
            </div>
            <div className="max-w-xs"><Input inputMode="tel" autoComplete="tel" placeholder="(96) 99999-9999" value={tel} onChange={(e) => setTel(fmtTel(e.target.value))} className="text-lg tracking-wide" /></div>
            <DialogFooter><Button variant="outline" onClick={() => setEtapa("termo")}>Voltar</Button>
              <Button onClick={enviarCodigo} disabled={ocupado || tel.replace(/\D/g, "").length !== 11} className="gap-1.5">{ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />} Enviar código pelo WhatsApp</Button></DialogFooter>
          </div>
        )}

        {c && etapa === "codigo" && (
          <div className="space-y-4">
            <p className="text-sm text-foreground">Código enviado para <b>{celularMasc}</b>. Digite os 6 números que chegaram no WhatsApp.</p>
            <Input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onKeyDown={(e) => { if (e.key === "Enter" && codigo.length === 6) validar(); }} className="max-w-[12rem] text-center text-2xl tracking-[0.5em] font-mono" />
            <div className="text-xs text-muted-foreground">
              {espera > 0 ? <>Não chegou? Reenviar em {espera}s.</> : <button type="button" onClick={enviarCodigo} disabled={ocupado} className="text-info hover:underline">Reenviar código</button>}
              {" · "}<button type="button" onClick={() => setEtapa("celular")} className="text-info hover:underline">Trocar número</button>
            </div>
            <DialogFooter><Button onClick={validar} disabled={ocupado || codigo.length !== 6} className="gap-1.5">{ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Confirmar código</Button></DialogFooter>
          </div>
        )}

        {c && etapa === "selfie" && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">Agora uma selfie do colaborador, com o rosto bem visível.</p>
            <Selfie foto={selfie} onFoto={setSelfie} />
            <DialogFooter><Button onClick={() => setEtapa("assinar")} disabled={!selfie}>Continuar</Button></DialogFooter>
          </div>
        )}

        {c && (etapa === "assinar" || etapa === "enviando") && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">{c.colaborador.nome}, assine com o dedo no quadro abaixo.</p>
            <PadAssinatura ref={pad} desabilitado={etapa === "enviando"} />
            <label className="flex items-start gap-2 text-sm text-foreground cursor-pointer">
              <input type="checkbox" className="mt-1" checked={aceite} onChange={(e) => setAceite(e.target.checked)} disabled={etapa === "enviando"} />
              <span>Li e concordo com o termo de recebimento dos {c.itens.length} item(ns) acima e assino eletronicamente. Autorizo o registro da minha selfie, assinatura, celular, data/hora, aparelho e localização como prova desta assinatura (LGPD, art. 7º, II, e art. 11, II, “a” — cumprimento da NR-06).</span>
            </label>
            <p className="text-[11px] text-muted-foreground">{geo ? `Localização registrada (precisão ~${Math.round(geo.precisao)} m).` : geoNegada ? "Localização não autorizada pelo aparelho — a assinatura segue sem ela." : "Obtendo localização…"}</p>
            <DialogFooter><Button variant="outline" onClick={() => setEtapa("selfie")} disabled={etapa === "enviando"}>Voltar</Button>
              <Button onClick={concluir} disabled={etapa === "enviando" || !aceite} className="gap-1.5">{etapa === "enviando" ? <><Loader2 className="w-4 h-4 animate-spin" /> Gerando o documento…</> : <><ShieldCheck className="w-4 h-4" /> Assinar</>}</Button></DialogFooter>
          </div>
        )}

        {etapa === "pronto" && res && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-success/30 bg-success/5 p-3">
              <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
              <div className="text-sm"><p className="font-medium text-foreground">Assinado eletronicamente.</p>
                <p className="text-muted-foreground mt-0.5">Código de verificação <b className="font-mono text-foreground">{res.codigo}</b>. {res.selado ? "PDF selado com o certificado digital da empresa." : "Sem selo ICP-Brasil: o certificado A1 da empresa não está configurado."} O termo foi arquivado no GED (SST — Termo de EPI).</p></div>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <a href={res.pdfUrl} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1.5 text-info hover:underline"><FileText className="w-4 h-4" /> Abrir o PDF assinado</a>
              <a href={res.urlVerificacao} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1.5 text-info hover:underline"><ShieldCheck className="w-4 h-4" /> Página de verificação</a>
            </div>
            <DialogFooter><Button onClick={onClose}>Concluir</Button></DialogFooter>
          </div>
        )}

        {erro && <p className="text-sm text-danger">{erro}</p>}
        {erro && !a && <DialogFooter><Button variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

// ── Selfie (câmera frontal; sem câmera: arquivo com capture) ───────────────
function Selfie({ foto, onFoto }: { foto: Blob | null; onFoto: (b: Blob | null) => void }) {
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
type PadHandle = { vazio: () => boolean; exportar: () => Promise<{ png: Blob; pontos: Ponto[][] } | null> };

const PadAssinatura = forwardRef<PadHandle, { desabilitado?: boolean }>(function PadAssinatura({ desabilitado }, ref) {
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
