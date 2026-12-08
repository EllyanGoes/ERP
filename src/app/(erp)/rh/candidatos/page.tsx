"use client";

// Banco de talentos do grupo (docs/rh-ciclo-vida-prd.md 4.2): candidatos de todas
// as vagas e empresas. LGPD: 12 meses do último contato; o titular pode pedir a exclusão.
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { DocLink, UploadAnexo } from "@/components/sst/comum";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { MOTIVOS_REPROVACAO, ORIGENS_CANDIDATO, SITUACOES_CANDIDATURA } from "@/lib/rh-recrutamento-const";
import { AlertTriangle, FileText, Loader2, Search, UserPlus } from "lucide-react";

type Item = {
  id: string; nome: string; cidade: string | null; bairro: string | null; telefone: string | null; email: string | null; origem: string; cargoInteresse: string | null; retencaoAte: string | null; updatedAt: string;
  curriculoDocumentoId: string | null; colaboradorId: string | null;
  candidaturas: { id: string; situacao: string; etapa: string; motivoReprovacao: string | null; vaga: { id: string; numero: string; titulo: string } }[];
};
type Detalhe = Item & {
  cpf: string | null; pretensaoSalarial: string | null; observacoes: string | null; consentimentoEm: string | null; anonimizadoEm: string | null; indicadoPorNome: string | null;
  exColaborador: { colaboradorId: string; nome: string; ativo: boolean; dataDemissao: string | null; naoElegivel: boolean; motivoNaoElegivel: string | null } | null;
};
type VagaAberta = { id: string; numero: string; titulo: string; status: string };
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const tel = (d: string | null) => (!d ? "—" : d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d);

export default function CandidatosPage() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><Candidatos /></Suspense>;
}

