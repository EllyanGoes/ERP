"use client";

// Assistente "Completar pelas NF-e": usa os emitentes das notas recebidas
// (arquivo fiscal) para (1) completar fornecedores com CNPJ — só campos
// vazios; (2) achar o CNPJ de fornecedores sem documento pelo nome (exato =
// pré-marcado; parecido = escolher); (3) cadastrar emitentes ainda sem cadastro.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { FileCheck2, Loader2 } from "lucide-react";

type Diag = {
  totais: { fornecedores: number; semDocumento: number; completar: number; exatos: number; sugestoes: number; semCadastro: number };
  completar: { fornecedorId: string; nome: string; cnpj: string }[];
  exatos: { fornecedorId: string; nome: string; cnpj: string; emitente: string; notas: number }[];
  sugestoes: { fornecedorId: string; nome: string; candidatos: { cnpj: string; nome: string; notas: number; score: number }[] }[];
  semCadastro: { cnpj: string; nome: string; notas: number; valor: number; ultima: string | null }[];
};
const doc = (d: string) => d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function CompletarFornecedoresNfe({ onConcluido }: { onConcluido: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [d, setD] = useState<Diag | null>(null);
  const [aba, setAba] = useState<"exatos" | "sugestoes" | "novos" | "completar">("exatos");
  const [marcExatos, setMarcExatos] = useState<Set<string>>(new Set());
  const [escolha, setEscolha] = useState<Record<string, string>>({});
  const [marcNovos, setMarcNovos] = useState<Set<string>>(new Set());
  const [marcCompletar, setMarcCompletar] = useState<Set<string>>(new Set());
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);

  useEffect(() => {
    if (!aberto) return;
    setD(null); setResultado(null);
    fetch("/api/suprimentos/fornecedores/conciliar-nfe").then((r) => r.json()).then((j) => {
      const x: Diag = j.data;
      setD(x);
      setMarcExatos(new Set(x.exatos.map((e) => e.fornecedorId)));
      setMarcCompletar(new Set(x.completar.map((e) => e.fornecedorId)));
      setMarcNovos(new Set());
      setEscolha({});
      setAba(x.exatos.length ? "exatos" : x.completar.length ? "completar" : x.sugestoes.length ? "sugestoes" : "novos");
    }).catch(() => setResultado("Falha ao analisar os cadastros."));
  }, [aberto]);

  const total = marcExatos.size + Object.values(escolha).filter(Boolean).length + marcNovos.size + marcCompletar.size;
  async function aplicar() {
    if (!d) return;
    const acoes = [
      ...d.completar.filter((e) => marcCompletar.has(e.fornecedorId)).map((e) => ({ tipo: "completar", fornecedorId: e.fornecedorId, cnpj: e.cnpj })),
      ...d.exatos.filter((e) => marcExatos.has(e.fornecedorId)).map((e) => ({ tipo: "completar", fornecedorId: e.fornecedorId, cnpj: e.cnpj })),
      ...Object.entries(escolha).filter(([, c]) => c).map(([fornecedorId, cnpj]) => ({ tipo: "completar", fornecedorId, cnpj })),
      ...Array.from(marcNovos).map((cnpj) => ({ tipo: "criar", cnpj })),
    ];
    setSalvando(true);
    const r = await fetch("/api/suprimentos/fornecedores/conciliar-nfe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acoes }) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setResultado(j.error ?? "Falha ao aplicar."); return; }
    const x = j.data;
    setResultado(`${x.completados} fornecedor(es) completado(s), ${x.criados} cadastrado(s).${x.falhas.length ? ` Não aplicados: ${x.falhas.slice(0, 6).join(" · ")}` : ""}`);
    onConcluido();
  }

  const alterna = (s: Set<string>, set: (v: Set<string>) => void, k: string) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); set(n); };
  const Aba = ({ k, rot, n }: { k: typeof aba; rot: string; n: number }) => (
    <button onClick={() => setAba(k)} className={cn("px-3 py-1.5 rounded-full text-sm", aba === k ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>{rot} <span className="text-xs tabular-nums">({n})</span></button>
  );
  return (
    <>
      <Button variant="outline" onClick={() => setAberto(true)}><FileCheck2 className="w-4 h-4 mr-2" /> Completar pelas NF-e</Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-3xl max-h-[88vh] flex flex-col">
          <DialogHeader><DialogTitle>Completar cadastros pelas NF-e recebidas</DialogTitle></DialogHeader>
          {!d && !resultado && <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
          {d && (
            <>
              <p className="text-sm text-muted-foreground">
                {d.totais.fornecedores} fornecedores, {d.totais.semDocumento} sem CPF/CNPJ. Os dados (CNPJ, IE, endereço, telefone) vêm do XML mais recente
                de cada emitente. <b className="text-foreground">Nada é sobrescrito</b> — só campos vazios são preenchidos.
              </p>
              <div className="flex flex-wrap gap-1">
                <Aba k="exatos" rot="Sem CNPJ — nome idêntico" n={d.exatos.length} />
                <Aba k="sugestoes" rot="Sem CNPJ — nome parecido" n={d.sugestoes.length} />
                <Aba k="completar" rot="Com CNPJ — completar dados" n={d.completar.length} />
                <Aba k="novos" rot="Emitentes sem cadastro" n={d.semCadastro.length} />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto border border-border rounded-lg divide-y divide-border text-sm">
                {aba === "exatos" && (d.exatos.length ? d.exatos.map((e) => (
                  <label key={e.fornecedorId} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40">
                    <input type="checkbox" className="rounded" checked={marcExatos.has(e.fornecedorId)} onChange={() => alterna(marcExatos, setMarcExatos, e.fornecedorId)} />
                    <span className="flex-1"><b>{e.nome}</b> <span className="text-muted-foreground">→ {e.emitente} · {doc(e.cnpj)} · {e.notas} nota(s)</span></span>
                  </label>
                )) : <p className="p-4 text-muted-foreground">Nenhum.</p>)}
                {aba === "sugestoes" && (d.sugestoes.length ? d.sugestoes.map((s) => (
                  <div key={s.fornecedorId} className="px-3 py-2 space-y-1">
                    <p className="font-medium">{s.nome}</p>
                    <div className="flex flex-col gap-0.5 pl-2">
                      <label className="flex items-center gap-2 text-muted-foreground cursor-pointer"><input type="radio" name={s.fornecedorId} checked={!escolha[s.fornecedorId]} onChange={() => setEscolha({ ...escolha, [s.fornecedorId]: "" })} /> Nenhum destes</label>
                      {s.candidatos.map((c) => (
                        <label key={c.cnpj} className="flex items-center gap-2 cursor-pointer">
                          <input type="radio" name={s.fornecedorId} checked={escolha[s.fornecedorId] === c.cnpj} onChange={() => setEscolha({ ...escolha, [s.fornecedorId]: c.cnpj })} />
                          <span>{c.nome} <span className="text-muted-foreground">· {doc(c.cnpj)} · {c.notas} nota(s) · {c.score}% parecido</span></span>
                        </label>
                      ))}
                    </div>
                  </div>
                )) : <p className="p-4 text-muted-foreground">Nenhum.</p>)}
                {aba === "completar" && (d.completar.length ? d.completar.map((e) => (
                  <label key={e.fornecedorId} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40">
                    <input type="checkbox" className="rounded" checked={marcCompletar.has(e.fornecedorId)} onChange={() => alterna(marcCompletar, setMarcCompletar, e.fornecedorId)} />
                    <span className="flex-1"><b>{e.nome}</b> <span className="text-muted-foreground">· {doc(e.cnpj)} — preencher IE/endereço/telefone vazios</span></span>
                  </label>
                )) : <p className="p-4 text-muted-foreground">Nenhum — os fornecedores com CNPJ já estão completos.</p>)}
                {aba === "novos" && (
                  <>
                    {d.semCadastro.length > 0 && (
                      <div className="flex items-center gap-2 px-3 py-2 bg-muted/40 sticky top-0">
                        <input type="checkbox" className="rounded" checked={marcNovos.size === d.semCadastro.length} onChange={() => setMarcNovos(marcNovos.size === d.semCadastro.length ? new Set() : new Set(d.semCadastro.map((x) => x.cnpj)))} />
                        <span className="text-xs text-muted-foreground">Marcar todos — cada um vira fornecedor com os dados do XML e ganha a conta contábil</span>
                      </div>
                    )}
                    {d.semCadastro.length ? d.semCadastro.map((e) => (
                      <label key={e.cnpj} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40">
                        <input type="checkbox" className="rounded" checked={marcNovos.has(e.cnpj)} onChange={() => alterna(marcNovos, setMarcNovos, e.cnpj)} />
                        <span className="flex-1"><b>{e.nome}</b> <span className="text-muted-foreground">· {doc(e.cnpj)} · {e.notas} nota(s) · {brl(e.valor)}{e.ultima ? ` · última ${new Date(e.ultima).toLocaleDateString("pt-BR")}` : ""}</span></span>
                      </label>
                    )) : <p className="p-4 text-muted-foreground">Todos os emitentes já têm cadastro.</p>}
                  </>
                )}
              </div>
            </>
          )}
          {resultado && <p className="text-sm rounded-lg bg-muted px-3 py-2">{resultado}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>Fechar</Button>
            <Button onClick={aplicar} disabled={!d || !total || salvando}>{salvando ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Aplicando…</> : `Aplicar (${total})`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
