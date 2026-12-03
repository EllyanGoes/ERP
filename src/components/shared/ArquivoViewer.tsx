"use client";

// Visualizador de anexo em popup (imagem ou PDF), em vez de abrir outra aba
// do navegador. Outros formatos mostram só "Baixar". Artesanal (ModalPortal +
// EscClose, sem transform) para cobrir a tela inteira mesmo dentro de outro
// popup (ex.: compra aberta no CompraPopup).
import { useState } from "react";
import { Download, ExternalLink, FileText, X } from "lucide-react";
import ModalPortal from "@/components/shared/ModalPortal";
import EscClose from "@/components/shared/EscClose";

export type ArquivoVisualizavel = { url: string; nome: string; tipo?: string | null };

function tipoDoArquivo(a: ArquivoVisualizavel): "imagem" | "pdf" | "outro" {
  const t = (a.tipo ?? "").toLowerCase();
  const ext = (a.nome || a.url).split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  if (t.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "heic", "bmp"].includes(ext)) return "imagem";
  if (t === "application/pdf" || ext === "pdf") return "pdf";
  return "outro";
}

export default function ArquivoViewer({ arquivo, onClose }: { arquivo: ArquivoVisualizavel; onClose: () => void }) {
  const tipo = tipoDoArquivo(arquivo);
  const [zoom, setZoom] = useState(false);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9500] flex items-center justify-center bg-black/70 p-[2.5vh]"
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <EscClose onClose={onClose} />
        <div role="dialog" aria-label={arquivo.nome} className="flex w-[min(1100px,95vw)] h-[95vh] flex-col overflow-hidden rounded-xl bg-background shadow-2xl ring-1 ring-foreground/10">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground" title={arquivo.nome}>{arquivo.nome}</h2>
            <a href={arquivo.url} download={arquivo.nome} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted">
              <Download className="h-3.5 w-3.5" /> Baixar
            </a>
            <a href={arquivo.url} target="_blank" rel="noreferrer" data-sem-popup className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted">
              <ExternalLink className="h-3.5 w-3.5" /> Abrir fora
            </a>
            <button type="button" onClick={onClose} title="Fechar (Esc)" className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="relative min-h-0 flex-1 overflow-auto bg-muted/40">
            {tipo === "imagem" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={arquivo.url}
                alt={arquivo.nome}
                onClick={() => setZoom((z) => !z)}
                title={zoom ? "Clique para ajustar à tela" : "Clique para ampliar"}
                className={zoom ? "max-w-none cursor-zoom-out" : "mx-auto h-full w-full object-contain cursor-zoom-in"}
              />
            ) : tipo === "pdf" ? (
              <iframe src={arquivo.url} title={arquivo.nome} className="h-full w-full border-0 bg-white" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
                <FileText className="h-10 w-10" />
                <p className="text-sm">Sem pré-visualização para este formato.</p>
                <a href={arquivo.url} download={arquivo.nome} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted">
                  <Download className="h-4 w-4" /> Baixar arquivo
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
