"use client";

// Comprovante do Documento de Entrada: foto/scan do cupom, NF em papel,
// orçamento ou recibo. Obrigatório para concluir quando a entrada não tem o
// XML da NF-e (regra em lib/comprovante-entrada). No computador: arrastar e
// soltar (PDF da scaneadora) ou "Enviar arquivo"; "Tirar foto" só aparece em
// celular/tablet. Fotos são reduzidas no navegador antes de subir (limite da Vercel).
import { useEffect, useRef, useState } from "react";
import { Camera, FileText, Loader2, Paperclip, Trash2, CheckCircle2, AlertTriangle } from "lucide-react";
import SelectMenu from "@/components/shared/SelectMenu";
import ArquivoViewer, { type ArquivoVisualizavel } from "@/components/shared/ArquivoViewer";
import { cn } from "@/lib/utils";

type Anexo = { id: string; tipoDocumento: string; nome: string; url: string; tamanho: number; tipo: string; criadoPor: string | null; createdAt: string };

const TIPOS = [
  { value: "CUPOM", label: "Cupom fiscal" },
  { value: "NF", label: "Nota fiscal (papel/DANFE)" },
  { value: "ORCAMENTO", label: "Orçamento" },
  { value: "RECIBO", label: "Recibo" },
  { value: "OUTRO", label: "Outro" },
];
const rotulo = (v: string) => TIPOS.find((t) => t.value === v)?.label ?? v;

/** Reduz a foto (lado maior ≤ 2000 px, JPEG 0,82) — scans/PDF passam direto. */
async function reduzirImagem(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 900 * 1024) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const esc = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * esc); c.height = Math.round(bmp.height * esc);
  c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
  const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

export default function ComprovantesEntrada({ conferenciaId, temXml, editavel = true, onMudou }: {
  conferenciaId: string;
  /** Entrada com XML da NF-e: o comprovante fica opcional. */
  temXml: boolean;
  editavel?: boolean;
  onMudou?: (qtd: number) => void;
}) {
  const [anexos, setAnexos] = useState<Anexo[] | null>(null);
  const [tipoDoc, setTipoDoc] = useState("CUPOM");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [vendo, setVendo] = useState<ArquivoVisualizavel | null>(null);
  const [arrastando, setArrastando] = useState(false);
  // Câmera só faz sentido em aparelho de toque (celular/tablet).
  const [toque, setToque] = useState(false);
  useEffect(() => { setToque(typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches); }, []);
  const fotoRef = useRef<HTMLInputElement>(null);
  const arqRef = useRef<HTMLInputElement>(null);
  const base = `/api/suprimentos/conferencias/${conferenciaId}/anexos`;

  async function carregar() {
    const j = await fetch(base).then((r) => r.json()).catch(() => ({ data: [] }));
    const lista: Anexo[] = j.data ?? [];
    setAnexos(lista); onMudou?.(lista.length);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { carregar(); }, [conferenciaId]);

  async function enviar(files: FileList | null) {
    if (!files?.length) return;
    setErro(""); setEnviando(true);
    for (const f of Array.from(files)) {
      const arq = await reduzirImagem(f);
      const fd = new FormData(); fd.append("file", arq); fd.append("tipoDocumento", tipoDoc);
      const r = await fetch(base, { method: "POST", body: fd }).catch(() => null);
      if (!r || !r.ok) { setErro((r ? (await r.json().catch(() => ({}))).error : null) ?? `Falha ao enviar ${f.name}`); break; }
    }
    setEnviando(false);
    if (fotoRef.current) fotoRef.current.value = "";
    if (arqRef.current) arqRef.current.value = "";
    carregar();
  }

  async function remover(a: Anexo) {
    setErro("");
    const r = await fetch(`${base}?anexoId=${a.id}`, { method: "DELETE" }).catch(() => null);
    if (!r || !r.ok) { setErro((r ? (await r.json().catch(() => ({}))).error : null) ?? "Falha ao excluir"); return; }
    carregar();
  }

  const qtd = anexos?.length ?? 0;
  return (
    <div className="space-y-3">
      <div className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-sm",
        qtd > 0 ? "bg-success/10 text-success" : temXml ? "bg-muted text-muted-foreground" : "bg-warning/10 text-warning")}>
        {qtd > 0 ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}
        <span>
          {qtd > 0 ? `${qtd} comprovante${qtd > 1 ? "s" : ""} anexado${qtd > 1 ? "s" : ""}.`
            : temXml ? "Entrada com XML da NF-e — o anexo é opcional."
            : "Obrigatório para concluir: anexe a foto ou o scan do cupom, da nota em papel, do orçamento ou do recibo."}
        </span>
      </div>

      {editavel && (
        <div
          onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); enviar(e.dataTransfer.files); }}
          className={cn("flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed px-3 py-2.5 transition-colors",
            arrastando ? "border-info bg-info/5" : "border-border")}
        >
          <div className="w-52"><SelectMenu value={tipoDoc} options={TIPOS} onChange={setTipoDoc} /></div>
          <input ref={fotoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => enviar(e.target.files)} />
          <input ref={arqRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => enviar(e.target.files)} />
          {toque && (
            <button type="button" disabled={enviando} onClick={() => fotoRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card text-sm hover:bg-muted disabled:opacity-50">
              <Camera className="w-4 h-4" /> Tirar foto
            </button>
          )}
          <button type="button" disabled={enviando} onClick={() => arqRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card text-sm hover:bg-muted disabled:opacity-50">
            <Paperclip className="w-4 h-4" /> Enviar arquivo
          </button>
          {!toque && !enviando && <span className="text-xs text-muted-foreground">ou arraste o PDF/imagem do scanner para cá</span>}
          {enviando && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Enviando…</span>}
        </div>
      )}
      {erro && <p className="text-sm text-danger">{erro}</p>}
      {vendo && <ArquivoViewer arquivo={vendo} onClose={() => setVendo(null)} />}

      {anexos === null ? <p className="text-xs text-muted-foreground">Carregando…</p> : anexos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {anexos.map((a) => (
            <div key={a.id} className="group relative w-36 rounded-lg border border-border bg-card overflow-hidden">
              <button type="button" onClick={() => setVendo({ url: a.url, nome: a.nome, tipo: a.tipo })} title={a.nome} className="block h-24 w-full bg-muted">
                {a.tipo.startsWith("image/")
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={a.url} alt={a.nome} className="h-full w-full object-cover" />
                  : <span className="flex h-full items-center justify-center"><FileText className="w-8 h-8 text-muted-foreground" /></span>}
              </button>
              <div className="px-2 py-1 text-[11px] leading-tight">
                <p className="font-medium truncate">{rotulo(a.tipoDocumento)}</p>
                <p className="text-muted-foreground truncate">{a.criadoPor ?? ""} · {new Date(a.createdAt).toLocaleDateString("pt-BR")}</p>
              </div>
              {editavel && (
                <button type="button" title="Excluir" onClick={() => remover(a)}
                  className="absolute top-1 right-1 h-6 w-6 inline-flex items-center justify-center rounded-md bg-card/90 border border-border text-danger opacity-0 group-hover:opacity-100">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
