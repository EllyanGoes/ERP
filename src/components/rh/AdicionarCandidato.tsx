"use client";

// Põe candidato na vaga: do banco de talentos (busca) ou novo (cadastro interno,
// deduplicado por CPF/e-mail/telefone — mostra quem já existe e o selo de ex-colaborador).
import { useEffect, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { UploadAnexo } from "@/components/sst/comum";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ORIGENS_CANDIDATO, SITUACOES_CANDIDATURA } from "@/lib/rh-recrutamento-const";
import { AlertTriangle, Loader2, Search } from "lucide-react";

type Banco = { id: string; nome: string; cidade: string | null; telefone: string | null; cargoInteresse: string | null; origem: string; candidaturas: { situacao: string; etapa: string; vaga: { id: string; numero: string; titulo: string } }[] };
type Dedup = { existente: { id: string; nome: string; telefone: string | null; cidade: string | null } | null; exColaborador: { nome: string; ativo: boolean; naoElegivel: boolean; motivoNaoElegivel: string | null } | null } | null;

export default function AdicionarCandidato({ vagaId, aberto, onClose, onAdicionado }: { vagaId: string; aberto: boolean; onClose: () => void; onAdicionado: (candidaturaId: string) => void }) {
  const [aba, setAba] = useState<"banco" | "novo">("banco");
  const [q, setQ] = useState("");
  const [lista, setLista] = useState<Banco[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [f, setF] = useState({ nome: "", telefone: "", email: "", cpf: "", cidade: "", bairro: "", origem: "WHATSAPP", pretensaoSalarial: "", observacoes: "" });
  const [curriculo, setCurriculo] = useState<string | null>(null);
  const [consentimento, setConsentimento] = useState(false);
  const [dedup, setDedup] = useState<Dedup>(null);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    setErro(""); setAba("banco"); setQ(""); setDedup(null); setCurriculo(null); setConsentimento(false);
    setF({ nome: "", telefone: "", email: "", cpf: "", cidade: "", bairro: "", origem: "WHATSAPP", pretensaoSalarial: "", observacoes: "" });
  }, [aberto]);
  useEffect(() => {
    if (!aberto || aba !== "banco") return;
    const t = setTimeout(() => {
      setBuscando(true);
      fetch(`/api/rh/candidatos?situacao=TODOS&q=${encodeURIComponent(q)}`).then((r) => r.json()).then((j) => setLista((j.data ?? []).slice(0, 50))).finally(() => setBuscando(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q, aba, aberto]);

  async function checarDedup() {
    if (!f.cpf && !f.email && f.telefone.replace(/\D/g, "").length < 10) return;
    const p = new URLSearchParams({ dedup: "1", cpf: f.cpf, email: f.email, telefone: f.telefone });
    const j = await fetch(`/api/rh/candidatos?${p}`).then((r) => r.json()).catch(() => ({}));
    setDedup(j.data ?? null);
  }

  async function adicionar(body: Record<string, unknown>) {
    setErro(""); setSalvando(true);
    const r = await fetch(`/api/rh/vagas/${vagaId}/candidaturas`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Erro"); if (j.candidaturaId) onAdicionado(j.candidaturaId); return; }
    onAdicionado(j.data.id);
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Adicionar candidato</DialogTitle></DialogHeader>
        <div className="flex gap-1 border-b border-border">
          {([["banco", "Do banco de talentos"], ["novo", "Novo candidato"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setAba(k)} className={cn("px-3 py-1.5 text-sm border-b-2 -mb-px", aba === k ? "border-primary font-medium" : "border-transparent text-muted-foreground")}>{l}</button>
          ))}
        </div>
        {aba === "banco" ? (
          <div className="space-y-2">
            <div className="relative"><Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, cidade, cargo de interesse, telefone…" className="pl-8" autoFocus /></div>
            <div className="max-h-80 overflow-y-auto divide-y divide-border/60 rounded-lg border border-border">
              {buscando ? <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
                : lista.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Ninguém encontrado.</p>
                : lista.map((c) => {
                  const aqui = c.candidaturas.some((x) => x.vaga.id === vagaId);
                  const emProc = c.candidaturas.filter((x) => x.situacao === "EM_ANDAMENTO" && x.vaga.id !== vagaId);
                  return (
                    <div key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <div className="flex-1 min-w-0"><p className="font-medium">{c.nome}</p>
                        <p className="text-[11px] text-muted-foreground">{c.cidade ?? "—"} · {ORIGENS_CANDIDATO[c.origem] ?? c.origem}{c.cargoInteresse ? ` · interesse: ${c.cargoInteresse}` : ""}
                          {emProc.length > 0 && <span className="text-warning"> · em processo: {emProc.map((x) => `${x.vaga.numero} (${x.etapa})`).join(", ")}</span>}
                          {c.candidaturas[0] && c.candidaturas[0].situacao !== "EM_ANDAMENTO" && ` · último: ${SITUACOES_CANDIDATURA[c.candidaturas[0].situacao]?.toLowerCase()} em ${c.candidaturas[0].vaga.numero}`}</p></div>
                      <Button size="sm" variant="outline" className="h-7 text-xs" disabled={aqui || salvando} onClick={() => adicionar({ candidatoId: c.id })}>{aqui ? "Já está" : "Adicionar"}</Button>
                    </div>
                  );
                })}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2"><Label>Nome *</Label><Input value={f.nome} onChange={set("nome")} autoFocus /></div>
              <div><Label>Telefone *</Label><Input value={f.telefone} onChange={set("telefone")} onBlur={checarDedup} inputMode="tel" /></div>
              <div><Label>E-mail</Label><Input value={f.email} onChange={set("email")} onBlur={checarDedup} /></div>
              <div><Label>CPF</Label><Input value={f.cpf} onChange={set("cpf")} onBlur={checarDedup} /></div>
              <div><Label>Origem</Label><SelectMenu value={f.origem} onChange={(v) => setF((x) => ({ ...x, origem: v }))} options={Object.entries(ORIGENS_CANDIDATO).filter(([k]) => k !== "SITE_VAGAS").map(([value, label]) => ({ value, label }))} /></div>
              <div><Label>Cidade</Label><Input value={f.cidade} onChange={set("cidade")} /></div>
              <div><Label>Bairro</Label><Input value={f.bairro} onChange={set("bairro")} /></div>
              <div><Label>Pretensão salarial</Label><Input type="number" step="0.01" value={f.pretensaoSalarial} onChange={set("pretensaoSalarial")} /></div>
              <div><Label>Currículo</Label><UploadAnexo tipo="curriculo" endpoint="/api/rh/anexos" titulo={`Currículo — ${f.nome || "candidato"}`} value={curriculo} onChange={setCurriculo} label="anexar" /></div>
            </div>
            <div><Label>Observações</Label><Textarea rows={2} value={f.observacoes} onChange={set("observacoes")} placeholder="Quem indicou, experiência, disponibilidade…" /></div>
            {dedup?.exColaborador && <p className={cn("text-xs flex items-center gap-1", dedup.exColaborador.naoElegivel ? "text-danger font-medium" : "text-muted-foreground")}>
              {dedup.exColaborador.naoElegivel && <AlertTriangle className="w-3.5 h-3.5" />}{dedup.exColaborador.ativo ? "Colaborador ativo" : "Ex-colaborador"}: {dedup.exColaborador.nome}{dedup.exColaborador.naoElegivel ? ` — NÃO elegível à recontratação${dedup.exColaborador.motivoNaoElegivel ? ` (${dedup.exColaborador.motivoNaoElegivel})` : ""}` : ""}</p>}
            {dedup?.existente && <div className="rounded-md border border-info/40 bg-info/5 px-3 py-2 text-sm flex items-center gap-2">
              <p className="flex-1">Já está no banco: <strong>{dedup.existente.nome}</strong> {dedup.existente.cidade ? `(${dedup.existente.cidade})` : ""}. Salvar atualiza o cadastro dele.</p>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => adicionar({ candidatoId: dedup.existente!.id })}>Usar este</Button>
            </div>}
            <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={consentimento} onChange={(e) => setConsentimento(e.target.checked)} className="mt-0.5" />
              O candidato autorizou guardar os dados para processos seletivos (LGPD).</label>
            <div className="flex justify-end"><Button disabled={salvando || !f.nome.trim() || (!f.telefone && !f.email)} onClick={() => adicionar({ ...f, curriculoDocumentoId: curriculo, consentimento })}>{salvando ? "Salvando…" : "Adicionar à vaga"}</Button></div>
          </div>
        )}
        {erro && <p className="text-sm text-danger">{erro}</p>}
      </DialogContent>
    </Dialog>
  );
}