function Candidatos() {
  useTabTitle("RH — Banco de talentos");
  const router = useRouter();
  const sp = useSearchParams();
  const [itens, setItens] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = usePersistedState("rh-cand:q", "");
  const [situacao, setSituacao] = usePersistedState("rh-cand:sit", "TODOS");
  const [origem, setOrigem] = usePersistedState("rh-cand:origem", "");
  const [aberto, setAberto] = useState<string | null>(sp.get("id"));
  const [novo, setNovo] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams({ situacao, q, ...(origem ? { origem } : {}) });
    const j = await fetch(`/api/rh/candidatos?${p}`).then((r) => r.json()).catch(() => ({}));
    setItens(j.data ?? []); setLoading(false);
  }, [q, situacao, origem]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  function abrir(id: string | null) {
    setAberto(id);
    router.replace(id ? `/rh/candidatos?id=${id}` : "/rh/candidatos", { scroll: false });
  }

  return (
    <div>
      <PageHeader title="Banco de talentos" subtitle="Candidatos de todas as vagas do grupo — guardados por 12 meses do último contato (LGPD)" breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Banco de talentos" }]}
        action={<Button onClick={() => setNovo(true)} className="gap-1.5"><UserPlus className="w-4 h-4" /> Novo candidato</Button>} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-80"><Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, cidade, bairro, cargo, telefone…" className="pl-8 h-8" /></div>
          <SelectMenu value={situacao} onChange={setSituacao} className="w-52" options={[
            { value: "TODOS", label: "Todos" }, { value: "DISPONIVEL", label: "Disponíveis (sem processo)" }, { value: "EM_PROCESSO", label: "Em processo" },
            { value: "CONTRATADO", label: "Contratados" }, { value: "ANONIMIZADO", label: "Anonimizados" },
          ]} />
          <SelectMenu value={origem} onChange={setOrigem} className="w-48" placeholder="Todas as origens" options={[{ value: "", label: "Todas as origens" }, ...Object.entries(ORIGENS_CANDIDATO).map(([value, label]) => ({ value, label }))]} />
          <p className="ml-auto text-xs text-muted-foreground">{itens.length} candidato(s)</p>
        </div>
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            : itens.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">Ninguém neste filtro.</p> : (
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr>
                <th className="text-left px-4 py-2 font-semibold">Nome</th><th className="text-left px-3 py-2 font-semibold">Contato</th><th className="text-left px-3 py-2 font-semibold">Origem</th>
                <th className="text-left px-3 py-2 font-semibold">Processos</th><th className="text-left px-3 py-2 font-semibold">Guardar até</th>
              </tr></thead>
              <tbody>{itens.map((c) => {
                const ult = c.candidaturas[0];
                return (
                  <tr key={c.id} className="border-t border-border/60 hover:bg-muted/40 cursor-pointer" onClick={() => abrir(c.id)}>
                    <td className="px-4 py-2"><span className="font-medium flex items-center gap-1">{c.nome}{c.curriculoDocumentoId && <FileText className="w-3 h-3 text-muted-foreground" />}</span>
                      <span className="block text-[11px] text-muted-foreground">{[c.bairro, c.cidade].filter(Boolean).join(", ") || "—"}{c.cargoInteresse ? ` · ${c.cargoInteresse}` : ""}{c.colaboradorId ? " · ex/colaborador" : ""}</span></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{tel(c.telefone)}<span className="block">{c.email ?? ""}</span></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{ORIGENS_CANDIDATO[c.origem] ?? c.origem}</td>
                    <td className="px-3 py-2 text-xs">{ult ? <>{ult.vaga.numero} — {ult.situacao === "EM_ANDAMENTO" ? <span className="text-info">{ult.etapa}</span> : SITUACOES_CANDIDATURA[ult.situacao]}
                      {c.candidaturas.length > 1 && <span className="text-muted-foreground"> +{c.candidaturas.length - 1}</span>}</> : <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{fmt(c.retencaoAte)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          )}
        </div>
      </div>
      <CandidatoPainel id={aberto} onClose={() => abrir(null)} onMudou={load} />
      <NovoCandidato aberto={novo} onClose={() => setNovo(false)} onCriado={(id) => { setNovo(false); load(); abrir(id); }} />
    </div>
  );
}

function CandidatoPainel({ id, onClose, onMudou }: { id: string | null; onClose: () => void; onMudou: () => void }) {
  const [c, setC] = useState<Detalhe | null>(null);
  const [vagas, setVagas] = useState<VagaAberta[]>([]);
  const [vagaId, setVagaId] = useState("");
  const [f, setF] = useState({ nome: "", telefone: "", email: "", cidade: "", bairro: "", cargoInteresse: "", observacoes: "" });
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [excluir, setExcluir] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const j = await fetch(`/api/rh/candidatos/${id}`).then((r) => r.json()).catch(() => ({}));
    if (!j.data) { setErro(j.error || "Erro"); return; }
    setC(j.data);
    setF({ nome: j.data.nome, telefone: j.data.telefone ?? "", email: j.data.email ?? "", cidade: j.data.cidade ?? "", bairro: j.data.bairro ?? "", cargoInteresse: j.data.cargoInteresse ?? "", observacoes: j.data.observacoes ?? "" });
  }, [id]);
  useEffect(() => { setC(null); setErro(""); setVagaId(""); load(); }, [load]);
  useEffect(() => {
    if (!id) return;
    fetch("/api/rh/vagas").then((r) => r.json()).then((j) => setVagas((j.data ?? []).filter((v: VagaAberta) => v.status === "ABERTA" || v.status === "PAUSADA"))).catch(() => {});
  }, [id]);

  async function chamar(url: string, method: string, body?: unknown) {
    setOcupado(true); setErro("");
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Erro"); return null; }
    onMudou(); return j;
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const anon = !!c?.anonimizadoEm;

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        {!c ? <div className="flex justify-center py-16">{erro ? <p className="text-sm text-danger">{erro}</p> : <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />}</div> : <>
          <DialogHeader><DialogTitle>{c.nome}</DialogTitle></DialogHeader>
          {c.exColaborador && <p className={cn("text-sm flex items-center gap-1.5 rounded-lg border px-3 py-2", c.exColaborador.naoElegivel ? "border-danger/50 bg-danger/10 text-danger" : "border-border bg-muted/40")}>
            {c.exColaborador.naoElegivel && <AlertTriangle className="w-4 h-4" />}
            {c.exColaborador.ativo ? "Colaborador ativo" : "Ex-colaborador"} — <Link href={`/empresa/colaboradores/${c.exColaborador.colaboradorId}`} className="text-info hover:underline">{c.exColaborador.nome}</Link>
            {c.exColaborador.dataDemissao && `, saiu em ${fmt(c.exColaborador.dataDemissao)}`}{c.exColaborador.naoElegivel && ` · NÃO elegível${c.exColaborador.motivoNaoElegivel ? `: ${c.exColaborador.motivoNaoElegivel}` : ""}`}</p>}
          {anon ? <p className="text-sm text-muted-foreground">Dados pessoais anonimizados em {fmt(c.anonimizadoEm)} (LGPD). Fica só o histórico do funil.</p> : <>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Nome</Label><Input value={f.nome} onChange={set("nome")} /></div>
              <div><Label>Cargo de interesse</Label><Input value={f.cargoInteresse} onChange={set("cargoInteresse")} /></div>
              <div><Label>Telefone</Label><Input value={f.telefone} onChange={set("telefone")} /></div>
              <div><Label>E-mail</Label><Input value={f.email} onChange={set("email")} /></div>
              <div><Label>Cidade</Label><Input value={f.cidade} onChange={set("cidade")} /></div>
              <div><Label>Bairro</Label><Input value={f.bairro} onChange={set("bairro")} /></div>
              <div className="col-span-2"><Label>Observações</Label><Textarea rows={2} value={f.observacoes} onChange={set("observacoes")} /></div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span>Origem: {ORIGENS_CANDIDATO[c.origem] ?? c.origem}{c.indicadoPorNome ? ` (${c.indicadoPorNome})` : ""}</span>
              <span>CPF: {c.cpf ? `${c.cpf.slice(0, 3)}.***.***-${c.cpf.slice(9)}` : "—"}</span>
              <span>Consentimento: {c.consentimentoEm ? fmt(c.consentimentoEm) : "não registrado"}</span>
              <span>Guardar até {fmt(c.retencaoAte)}</span>
              <span className="flex items-center gap-1.5">Currículo: {c.curriculoDocumentoId && <DocLink id={c.curriculoDocumentoId} label="abrir" />}
                <UploadAnexo tipo="curriculo" endpoint="/api/rh/anexos" titulo={`Currículo — ${c.nome}`} value={null} label={c.curriculoDocumentoId ? "trocar" : "anexar"}
                  onChange={async (docId) => { if (docId && await chamar(`/api/rh/candidatos/${c.id}`, "PATCH", { curriculoDocumentoId: docId })) load(); }} /></span>
            </div>
            <div className="flex justify-end"><Button size="sm" disabled={ocupado} onClick={async () => { if (await chamar(`/api/rh/candidatos/${c.id}`, "PATCH", f)) load(); }}>Salvar dados</Button></div>
          </>}

          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-1">Processos</p>
            {c.candidaturas.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum.</p> : c.candidaturas.map((x) => (
              <p key={x.id} className="text-sm"><Link href={`/rh/vagas/${x.vaga.id}?c=${x.id}`} className="text-info hover:underline">{x.vaga.numero}</Link> {x.vaga.titulo} — {x.situacao === "EM_ANDAMENTO" ? x.etapa : SITUACOES_CANDIDATURA[x.situacao]}{x.motivoReprovacao ? ` (${MOTIVOS_REPROVACAO[x.motivoReprovacao] ?? x.motivoReprovacao})` : ""}</p>
            ))}
            {!anon && vagas.length > 0 && <div className="flex items-center gap-2 mt-2">
              <SelectMenu value={vagaId} onChange={setVagaId} className="w-80" placeholder="Pôr em uma vaga aberta…" options={vagas.filter((v) => !c.candidaturas.some((x) => x.vaga.id === v.id)).map((v) => ({ value: v.id, label: `${v.numero} — ${v.titulo}` }))} />
              <Button size="sm" variant="outline" disabled={!vagaId || ocupado} onClick={async () => { const j = await chamar(`/api/rh/vagas/${vagaId}/candidaturas`, "POST", { candidatoId: c.id }); if (j) { setVagaId(""); load(); } }}>Adicionar</Button>
            </div>}
          </div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          {!anon && <DialogFooter><Button variant="ghost" className="text-danger" onClick={() => setExcluir(true)}>Excluir dados (pedido do titular)</Button></DialogFooter>}
          <ConfirmDialog open={excluir} onOpenChange={setExcluir} title="Excluir os dados do candidato?" loading={ocupado}
            description="Nome, CPF, contatos e observações são apagados e o currículo é excluído de vez (sem lixeira). Fica só o histórico do funil, sem identificação. Não dá para desfazer."
            confirmLabel="Excluir dados" onConfirm={async () => { if (await chamar(`/api/rh/candidatos/${c.id}`, "DELETE")) { setExcluir(false); load(); } }} />
        </>}
      </DialogContent>
    </Dialog>
  );
}

function NovoCandidato({ aberto, onClose, onCriado }: { aberto: boolean; onClose: () => void; onCriado: (id: string) => void }) {
  const vazio = { nome: "", telefone: "", email: "", cpf: "", cidade: "", bairro: "", origem: "ESPONTANEO", cargoInteresse: "", observacoes: "" };
  const [f, setF] = useState(vazio);
  const [curriculo, setCurriculo] = useState<string | null>(null);
  const [consentimento, setConsentimento] = useState(false);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (aberto) { setF(vazio); setCurriculo(null); setConsentimento(false); setErro(""); } }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function salvar() {
    setErro(""); setSalvando(true);
    const r = await fetch("/api/rh/candidatos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, curriculoDocumentoId: curriculo, consentimento }) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Erro"); return; }
    onCriado(j.data.id);
  }
  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Novo candidato</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">Se o CPF, e-mail ou telefone já existir no banco, o cadastro existente é atualizado.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Label>Nome *</Label><Input value={f.nome} onChange={set("nome")} autoFocus /></div>
          <div><Label>Telefone *</Label><Input value={f.telefone} onChange={set("telefone")} /></div>
          <div><Label>E-mail</Label><Input value={f.email} onChange={set("email")} /></div>
          <div><Label>CPF</Label><Input value={f.cpf} onChange={set("cpf")} /></div>
          <div><Label>Origem</Label><SelectMenu value={f.origem} onChange={(v) => setF((x) => ({ ...x, origem: v }))} options={Object.entries(ORIGENS_CANDIDATO).filter(([k]) => k !== "SITE_VAGAS").map(([value, label]) => ({ value, label }))} /></div>
          <div><Label>Cidade</Label><Input value={f.cidade} onChange={set("cidade")} /></div>
          <div><Label>Cargo de interesse</Label><Input value={f.cargoInteresse} onChange={set("cargoInteresse")} /></div>
          <div className="col-span-2"><Label>Observações</Label><Textarea rows={2} value={f.observacoes} onChange={set("observacoes")} /></div>
          <div><Label>Currículo</Label><UploadAnexo tipo="curriculo" endpoint="/api/rh/anexos" titulo={`Currículo — ${f.nome || "candidato"}`} value={curriculo} onChange={setCurriculo} label="anexar" /></div>
        </div>
        <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={consentimento} onChange={(e) => setConsentimento(e.target.checked)} className="mt-0.5" />O candidato autorizou guardar os dados para processos seletivos (LGPD).</label>
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter><Button variant="outline" onClick={onClose}>Voltar</Button><Button disabled={salvando || !f.nome.trim() || (!f.telefone && !f.email)} onClick={salvar}>Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
