"use client";

// Detalhe do desligamento: aprovação, checklist por área (com ações automáticas),
// data da rescisão paga (prazo legal) e entrevista de desligamento.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { cn } from "@/lib/utils";
import {
  AREAS_TAREFA, AVISO_PREVIO, DIMENSOES_ENTREVISTA, MOTIVOS_SAIDA, TIPOS_DESLIGAMENTO,
} from "@/lib/rh-desligamento-const";
import { StatusDesligamento, PrazoRescisao } from "@/components/rh/desligamento-ui";
import { Check, CheckCircle2, Circle, Loader2, MinusCircle, RotateCcw, Sparkles, UserX, XCircle } from "lucide-react";

type Tarefa = { id: string; ordem: number; titulo: string; area: string; prazo: string; obrigatorio: boolean; acao: string | null; concluidaEm: string | null; concluidaPor: string | null; automatica: boolean; dispensadaMotivo: string | null; observacao: string | null };
type Entrevista = { id: string; realizadaEm?: string; conduzidaPor?: string | null; formato?: string; recusou?: boolean; motivoPrincipal?: string | null; motivosSecundarios?: string[]; notas?: Record<string, number> | null; voltaria?: string | null; recomendaria?: string | null; oQueManter?: string | null; oQueMudar?: string | null; comentarios?: string | null };
type Detalhe = {
  id: string; numero: string; tipo: string; iniciativa: string; status: string; avisoPrevio: string | null; avisoDias: number | null;
  dataComunicacao: string; ultimoDiaTrabalhado: string | null; dataDesligamento: string; prazoRescisao: string | null; rescisaoPagaEm: string | null;
  motivoResumo: string | null; elegivelRecontratacao: boolean; motivoNaoElegivel: string | null; observacoes: string | null;
  aprovadoEm: string | null; aprovacaoObservacao: string | null; efetivadoEm: string | null; concluidoEm: string | null; criadoPor: string | null;
  solicitadoPorNome: string | null; aprovadorNome: string | null; souAprovador: boolean; temModuloRh: boolean; avisoDiasSugerido: number;
  colaborador: { id: string; nome: string; cargo: string | null; tipoColaborador: string; dataAdmissao: string | null; ativo: boolean; usuarioId: string | null; setor: { nome: string } | null; cargoCadastro: { nome: string } | null };
  entrevista: Entrevista | null;
  tarefas: Tarefa[];
  contexto: { epis: { epiId: string; nome: string; desde: string; quantidade: number; tamanho: string | null }[]; aso: { feito: { id: string; data: string } | null; dispensaAte: string | null; ultimoAso: { data: string; tipo: string } | null; grauRisco: number | null }; usuario: { id: string; ativo: boolean; email: string } | null } | null;
};

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const hoje = () => new Date().toISOString().slice(0, 10);

