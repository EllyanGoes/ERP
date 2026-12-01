"use client";

// Importação em lote de XMLs fiscais (arquivo histórico): aceita centenas de
// arquivos de uma vez, envia em lotes pequenos (3 em paralelo) com contador e
// tempo restante estimado, e mostra o resumo —
// quantas emitidas, recebidas, cancelamentos e o que foi ignorado (e por quê).
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileUp, Loader2 } from "lucide-react";
import { strFromU8, unzipSync } from "fflate";

type Res = { nome: string; tipo: "EMITIDA" | "RECEBIDA" | "CTE" | "CANCELAMENTO" | "IGNORADA"; numero: string | null; novo: boolean; mensagem?: string };
// Lotes pequenos (contador anda sem travar) e 3 em paralelo (mais rápido);
// a mesma nota em dois lotes não duplica — a gravação é idempotente pela chave.
const LOTE_BYTES = 600_000;
const LOTE_ARQUIVOS = 12;
const PARALELO = 3;

function fmtTempo(seg: number) {
  if (!Number.isFinite(seg) || seg < 0) return "calculando…";
  if (seg < 60) return `${Math.max(1, Math.round(seg))} s`;
  const m = Math.floor(seg / 60), s = Math.round(seg % 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min${s ? ` ${s} s` : ""}`;
}

export default function ImportarXmlFiscal({ onConcluido, variant = "outline" }: { onConcluido: () => void; variant?: "outline" | "default" }) {
  const ref = useRef<HTMLInputElement>(null);
  const [prog, setProg] = useState<{ feitos: number; total: number; inicio: number } | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const [res, setRes] = useState<Res[] | null>(null);
  // Relógio de 1 s enquanto importa (atualiza o "falta ~X").
  useEffect(() => {
    if (!prog) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [prog]);

  async function importar(files: FileList | null) {
    if (!files?.length) return;
    // Aceita XMLs soltos e pacotes .zip (ex.: "Baixar XMLs em ZIP" do Qive/contador):
    // o .zip é aberto no navegador e só os .xml de dentro são importados.
    const lista: { name: string; text: () => Promise<string> }[] = [];
    for (const f of Array.from(files)) {
      if (/\.xml$/i.test(f.name)) lista.push(f);
      else if (/\.zip$/i.test(f.name)) {
        try {
          const ent = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (e) => /\.xml$/i.test(e.name) });
          for (const [nome, dados] of Object.entries(ent)) lista.push({ name: nome.split("/").pop() ?? nome, text: async () => strFromU8(dados) });
        } catch { /* .zip ilegível: ignora */ }
      }
    }
    if (!lista.length) return;
    const todos: Res[] = [];
    const inicio = Date.now();
    setProg({ feitos: 0, total: lista.length, inicio });
    // Monta os lotes (lendo os arquivos) e despacha com até PARALELO envios ao mesmo tempo.
    // Eventos (cancelamento, carta de correção) vão numa 2ª fase, depois de TODAS
    // as notas — assim cada evento já encontra a sua nota no arquivo.
    const notas: { nome: string; xml: string }[] = [], eventos: { nome: string; xml: string }[] = [];
    for (const f of lista) {
      const xml = await f.text();
      (/<(\w+:)?procEvento(NFe|CTe)[\s>]/.test(xml) ? eventos : notas).push({ nome: f.name, xml });
    }
    const montar = (arqs: { nome: string; xml: string }[]) => {
      const out: { nome: string; xml: string }[][] = [];
      let atual: { nome: string; xml: string }[] = [], bytes = 0;
      for (const a of arqs) {
        if (atual.length && (bytes + a.xml.length > LOTE_BYTES || atual.length >= LOTE_ARQUIVOS)) { out.push(atual); atual = []; bytes = 0; }
        atual.push(a); bytes += a.xml.length;
      }
      if (atual.length) out.push(atual);
      return out;
    };
    let lotes = montar(notas);
    let proximo = 0;
    const trabalhador = async () => {
      while (proximo < lotes.length) {
        const lote = lotes[proximo++];
        try {
          const r = await fetch("/api/fiscal/importar-xml", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ arquivos: lote }) });
          const j = await r.json().catch(() => ({}));
          if (r.ok) todos.push(...(j.data as Res[]));
          else todos.push(...lote.map((a) => ({ nome: a.nome, tipo: "IGNORADA" as const, numero: null, novo: false, mensagem: j.error ?? (r.status === 504 ? "O servidor demorou a responder — a nota pode já ter sido gravada; importe de novo para conferir (não duplica)" : `Falha (HTTP ${r.status}) — importe de novo, não duplica`) })));
        } catch {
          todos.push(...lote.map((a) => ({ nome: a.nome, tipo: "IGNORADA" as const, numero: null, novo: false, mensagem: "Falha de conexão — importe de novo, não duplica" })));
        }
        setProg((p) => p && { ...p, feitos: p.feitos + lote.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALELO, lotes.length) }, trabalhador));
    lotes = montar(eventos); proximo = 0;
    await Promise.all(Array.from({ length: Math.min(PARALELO, lotes.length) }, trabalhador));
    if (ref.current) ref.current.value = "";
    setProg(null); setRes(todos);
    onConcluido();
  }

  // Estimativa pela velocidade real (arquivos/s desde o início).
  const decorrido = prog ? (agora - prog.inicio) / 1000 : 0;
  const falta = prog && prog.feitos > 0 ? (decorrido / prog.feitos) * (prog.total - prog.feitos) : NaN;
  const pct = prog ? Math.round((prog.feitos / Math.max(1, prog.total)) * 100) : 0;
  const cont = (t: Res["tipo"], novo?: boolean) => (res ?? []).filter((r) => r.tipo === t && (novo === undefined || r.novo === novo)).length;
  const ignoradas = (res ?? []).filter((r) => r.tipo === "IGNORADA");
  return (
    <>
      <input ref={ref} type="file" accept=".xml,.zip" multiple className="hidden" onChange={(e) => importar(e.target.files)} />
      <div className="relative">
        <Button variant={variant} onClick={() => ref.current?.click()} disabled={!!prog}
          title={prog ? `Decorrido ${fmtTempo(decorrido)} · ${pct}%` : undefined}>
          {prog ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <FileUp className="w-4 h-4 mr-1.5" />}
          {prog ? `Importando ${prog.feitos}/${prog.total} · falta ${prog.feitos ? `~${fmtTempo(falta)}` : "calculando…"}` : "Importar XMLs"}
        </Button>
        {prog && (
          <div className="absolute left-0 right-0 -bottom-1.5 h-1 rounded-full bg-muted overflow-hidden" aria-hidden>
            <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      <Dialog open={!!res} onOpenChange={(v) => !v && setRes(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Importação de XMLs — {res?.length ?? 0} arquivo(s)</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
            {[
              { l: "Emitidas", v: cont("EMITIDA"), d: `${cont("EMITIDA", true)} novas · ${cont("EMITIDA", false)} já existiam` },
              { l: "Recebidas", v: cont("RECEBIDA"), d: `${cont("RECEBIDA", true)} novas · ${cont("RECEBIDA", false)} já existiam` },
              { l: "CT-e", v: cont("CTE"), d: `${cont("CTE", true)} novos · ${cont("CTE", false)} já existiam` },
              { l: "Eventos", v: cont("CANCELAMENTO"), d: "cancelamentos e CC-e" },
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
          <p className="text-xs text-muted-foreground">Nada é duplicado: cada nota é identificada pela chave de acesso — a que já estava no arquivo (importada antes ou trazida pela consulta automática da SEFAZ) só é completada. Pode selecionar XMLs soltos ou o pacote .zip inteiro (ex.: “Baixar XMLs em ZIP” do Qive).</p>
          <DialogFooter><Button onClick={() => setRes(null)}>Fechar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
