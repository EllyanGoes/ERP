"use client";

// Importação em lote de XMLs fiscais (arquivo histórico): aceita centenas de
// arquivos de uma vez, envia em partes de ~2,5 MB e mostra o resumo —
// quantas emitidas, recebidas, cancelamentos e o que foi ignorado (e por quê).
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileUp, Loader2 } from "lucide-react";

type Res = { nome: string; tipo: "EMITIDA" | "RECEBIDA" | "CTE" | "CANCELAMENTO" | "IGNORADA"; numero: string | null; novo: boolean; mensagem?: string };
const LOTE_BYTES = 2_500_000;

export default function ImportarXmlFiscal({ onConcluido, variant = "outline" }: { onConcluido: () => void; variant?: "outline" | "default" }) {
  const ref = useRef<HTMLInputElement>(null);
  const [prog, setProg] = useState<{ feitos: number; total: number } | null>(null);
  const [res, setRes] = useState<Res[] | null>(null);

  async function importar(files: FileList | null) {
    if (!files?.length) return;
    const lista = Array.from(files).filter((f) => /\.xml$/i.test(f.name));
    const todos: Res[] = [];
    setProg({ feitos: 0, total: lista.length });
    let lote: { nome: string; xml: string }[] = [];
    let bytes = 0;
    const enviar = async () => {
      if (!lote.length) return;
      const r = await fetch("/api/fiscal/importar-xml", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ arquivos: lote }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) todos.push(...(j.data as Res[]));
      else todos.push(...lote.map((a) => ({ nome: a.nome, tipo: "IGNORADA" as const, numero: null, novo: false, mensagem: j.error ?? `Falha (HTTP ${r.status})` })));
      setProg((p) => p && { ...p, feitos: p.feitos + lote.length });
      lote = []; bytes = 0;
    };
    for (const f of lista) {
      const xml = await f.text();
      if (bytes + xml.length > LOTE_BYTES) await enviar();
      lote.push({ nome: f.name, xml }); bytes += xml.length;
    }
    await enviar();
    if (ref.current) ref.current.value = "";
    setProg(null); setRes(todos);
    onConcluido();
  }

  const cont = (t: Res["tipo"], novo?: boolean) => (res ?? []).filter((r) => r.tipo === t && (novo === undefined || r.novo === novo)).length;
  const ignoradas = (res ?? []).filter((r) => r.tipo === "IGNORADA");
  return (
    <>
      <input ref={ref} type="file" accept=".xml" multiple className="hidden" onChange={(e) => importar(e.target.files)} />
      <Button variant={variant} onClick={() => ref.current?.click()} disabled={!!prog}>
        {prog ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <FileUp className="w-4 h-4 mr-1.5" />}
        {prog ? `Importando ${prog.feitos}/${prog.total}…` : "Importar XMLs"}
      </Button>
      <Dialog open={!!res} onOpenChange={(v) => !v && setRes(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Importação de XMLs — {res?.length ?? 0} arquivo(s)</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
            {[
              { l: "Emitidas", v: cont("EMITIDA"), d: `${cont("EMITIDA", true)} novas · ${cont("EMITIDA", false)} já existiam` },
              { l: "Recebidas", v: cont("RECEBIDA"), d: `${cont("RECEBIDA", true)} novas · ${cont("RECEBIDA", false)} já existiam` },
              { l: "CT-e", v: cont("CTE"), d: `${cont("CTE", true)} novos · ${cont("CTE", false)} já existiam` },
              { l: "Cancelamentos", v: cont("CANCELAMENTO"), d: "aplicados" },
              { l: "Ignorados", v: ignoradas.length, d: "ver abaixo" },
            ].map((c) => (
              <div key={c.l} className="rounded-lg border border-border px-3 py-2">
                <p className="text-xs text-muted-foreground">{c.l}</p>
                <p className="text-xl font-semibold tabular-nums">{c.v}</p>
                <p className="text-xs text-muted-foreground">{c.d}</p>
              </div>
            ))}
          </div>
          {ignoradas.length > 0 && (
            <div className="max-h-60 overflow-auto border border-border rounded-lg divide-y divide-border text-xs">
              {ignoradas.map((r, i) => <p key={i} className="px-3 py-1.5"><span className="font-medium">{r.nome}</span> — <span className="text-muted-foreground">{r.mensagem}</span></p>)}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Nada é duplicado: cada nota é identificada pela chave de acesso — a que já estava no arquivo (importada antes ou trazida pela consulta automática da SEFAZ) só é completada. Arquivo .zip: descompacte e selecione os XMLs.</p>
          <DialogFooter><Button onClick={() => setRes(null)}>Fechar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
