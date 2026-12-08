"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, FileSearch, Loader2, ShieldCheck, ShieldX, XCircle } from "lucide-react";

type Dados = {
  codigo: string; titulo: string; status: string; empresa: string | null; signatario: string; cpf: string;
  assinadoEm: string | null; canceladoEm: string | null; pdfHash: string | null; conteudoHash: string; seloTitular: string | null; trilhaIntegra: boolean;
};
const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

async function sha256Hex(f: File) {
  const h = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function VerificarAssinatura({ codigo }: { codigo: string }) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [conf, setConf] = useState<{ nome: string; ok: boolean } | null>(null);
  const [calc, setCalc] = useState(false);

  useEffect(() => {
    fetch(`/api/publico/assinatura/${encodeURIComponent(codigo)}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error || "Código não encontrado."); else setD(j.data);
    }).catch(() => setErro("Sem conexão."));
  }, [codigo]);

  async function conferir(f: File | undefined) {
    if (!f || !d?.pdfHash) return;
    setCalc(true);
    const h = await sha256Hex(f);
    setCalc(false);
    setConf({ nome: f.name, ok: h === d.pdfHash });
  }

  const valida = d?.status === "ASSINADA" && d.trilhaIntegra;
  return (
    <main className="min-h-screen bg-muted/30 flex items-start justify-center p-4 sm:p-10">
      <div className="w-full max-w-xl rounded-xl border border-border bg-card shadow-sm p-6 space-y-5">
        <div className="flex items-center gap-2 text-foreground"><ShieldCheck className="w-6 h-6 text-primary" /><h1 className="text-lg font-semibold">Verificação de assinatura eletrônica</h1></div>
        {!d && !erro && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Consultando…</p>}
        {erro && <p className="flex items-center gap-2 text-sm text-danger"><XCircle className="w-4 h-4" /> {erro}</p>}
        {d && (
          <>
            <div className={valida ? "flex items-start gap-2 rounded-lg border border-success/30 bg-success/5 p-3" : "flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 p-3"}>
              {valida ? <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" /> : <ShieldX className="w-5 h-5 text-danger shrink-0 mt-0.5" />}
              <p className="text-sm text-foreground">{valida ? "Documento assinado eletronicamente e registrado." : d.status === "CANCELADA" ? "Esta assinatura foi cancelada e não tem validade." : d.status === "PENDENTE" ? "Esta assinatura não foi concluída." : "A trilha de auditoria desta assinatura não confere."}</p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">Documento</dt><dd className="text-foreground">{d.titulo}</dd>
              {d.empresa && <><dt className="text-muted-foreground">Empresa</dt><dd className="text-foreground">{d.empresa}</dd></>}
              <dt className="text-muted-foreground">Signatário</dt><dd className="text-foreground">{d.signatario} · CPF {d.cpf}</dd>
              {d.assinadoEm && <><dt className="text-muted-foreground">Assinado em</dt><dd className="text-foreground">{fmt(d.assinadoEm)} (Brasília)</dd></>}
              <dt className="text-muted-foreground">Código</dt><dd className="font-mono text-foreground">{d.codigo}</dd>
              <dt className="text-muted-foreground">Selo digital</dt><dd className="text-foreground">{d.seloTitular ? `ICP-Brasil — ${d.seloTitular}` : "sem selo ICP-Brasil"}</dd>
              {d.pdfHash && <><dt className="text-muted-foreground">SHA-256 do PDF</dt><dd className="font-mono text-[11px] break-all text-foreground">{d.pdfHash}</dd></>}
            </dl>
            {d.pdfHash && valida && (
              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-sm text-foreground">Confira se o seu arquivo é o original (o arquivo não sai do seu computador):</p>
                <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground cursor-pointer hover:bg-muted/40">
                  {calc ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />} Escolher o PDF para conferir
                  <input type="file" accept="application/pdf" className="hidden" onChange={(e) => conferir(e.target.files?.[0])} />
                </label>
                {conf && (conf.ok
                  ? <p className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="w-4 h-4" /> “{conf.nome}” é idêntico ao documento assinado.</p>
                  : <p className="flex items-center gap-2 text-sm text-danger"><XCircle className="w-4 h-4" /> “{conf.nome}” NÃO é o documento assinado (foi alterado ou é outro arquivo).</p>)}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