export default function DesligamentoDetalhePage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState<"checklist" | "entrevista">("checklist");
  const [ocupado, setOcupado] = useState(false);
  const [dlg, setDlg] = useState<null | { tipo: "reprovar" | "cancelar" | "dispensar"; tarefaId?: string }>(null);
  const [texto, setTexto] = useState("");
  useTabTitle(d ? `${d.numero} — ${d.colaborador.nome}` : "Desligamento");

  const load = useCallback(async () => {
    const r = await fetch(`/api/rh/desligamentos/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro ao carregar"); return; }
    setD(j.data);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function acao(acao: string, observacao?: string) {
    setOcupado(true); setErro("");
    const r = await fetch(`/api/rh/desligamentos/${id}/acoes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao, observacao }) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Erro"); return false; }
    await load(); return true;
  }
  async function patch(body: Record<string, unknown>) {
    setErro("");
    const r = await fetch(`/api/rh/desligamentos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro ao salvar"); return; }
    await load();
  }
  async function tarefa(tarefaId: string, acao: string, motivo?: string) {
    setErro("");
    const r = await fetch(`/api/rh/desligamentos/${id}/tarefas`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tarefaId, acao, motivo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro"); return false; }
    await load(); return true;
  }
  async function confirmarDlg() {
    if (!dlg || !texto.trim()) return;
    const ok = dlg.tipo === "dispensar" ? await tarefa(dlg.tarefaId!, "dispensar", texto) : await acao(dlg.tipo, texto);
    if (ok) { setDlg(null); setTexto(""); }
  }

  if (!d) return <div className="flex justify-center py-24">{erro ? <p className="text-sm text-danger">{erro}</p> : <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />}</div>;

  const aberto = ["SOLICITADO", "EM_ANDAMENTO"].includes(d.status);
  const andamento = d.status === "EM_ANDAMENTO";
  const funcionario = d.colaborador.tipoColaborador === "FUNCIONARIO";
  const faltamObrig = d.tarefas.filter((t) => t.obrigatorio && !t.concluidaEm).length;
  const agora = Date.now();

  return (
    <div>
      <PageHeader title={`${d.numero} — ${d.colaborador.nome}`} subtitle={TIPOS_DESLIGAMENTO[d.tipo]?.label ?? d.tipo}
        breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Desligamentos", href: "/rh/desligamentos" }, { label: d.numero }]}
        action={<div className="flex items-center gap-2">
          {d.status === "SOLICITADO" && d.souAprovador && <>
            <Button variant="outline" onClick={() => { setTexto(""); setDlg({ tipo: "reprovar" }); }} disabled={ocupado} className="gap-1.5"><XCircle className="w-4 h-4" /> Reprovar</Button>
            <Button onClick={() => acao("aprovar")} disabled={ocupado} className="gap-1.5"><Check className="w-4 h-4" /> Aprovar</Button>
          </>}
          {d.temModuloRh && andamento && !d.efetivadoEm && <Button variant="outline" onClick={() => acao("efetivar")} disabled={ocupado} className="gap-1.5" title="Lança a demissão no histórico agora (ex.: aviso indenizado)"><UserX className="w-4 h-4" /> Efetivar agora</Button>}
          {d.temModuloRh && andamento && <Button onClick={() => acao("concluir")} disabled={ocupado || !d.efetivadoEm || faltamObrig > 0} title={!d.efetivadoEm ? "Aguarda a efetivação" : faltamObrig ? `Faltam ${faltamObrig} tarefa(s) obrigatória(s)` : ""} className="gap-1.5"><CheckCircle2 className="w-4 h-4" /> Concluir</Button>}
          {d.temModuloRh && aberto && <Button variant="ghost" onClick={() => { setTexto(""); setDlg({ tipo: "cancelar" }); }} disabled={ocupado} className="text-muted-foreground">Cancelar</Button>}
        </div>} />

      <div className="px-8 pb-8 space-y-4">
        {erro && <p className="text-sm text-danger">{erro}</p>}

        <div className="bg-card rounded-xl border border-border p-4 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3 text-sm">
          <Campo l="Situação"><StatusDesligamento s={d.status} /></Campo>
          <Campo l="Colaborador"><Link href={`/empresa/colaboradores/${d.colaborador.id}`} className="text-info hover:underline">{d.colaborador.nome}</Link>
            <span className="block text-[11px] text-muted-foreground">{d.colaborador.cargoCadastro?.nome ?? d.colaborador.cargo ?? "—"} · {d.colaborador.setor?.nome ?? "sem setor"} · adm. {fmt(d.colaborador.dataAdmissao)}</span></Campo>
          <Campo l="Comunicação">{fmt(d.dataComunicacao)}</Campo>
          <Campo l="Desligamento">{fmt(d.dataDesligamento)}
            <span className="block text-[11px] text-muted-foreground">{d.efetivadoEm ? `efetivado no histórico em ${fmt(d.efetivadoEm)}` : andamento ? "efetiva sozinho nesta data" : ""}</span></Campo>
          {funcionario && <Campo l="Aviso prévio">{d.avisoPrevio ? AVISO_PREVIO[d.avisoPrevio] ?? d.avisoPrevio : "—"}{d.avisoDias ? ` · ${d.avisoDias} dias` : ""}</Campo>}
          <Campo l="Último dia trabalhado">{fmt(d.ultimoDiaTrabalhado)}</Campo>
          {funcionario && <Campo l="Prazo da rescisão"><PrazoRescisao prazo={d.prazoRescisao} pagoEm={d.rescisaoPagaEm} /></Campo>}
          {funcionario && d.temModuloRh && <Campo l="Rescisão paga em">
            <DatePicker value={d.rescisaoPagaEm?.slice(0, 10) ?? ""} onChange={(v) => patch({ rescisaoPagaEm: v || null })} disabled={!aberto && d.status !== "CONCLUIDO"} />
          </Campo>}
          <Campo l="Recontratação">{d.elegivelRecontratacao ? <span className="text-success">elegível</span> : <span className="text-danger">não recontratar{d.motivoNaoElegivel ? ` — ${d.motivoNaoElegivel}` : ""}</span>}</Campo>
          <Campo l="Solicitado por">{d.solicitadoPorNome ?? d.criadoPor ?? "—"}</Campo>
          {d.aprovadorNome && <Campo l="Aprovação">{d.aprovadorNome}<span className="block text-[11px] text-muted-foreground">{d.aprovadoEm ? `${d.status === "REPROVADO" ? "reprovado" : "aprovado"} em ${fmt(d.aprovadoEm)}` : "aguardando"}{d.aprovacaoObservacao ? ` — ${d.aprovacaoObservacao}` : ""}</span></Campo>}
          {d.motivoResumo && <Campo l="Resumo do motivo" span>{d.motivoResumo}</Campo>}
          {d.observacoes && <Campo l="Observações" span><span className="whitespace-pre-line">{d.observacoes}</span></Campo>}
        </div>

        {d.temModuloRh && d.status !== "SOLICITADO" && d.status !== "REPROVADO" && (
          <>
            <div className="flex gap-1 border-b border-border">
              {(["checklist", "entrevista"] as const).map((a) => (
                <button key={a} onClick={() => setAba(a)} className={cn("px-3 py-2 text-sm border-b-2 -mb-px", aba === a ? "border-primary text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
                  {a === "checklist" ? `Checklist (${d.tarefas.filter((t) => t.concluidaEm).length}/${d.tarefas.length})` : `Entrevista${d.entrevista ? (d.entrevista.recusou ? " · recusou" : " · feita") : ""}`}
                </button>
              ))}
            </div>

            {aba === "checklist" ? (
              <div className="space-y-3">
                {d.contexto && andamento && <Contexto c={d.contexto} funcionario={funcionario} onDesativar={() => acao("desativarUsuario")} ocupado={ocupado} />}
                <div className="bg-card rounded-xl border border-border overflow-hidden">
                  {d.tarefas.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Sem tarefas.</p> : (
                    <table className="w-full text-sm">
                      <thead className="bg-muted text-xs text-muted-foreground"><tr>
                        <th className="w-8" /><th className="text-left px-3 py-2 font-semibold">Tarefa</th><th className="text-left px-3 py-2 font-semibold">Área</th>
                        <th className="text-left px-3 py-2 font-semibold">Prazo</th><th className="text-left px-3 py-2 font-semibold">Feito</th><th className="w-40" />
                      </tr></thead>
                      <tbody>{d.tarefas.map((t) => {
                        const atrasada = !t.concluidaEm && new Date(t.prazo).getTime() < agora - 86_400_000;
                        return (
                          <tr key={t.id} className="border-t border-border/60">
                            <td className="pl-4 py-2">{t.concluidaEm ? (t.dispensadaMotivo && !t.automatica ? <MinusCircle className="w-4 h-4 text-muted-foreground" /> : <CheckCircle2 className="w-4 h-4 text-success" />) : <Circle className="w-4 h-4 text-muted-foreground/50" />}</td>
                            <td className="px-3 py-2">
                              <span className={cn(t.concluidaEm && "text-muted-foreground")}>{t.titulo}</span>
                              {!t.obrigatorio && <span className="ml-1.5 text-[10px] text-muted-foreground">(opcional)</span>}
                              {t.acao && <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-info" title="Conclui sozinha pela evidência"><Sparkles className="w-3 h-3" />auto</span>}
                              {t.dispensadaMotivo && <span className="block text-[11px] text-muted-foreground">{t.automatica ? "" : "Dispensada: "}{t.dispensadaMotivo}</span>}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground text-xs">{AREAS_TAREFA[t.area] ?? t.area}</td>
                            <td className={cn("px-3 py-2 text-xs whitespace-nowrap", atrasada ? "text-danger font-medium" : "text-muted-foreground")}>{fmt(t.prazo)}{atrasada && " · atrasada"}</td>
                            <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">{t.concluidaEm ? <>{fmt(t.concluidaEm)}<span className="block text-[11px]">{t.concluidaPor}</span></> : "—"}</td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">{andamento && (t.concluidaEm
                              ? (!t.automatica && <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => tarefa(t.id, "reabrir")}><RotateCcw className="w-3.5 h-3.5" /> Reabrir</Button>)
                              : <>
                                {!t.acao && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => tarefa(t.id, "concluir")}>Concluir</Button>}
                                <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={() => { setTexto(""); setDlg({ tipo: "dispensar", tarefaId: t.id }); }}>Dispensar</Button>
                              </>)}</td>
                          </tr>
                        );
                      })}</tbody>
                    </table>
                  )}
                </div>
              </div>
            ) : (
              <EntrevistaForm d={d} onSalvo={load} />
            )}
          </>
        )}
      </div>

      <Dialog open={!!dlg} onOpenChange={(o) => !o && setDlg(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{dlg?.tipo === "reprovar" ? "Reprovar desligamento" : dlg?.tipo === "cancelar" ? "Cancelar desligamento" : "Dispensar tarefa"}</DialogTitle></DialogHeader>
          {dlg?.tipo === "cancelar" && d.efetivadoEm && <p className="text-sm text-warning">Já efetivado: o colaborador volta a ficar ativo e a demissão sai do histórico.</p>}
          <div><Label>Motivo</Label><Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} autoFocus /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDlg(null)}>Voltar</Button>
            <Button variant={dlg?.tipo === "dispensar" ? "default" : "destructive"} disabled={!texto.trim() || ocupado} onClick={confirmarDlg}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Campo({ l, children, span }: { l: string; children: React.ReactNode; span?: boolean }) {
  return <div className={cn(span && "col-span-2 lg:col-span-4")}><p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-0.5">{l}</p><div className="text-foreground">{children}</div></div>;
}

function Contexto({ c, funcionario, onDesativar, ocupado }: { c: NonNullable<Detalhe["contexto"]>; funcionario: boolean; onDesativar: () => void; ocupado: boolean }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-sm">
      <div className="bg-card rounded-xl border border-border p-3">
        <p className="text-xs font-semibold text-muted-foreground mb-1">EPIs em posse</p>
        {c.epis.length === 0 ? <p className="text-success text-xs">Nenhum — tudo devolvido.</p> : <>
          <ul className="text-xs space-y-0.5">{c.epis.map((e) => <li key={e.epiId}>{e.quantidade}× {e.nome}{e.tamanho ? ` (${e.tamanho})` : ""} <span className="text-muted-foreground">desde {fmt(e.desde)}</span></li>)}</ul>
          <Link href="/sst/epis" className="text-[11px] text-info hover:underline">Registrar devolução no SST →</Link>
        </>}
      </div>
      {funcionario && <div className="bg-card rounded-xl border border-border p-3">
        <p className="text-xs font-semibold text-muted-foreground mb-1">ASO demissional</p>
        {c.aso.feito ? <p className="text-xs text-success">Feito em {fmt(c.aso.feito.data)}.</p>
          : c.aso.dispensaAte ? <p className="text-xs text-success">Dispensado pela NR-07 — último ASO em {fmt(c.aso.ultimoAso?.data)} vale até {fmt(c.aso.dispensaAte)}.</p>
          : <><p className="text-xs text-warning">Pendente (até 10 dias do término).</p><Link href="/sst/agendamentos" className="text-[11px] text-info hover:underline">Agendar exame →</Link></>}
      </div>}
      <div className="bg-card rounded-xl border border-border p-3">
        <p className="text-xs font-semibold text-muted-foreground mb-1">Acesso ao ERP</p>
        {!c.usuario ? <p className="text-xs text-muted-foreground">Sem usuário no ERP.</p>
          : !c.usuario.ativo ? <p className="text-xs text-success">Usuário {c.usuario.email} desativado.</p>
          : <div className="flex items-center justify-between gap-2"><p className="text-xs text-warning">{c.usuario.email} ainda ativo.</p>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onDesativar} disabled={ocupado}>Desativar e encerrar sessões</Button></div>}
      </div>
    </div>
  );
}

const SIM_NAO = [{ value: "SIM", label: "Sim" }, { value: "TALVEZ", label: "Talvez" }, { value: "NAO", label: "Não" }];

function EntrevistaForm({ d, onSalvo }: { d: Detalhe; onSalvo: () => void }) {
  const e = d.entrevista;
  const [f, setF] = useState(() => ({
    realizadaEm: e?.realizadaEm?.slice(0, 10) ?? hoje(), formato: e?.formato ?? "PRESENCIAL", recusou: !!e?.recusou,
    motivoPrincipal: e?.motivoPrincipal ?? "", motivosSecundarios: e?.motivosSecundarios ?? [], notas: (e?.notas ?? {}) as Record<string, number>,
    voltaria: e?.voltaria ?? "", recomendaria: e?.recomendaria ?? "", oQueManter: e?.oQueManter ?? "", oQueMudar: e?.oQueMudar ?? "", comentarios: e?.comentarios ?? "",
  }));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((s) => ({ ...s, [k]: v })); setOk(false); };

  async function salvar() {
    setErro(""); setSalvando(true);
    const r = await fetch(`/api/rh/desligamentos/${d.id}/entrevista`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Erro ao salvar"); return; }
    setOk(true); onSalvo();
  }

  const motivos = Object.entries(MOTIVOS_SAIDA);
  return (
    <div className="bg-card rounded-xl border border-border p-5 space-y-4 max-w-4xl">
      <p className="text-xs text-muted-foreground">Confidencial — só quem tem o módulo de RH vê as respostas individuais. Os indicadores mostram apenas agregados.</p>
      <div className="grid grid-cols-3 gap-3">
        <div><Label>Realizada em</Label><DatePicker value={f.realizadaEm} onChange={(v) => set("realizadaEm", v || hoje())} /></div>
        <div><Label>Formato</Label><SelectMenu value={f.formato} onChange={(v) => set("formato", v)} options={[{ value: "PRESENCIAL", label: "Presencial" }, { value: "TELEFONE", label: "Telefone" }, { value: "FORMULARIO", label: "Formulário" }]} /></div>
        <label className="flex items-end gap-2 text-sm cursor-pointer pb-2"><input type="checkbox" className="rounded" checked={f.recusou} onChange={(ev) => set("recusou", ev.target.checked)} /> Colaborador recusou a entrevista</label>
      </div>

      {!f.recusou && <>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Motivo principal da saída</Label><SelectMenu value={f.motivoPrincipal} onChange={(v) => set("motivoPrincipal", v)} placeholder="Selecionar…" options={motivos.map(([k, m]) => ({ value: k, label: m.label }))} /></div>
        </div>
        <div>
          <Label>Outros motivos</Label>
          <div className="flex flex-wrap gap-1.5 mt-1">{motivos.filter(([k]) => k !== f.motivoPrincipal).map(([k, m]) => {
            const on = f.motivosSecundarios.includes(k);
            return <button key={k} type="button" onClick={() => set("motivosSecundarios", on ? f.motivosSecundarios.filter((x) => x !== k) : [...f.motivosSecundarios, k])}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>{m.label}</button>;
          })}</div>
        </div>
        <div>
          <Label>Avaliação (1 = muito ruim · 5 = muito bom)</Label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1.5 mt-1">{Object.entries(DIMENSOES_ENTREVISTA).map(([k, l]) => (
            <div key={k} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">{l}</span>
              <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => set("notas", { ...f.notas, [k]: f.notas[k] === n ? 0 : n })}
                  className={cn("w-7 h-7 rounded-md border text-xs", f.notas[k] === n ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-muted")}>{n}</button>
              ))}</div>
            </div>
          ))}</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Voltaria a trabalhar aqui?</Label><SelectMenu value={f.voltaria} onChange={(v) => set("voltaria", v)} placeholder="—" options={SIM_NAO} /></div>
          <div><Label>Recomendaria a empresa a um amigo?</Label><SelectMenu value={f.recomendaria} onChange={(v) => set("recomendaria", v)} placeholder="—" options={SIM_NAO} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>O que a empresa deve manter</Label><Textarea rows={3} value={f.oQueManter} onChange={(ev) => set("oQueManter", ev.target.value)} /></div>
          <div><Label>O que a empresa deve mudar</Label><Textarea rows={3} value={f.oQueMudar} onChange={(ev) => set("oQueMudar", ev.target.value)} /></div>
        </div>
      </>}
      <div><Label>Comentários</Label><Textarea rows={2} value={f.comentarios} onChange={(ev) => set("comentarios", ev.target.value)} /></div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <div className="flex items-center justify-end gap-3">
        {ok && <span className="text-xs text-success">Salvo.</span>}
        <Button onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : e ? "Salvar alterações" : "Registrar entrevista"}</Button>
      </div>
    </div>
  );
}
