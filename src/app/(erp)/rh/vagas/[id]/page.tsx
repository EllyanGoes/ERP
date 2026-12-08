"use client";

// Kanban da vaga: colunas = etapas; arrastar o cartão registra a mudança de etapa.
// Clique no cartão abre a candidatura (?c=<id>). Proposta aceita → admissão preenchida.
import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import CreateDrawer from "@/components/shared/CreateDrawer";
import NovaAdmissao, { type AdmissaoInicial } from "@/components/rh/NovaAdmissao";
import CandidaturaPainel from "@/components/rh/CandidaturaPainel";
import AdicionarCandidato from "@/components/rh/AdicionarCandidato";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { cn } from "@/lib/utils";
import { MOTIVOS_REPROVACAO, RECOMENDACOES, SITUACOES_CANDIDATURA, STATUS_VAGA, TIPOS_EVENTO } from "@/lib/rh-recrutamento-const";
import { CalendarClock, Copy, FileText, Globe, Loader2, Pencil, Plus, RotateCcw } from "lucide-react";

type Card = {
  id: string; etapa: string; situacao: string; motivoReprovacao: string | null; ordem: number; origem: string | null; createdAt: string; updatedAt: string; admissaoId: string | null;
  candidato: { id: string; nome: string; cidade: string | null; telefone: string | null; curriculoDocumentoId: string | null; colaboradorId: string | null; anonimizadoEm: string | null };
  eventos: { tipo: string; data: string; agendadoPara: string | null; recomendacao: string | null }[];
};
type Vaga = {
  id: string; numero: string; titulo: string; descricaoPublica: string | null; cidade: string | null; quantidade: number; status: string; publicada: boolean; slug: string;
  etapas: string[]; mostrarSalario: boolean; salarioProposto: string | null; responsavelId: string | null; responsavelNome: string | null;
  cargo: { nome: string } | null; requisicao: { id: string; numero: string } | null; candidaturas: Card[]; usuarios: { id: string; nome: string }[];
};
const fmtDH = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function VagaPage() {
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><VagaDetalhe /></Suspense>;
}

function VagaDetalhe() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const sp = useSearchParams();
  const [v, setV] = useState<Vaga | null>(null);
  const [erro, setErro] = useState("");
  const [aberta, setAberta] = useState<string | null>(sp.get("c"));
  const [adicionar, setAdicionar] = useState(false);
  const [editar, setEditar] = useState(!!sp.get("editar"));
  const [admitir, setAdmitir] = useState<AdmissaoInicial | null>(null);
  const [foraDoFunil, setForaDoFunil] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  useTabTitle(v ? `${v.numero} — ${v.titulo}` : "Vaga");

  const load = useCallback(async () => {
    const r = await fetch(`/api/rh/vagas/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro ao carregar"); return; }
    setV(j.data);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  function abrirCartao(cid: string | null) {
    setAberta(cid);
    const p = new URLSearchParams(Array.from(sp.entries()));
    p.delete("editar");
    if (cid) p.set("c", cid); else p.delete("c");
    router.replace(`/rh/vagas/${id}${p.toString() ? `?${p}` : ""}`, { scroll: false });
  }
  async function patch(body: Record<string, unknown>) {
    setErro("");
    const r = await fetch(`/api/rh/vagas/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro"); return false; }
    await load(); return true;
  }
  async function mover(cid: string, etapa: string) {
    const c = v?.candidaturas.find((x) => x.id === cid);
    if (!c || c.etapa === etapa) return;
    setV((old) => old && { ...old, candidaturas: old.candidaturas.map((x) => (x.id === cid ? { ...x, etapa, ordem: 1e9 } : x)) });
    const r = await fetch(`/api/rh/candidaturas/${cid}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "mover", etapa }) });
    if (!r.ok) setErro((await r.json().catch(() => ({}))).error || "Erro ao mover");
    load();
  }

  if (!v) return <div className="flex justify-center py-24">{erro ? <p className="text-sm text-danger">{erro}</p> : <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />}</div>;

  const ativos = v.candidaturas.filter((c) => c.situacao === "EM_ANDAMENTO");
  const fora = v.candidaturas.filter((c) => c.situacao !== "EM_ANDAMENTO");
  const contratados = v.candidaturas.filter((c) => c.situacao === "CONTRATADO").length;
  const linkPublico = typeof window !== "undefined" ? `${window.location.origin}/vagas/${v.slug}` : `/vagas/${v.slug}`;
  const encerrada = v.status === "PREENCHIDA" || v.status === "CANCELADA";

  return (
    <div>
      <PageHeader title={`${v.numero} — ${v.titulo}`}
        subtitle={`${STATUS_VAGA[v.status]} · ${contratados}/${v.quantidade} contratado(s) · ${ativos.length} no funil${v.requisicao ? ` · ${v.requisicao.numero}` : ""}${v.responsavelNome ? ` · resp. ${v.responsavelNome}` : ""}`}
        breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Vagas", href: "/rh/vagas" }, { label: v.numero }]}
        action={<div className="flex items-center gap-2">
          {v.status === "ABERTA" && <Button variant={v.publicada ? "outline" : "default"} className="gap-1.5" onClick={() => patch({ publicada: !v.publicada })}><Globe className="w-4 h-4" />{v.publicada ? "Despublicar" : "Publicar"}</Button>}
          <Button variant="outline" className="gap-1.5" onClick={() => setEditar(true)}><Pencil className="w-4 h-4" />Editar</Button>
          {!encerrada && <Button className="gap-1.5" onClick={() => setAdicionar(true)}><Plus className="w-4 h-4" />Candidato</Button>}
        </div>} />

      <div className="px-8 pb-8 space-y-3">
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {v.publicada && <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Globe className="w-3.5 h-3.5 text-success" /> Publicada em <a href={`/vagas/${v.slug}`} target="_blank" rel="noreferrer" className="text-info hover:underline">{linkPublico}</a>
          <button className="inline-flex items-center gap-0.5 hover:text-foreground" onClick={() => navigator.clipboard?.writeText(linkPublico).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500); })}><Copy className="w-3.5 h-3.5" />{copiado ? "copiado" : "copiar"}</button>
        </div>}

        <div className="flex gap-3 overflow-x-auto pb-2">
          {v.etapas.map((etapa) => {
            const cards = ativos.filter((c) => c.etapa === etapa).sort((a, b) => a.ordem - b.ordem);
            return (
              <div key={etapa} className={cn("w-64 shrink-0 rounded-xl border bg-muted/30 flex flex-col max-h-[70vh]", sobre === etapa ? "border-primary" : "border-border")}
                onDragOver={(e) => { if (arrastando) { e.preventDefault(); setSobre(etapa); } }} onDragLeave={() => setSobre((s) => (s === etapa ? null : s))}
                onDrop={(e) => { e.preventDefault(); setSobre(null); if (arrastando) mover(arrastando, etapa); setArrastando(null); }}>
                <p className="px-3 py-2 text-xs font-semibold text-muted-foreground flex justify-between">{etapa}<span className="tabular-nums">{cards.length}</span></p>
                <div className="px-2 pb-2 space-y-1.5 overflow-y-auto">
                  {cards.map((c) => <Cartao key={c.id} c={c} onClick={() => abrirCartao(c.id)} onDragStart={() => setArrastando(c.id)} onDragEnd={() => { setArrastando(null); setSobre(null); }} />)}
                  {cards.length === 0 && <p className="text-[11px] text-muted-foreground/60 text-center py-4">—</p>}
                </div>
              </div>
            );
          })}
        </div>

        {fora.length > 0 && <div>
          <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setForaDoFunil((x) => !x)}>{foraDoFunil ? "▾" : "▸"} Fora do funil ({fora.length}: contratados, reprovados e desistentes)</button>
          {foraDoFunil && <div className="mt-2 bg-card rounded-xl border border-border divide-y divide-border/60">
            {fora.map((c) => (
              <button key={c.id} onClick={() => abrirCartao(c.id)} className="w-full text-left px-4 py-2 text-sm flex items-center gap-3 hover:bg-muted/40">
                <span className="flex-1">{c.candidato.nome}</span>
                <span className={cn("text-xs", c.situacao === "CONTRATADO" ? "text-success" : "text-muted-foreground")}>{SITUACOES_CANDIDATURA[c.situacao]}{c.motivoReprovacao ? ` — ${MOTIVOS_REPROVACAO[c.motivoReprovacao] ?? c.motivoReprovacao}` : ""}</span>
                {c.situacao !== "CONTRATADO" && <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />}
              </button>
            ))}
          </div>}
        </div>}
      </div>

      <CandidaturaPainel id={aberta} onClose={() => abrirCartao(null)} onMudou={load} onAdmitir={(ini) => { abrirCartao(null); setAdmitir(ini); }} />
      <AdicionarCandidato vagaId={v.id} aberto={adicionar} onClose={() => setAdicionar(false)} onAdicionado={(cid) => { setAdicionar(false); load(); abrirCartao(cid); }} />
      <EditarVaga v={v} aberto={editar} onClose={() => setEditar(false)} salvar={async (b) => { if (await patch(b)) setEditar(false); }} erro={erro} />
      <CreateDrawer open={!!admitir} onOpenChange={(o) => !o && setAdmitir(null)} title="Nova admissão (proposta aceita)" width="lg" onCreated={load}>
        <NovaAdmissao inicial={admitir} />
      </CreateDrawer>
    </div>
  );
}

function Cartao({ c, onClick, onDragStart, onDragEnd }: { c: Card; onClick: () => void; onDragStart: () => void; onDragEnd: () => void }) {
  const ult = c.eventos[0];
  const entrevistaFutura = ult?.tipo === "ENTREVISTA" && ult.agendadoPara && new Date(ult.agendadoPara).getTime() > Date.now();
  return (
    <div draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(); }} onDragEnd={onDragEnd} onClick={onClick}
      className="rounded-lg border border-border bg-card px-2.5 py-2 cursor-pointer hover:border-primary/50 active:cursor-grabbing">
      <p className="text-sm font-medium leading-tight flex items-center gap-1">{c.candidato.nome}{c.candidato.curriculoDocumentoId && <FileText className="w-3 h-3 text-muted-foreground shrink-0" aria-label="Tem currículo" />}</p>
      <p className="text-[11px] text-muted-foreground">{c.candidato.cidade ?? "—"}{c.candidato.colaboradorId ? " · ex-colaborador" : ""}</p>
      {ult && <p className={cn("text-[11px] mt-0.5", entrevistaFutura ? "text-info" : "text-muted-foreground/80")}>
        {entrevistaFutura ? <span className="inline-flex items-center gap-0.5"><CalendarClock className="w-3 h-3" />{fmtDH(ult.agendadoPara!)}</span>
          : <>{TIPOS_EVENTO[ult.tipo] ?? ult.tipo}{ult.recomendacao ? `: ${RECOMENDACOES[ult.recomendacao]}` : ""} · {fmtDH(ult.data)}</>}
      </p>}
    </div>
  );
}

function EditarVaga({ v, aberto, onClose, salvar, erro }: { v: Vaga; aberto: boolean; onClose: () => void; salvar: (b: Record<string, unknown>) => void; erro: string }) {
  const [titulo, setTitulo] = useState(v.titulo);
  const [cidade, setCidade] = useState(v.cidade ?? "");
  const [quantidade, setQuantidade] = useState(String(v.quantidade));
  const [descricao, setDescricao] = useState(v.descricaoPublica ?? "");
  const [salario, setSalario] = useState(v.salarioProposto ?? "");
  const [mostrarSalario, setMostrarSalario] = useState(v.mostrarSalario);
  const [etapas, setEtapas] = useState(v.etapas.join("\n"));
  const [status, setStatus] = useState(v.status);
  const [responsavel, setResponsavel] = useState(v.responsavelId ?? "");
  useEffect(() => {
    if (!aberto) return;
    setTitulo(v.titulo); setCidade(v.cidade ?? ""); setQuantidade(String(v.quantidade)); setDescricao(v.descricaoPublica ?? ""); setSalario(v.salarioProposto ?? "");
    setMostrarSalario(v.mostrarSalario); setEtapas(v.etapas.join("\n")); setStatus(v.status); setResponsavel(v.responsavelId ?? "");
  }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Editar vaga {v.numero}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Label>Título público</Label><Input value={titulo} onChange={(e) => setTitulo(e.target.value)} /></div>
          <div><Label>Cidade</Label><Input value={cidade} onChange={(e) => setCidade(e.target.value)} /></div>
          <div><Label>Quantidade</Label><Input type="number" min={1} value={quantidade} onChange={(e) => setQuantidade(e.target.value)} /></div>
          <div><Label>Salário</Label><Input type="number" step="0.01" value={salario} onChange={(e) => setSalario(e.target.value)} />
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1"><input type="checkbox" checked={mostrarSalario} onChange={(e) => setMostrarSalario(e.target.checked)} />mostrar na página pública</label></div>
          <div><Label>Situação</Label><SelectMenu value={status} onChange={setStatus} options={Object.entries(STATUS_VAGA).map(([value, label]) => ({ value, label }))} /></div>
          <div><Label>Responsável (RH)</Label><SelectMenu value={responsavel} onChange={setResponsavel} placeholder="—" options={v.usuarios.map((u) => ({ value: u.id, label: u.nome }))} /></div>
          <div className="col-span-2"><Label>Descrição pública <span className="font-normal text-muted-foreground text-xs">(atividades, requisitos, benefícios, horário)</span></Label><Textarea rows={8} value={descricao} onChange={(e) => setDescricao(e.target.value)} /></div>
          <div className="col-span-2"><Label>Etapas do funil <span className="font-normal text-muted-foreground text-xs">(uma por linha, na ordem)</span></Label><Textarea rows={5} value={etapas} onChange={(e) => setEtapas(e.target.value)} /></div>
        </div>
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Voltar</Button>
          <Button onClick={() => salvar({ titulo, cidade, quantidade, descricaoPublica: descricao, salarioProposto: salario || null, mostrarSalario, etapas: etapas.split("\n"), status, responsavelId: responsavel || null })}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
