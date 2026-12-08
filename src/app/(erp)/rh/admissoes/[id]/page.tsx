"use client";

// Detalhe da admissão: documentos, ASO admissional (agenda na clínica), checklist
// de admissão/onboarding e marcos da experiência. Concluir exige documentos
// obrigatórios + ASO apto (NR-07; exceção só ADMIN, com motivo).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import { UploadAnexo, DocLink } from "@/components/sst/comum";
import { ChecklistTarefas, type Tarefa } from "@/components/rh/desligamento-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { cn } from "@/lib/utils";
import { DECISOES_EXPERIENCIA, ESCOLARIDADES, STATUS_ADMISSAO, TIPOS_CONTRATO } from "@/lib/rh-admissao-const";
import { AlertTriangle, CalendarPlus, CheckCircle2, Loader2, Plus, ShieldAlert, ShieldCheck, UserCheck } from "lucide-react";

type Doc = { id: string; tipo: string; nome: string; obrigatorio: boolean; status: string; documentoId: string | null; observacao: string | null; recebidoEm: string | null; recebidoPor: string | null };
type Marco = { id: string; marco: number; venceEm: string; decisao: string | null; decididoPor: string | null; decididoEm: string | null; observacao: string | null; desligamentoId: string | null };
type Situacao = {
  docsPendentes: string[]; aso: { id: string; data: string; resultado: string } | null; asoInapto: boolean;
  agendamento: { id: string; data: string; periodo: string; status: string; clinica: string } | null;
  episFaltando: string[]; integracao: { feita: boolean; tipoExiste: boolean }; treinamentosFaltando: string[];
  usuario: { id: string; email: string } | null; podeConcluir: boolean; bloqueios: string[];
};
type Detalhe = {
  id: string; numero: string; nome: string; cpf: string | null; status: string; recontratacao: boolean; tipoContrato: string; tipoColaborador: string;
  salario: string | null; dataPrevistaInicio: string; dataInicio: string | null; experienciaDias1: number; experienciaDias2: number;
  asoExcecaoMotivo: string | null; asoExcecaoPor: string | null; escolaridade: string | null; valeTransporte: boolean | null; numeroCalcado: string | null; primeiroEmprego: boolean | null; canceladaMotivo: string | null; observacoes: string | null; criadoPor: string | null; concluidaEm: string | null;
  cargo: { id: string; nome: string; salarioMin: string | null; salarioMax: string | null } | null;
  colaborador: { id: string; nome: string; ativo: boolean; telefone: string | null; email: string | null; usuarioId: string | null };
  documentos: Doc[]; experiencias: Marco[]; tarefas: Tarefa[]; situacao: Situacao | null;
  setorNome: string | null; funcao: { id: string; nome: string } | null; horarioNome: string | null; gestorNome: string | null; souAdmin: boolean;
};

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const brl = (v: string | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const hoje = () => new Date().toISOString().slice(0, 10);
type Aba = "documentos" | "aso" | "checklist" | "experiencia";

export default function AdmissaoDetalhePage() {
  const { id } = useParams<{ id: string }>();
  const [a, setA] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState<Aba>("documentos");
  const [ocupado, setOcupado] = useState(false);
  const [dlg, setDlg] = useState<null | { tipo: "cancelar" | "excecaoAso" | "dispensarTarefa" | "dispensarDoc"; alvoId?: string }>(null);
  const [texto, setTexto] = useState("");
  const [concluir, setConcluir] = useState<string | null>(null);
  useTabTitle(a ? `${a.numero} — ${a.nome}` : "Admissão");

  const load = useCallback(async () => {
    const r = await fetch(`/api/rh/admissoes/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro ao carregar"); return; }
    setA(j.data);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function chamar(url: string, method: string, body: unknown) {
    setOcupado(true); setErro("");
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Erro"); return false; }
    await load(); return true;
  }
  const acao = (body: Record<string, unknown>) => chamar(`/api/rh/admissoes/${id}/acoes`, "POST", body);
  const doc = (body: Record<string, unknown>) => chamar(`/api/rh/admissoes/${id}/documentos`, "PATCH", body);
  const tarefa = (body: Record<string, unknown>) => chamar(`/api/rh/admissoes/${id}/tarefas`, "PATCH", body);

  async function confirmarDlg() {
    if (!dlg || !texto.trim()) return;
    const ok = dlg.tipo === "cancelar" ? await acao({ acao: "cancelar", motivo: texto })
      : dlg.tipo === "excecaoAso" ? await acao({ acao: "excecaoAso", motivo: texto })
      : dlg.tipo === "dispensarTarefa" ? await tarefa({ tarefaId: dlg.alvoId, acao: "dispensar", motivo: texto })
      : await doc({ docId: dlg.alvoId, acao: "dispensar", motivo: texto });
    if (ok) { setDlg(null); setTexto(""); }
  }

  if (!a) return <div className="flex justify-center py-24">{erro ? <p className="text-sm text-danger">{erro}</p> : <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />}</div>;

  const andamento = a.status === "EM_ANDAMENTO";
  const clt = a.tipoColaborador === "FUNCIONARIO";
  const s = a.situacao;
  const docsOk = a.documentos.filter((d) => d.obrigatorio && d.status !== "PENDENTE").length;
  const docsTotal = a.documentos.filter((d) => d.obrigatorio).length;
  const abas: [Aba, string][] = [
    ["documentos", `Documentos (${docsOk}/${docsTotal})`],
    ...(clt ? [["aso", s?.aso ? "ASO · apto" : "ASO · pendente"] as [Aba, string]] : []),
    ["checklist", `Checklist (${a.tarefas.filter((t) => t.concluidaEm).length}/${a.tarefas.length})`],
    ...(a.experiencias.length ? [["experiencia", "Experiência"] as [Aba, string]] : []),
  ];

  return (
    <div>
      <PageHeader title={`${a.numero} — ${a.nome}`} subtitle={`${TIPOS_CONTRATO[a.tipoContrato]?.label ?? a.tipoContrato}${a.recontratacao ? " · recontratação" : ""}`}
        breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Admissões", href: "/rh/admissoes" }, { label: a.numero }]}
        action={andamento && <div className="flex items-center gap-2">
          {clt && !s?.aso && !a.asoExcecaoMotivo && a.souAdmin && <Button variant="outline" onClick={() => { setTexto(""); setDlg({ tipo: "excecaoAso" }); }} disabled={ocupado} className="gap-1.5 text-warning"><ShieldAlert className="w-4 h-4" /> Liberar sem ASO</Button>}
          <Button onClick={() => setConcluir(a.dataPrevistaInicio.slice(0, 10))} disabled={ocupado || !s?.podeConcluir} title={s?.bloqueios.join(" · ")} className="gap-1.5"><UserCheck className="w-4 h-4" /> Concluir admissão</Button>
          <Button variant="ghost" onClick={() => { setTexto(""); setDlg({ tipo: "cancelar" }); }} disabled={ocupado} className="text-muted-foreground">Cancelar</Button>
        </div>} />

      <div className="px-8 pb-8 space-y-4">
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {andamento && s && !s.podeConcluir && (
          <div className="rounded-lg border border-warning/40 bg-warning/5 px-4 py-2.5 text-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
            <div><p className="font-medium">Para concluir falta:</p><ul className="text-xs text-muted-foreground list-disc ml-4">{s.bloqueios.map((b) => <li key={b}>{b}</li>)}</ul></div>
          </div>
        )}
        {a.asoExcecaoMotivo && <p className="text-xs text-warning">Liberada sem ASO por {a.asoExcecaoPor}: {a.asoExcecaoMotivo}</p>}
        {a.status === "CANCELADA" && <p className="text-sm text-muted-foreground">Cancelada: {a.canceladaMotivo}</p>}

        <div className="bg-card rounded-xl border border-border p-4 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3 text-sm">
          <Campo l="Situação">{STATUS_ADMISSAO[a.status] ?? a.status}{a.concluidaEm && <span className="block text-[11px] text-muted-foreground">em {fmt(a.concluidaEm)}</span>}</Campo>
          <Campo l="Cadastro"><Link href={`/empresa/colaboradores/${a.colaborador.id}`} className="text-info hover:underline">{a.colaborador.nome}</Link>
            <span className="block text-[11px] text-muted-foreground">{a.colaborador.ativo ? "ativo" : "pré-admissão (inativo)"}{a.cpf ? ` · ${a.cpf}` : ""}</span></Campo>
          <Campo l={a.dataInicio ? "Início" : "Início previsto"}>
            {andamento ? <DatePicker value={a.dataPrevistaInicio.slice(0, 10)} onChange={(v) => v && chamar(`/api/rh/admissoes/${id}`, "PATCH", { dataPrevistaInicio: v })} /> : fmt(a.dataInicio ?? a.dataPrevistaInicio)}
          </Campo>
          <Campo l="Cargo">{a.cargo?.nome ?? "—"}<span className="block text-[11px] text-muted-foreground">Função SST: {a.funcao?.nome ?? "—"}</span></Campo>
          <Campo l="Setor">{a.setorNome ?? "—"}</Campo>
          <Campo l="Salário">{brl(a.salario)}{a.cargo && (a.cargo.salarioMin || a.cargo.salarioMax) && <span className="block text-[11px] text-muted-foreground">faixa {brl(a.cargo.salarioMin)} a {brl(a.cargo.salarioMax)}</span>}</Campo>
          <Campo l="Horário">{a.horarioNome ?? "—"}</Campo>
          <Campo l="Gestor direto">{a.gestorNome ?? "—"}</Campo>
          {TIPOS_CONTRATO[a.tipoContrato]?.experiencia && <Campo l="Experiência">{a.experienciaDias1}{a.experienciaDias2 ? ` + ${a.experienciaDias2}` : ""} dias</Campo>}
          <Campo l="Grau de instrução">{andamento
            ? <SelectMenu value={a.escolaridade ?? ""} onChange={(v) => chamar(`/api/rh/admissoes/${id}`, "PATCH", { escolaridade: v || null })} placeholder="—" options={Object.entries(ESCOLARIDADES).map(([value, label]) => ({ value, label }))} />
            : a.escolaridade ? ESCOLARIDADES[a.escolaridade] ?? a.escolaridade : "—"}</Campo>
          <Campo l="Vale-transporte">{andamento
            ? <SelectMenu value={a.valeTransporte == null ? "" : a.valeTransporte ? "SIM" : "NAO"} onChange={(v) => chamar(`/api/rh/admissoes/${id}`, "PATCH", { valeTransporte: v ? v === "SIM" : null })} placeholder="—" options={[{ value: "SIM", label: "Opta" }, { value: "NAO", label: "Não opta" }]} />
            : a.valeTransporte == null ? "—" : a.valeTransporte ? "Opta" : "Não opta"}</Campo>
          <Campo l="Nº do calçado">{andamento
            ? <Input className="h-8" defaultValue={a.numeroCalcado ?? ""} onBlur={(e) => e.target.value !== (a.numeroCalcado ?? "") && chamar(`/api/rh/admissoes/${id}`, "PATCH", { numeroCalcado: e.target.value })} />
            : a.numeroCalcado ?? "—"}</Campo>
          <Campo l="Emprego">{andamento
            ? <SelectMenu value={a.primeiroEmprego == null ? "" : a.primeiroEmprego ? "SIM" : "NAO"} onChange={(v) => chamar(`/api/rh/admissoes/${id}`, "PATCH", { primeiroEmprego: v ? v === "SIM" : null })} placeholder="—" options={[{ value: "SIM", label: "1º emprego" }, { value: "NAO", label: "Reemprego" }]} />
            : a.primeiroEmprego == null ? "—" : a.primeiroEmprego ? "1º emprego" : "Reemprego"}</Campo>
          {a.observacoes && <Campo l="Observações" span>{a.observacoes}</Campo>}
        </div>

        <div className="flex gap-1 border-b border-border">
          {abas.map(([k, l]) => (
            <button key={k} onClick={() => setAba(k)} className={cn("px-3 py-2 text-sm border-b-2 -mb-px", aba === k ? "border-primary text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
          ))}
        </div>

        {aba === "documentos" && <Documentos a={a} editavel={andamento} doc={doc} onDispensar={(docId) => { setTexto(""); setDlg({ tipo: "dispensarDoc", alvoId: docId }); }}
          onAdicionar={(nome) => chamar(`/api/rh/admissoes/${id}/documentos`, "POST", { nome })} />}
        {aba === "aso" && s && <Aso a={a} s={s} onAgendado={load} />}
        {aba === "checklist" && <div className="space-y-3">
          {s && <Integracoes s={s} temFuncao={!!a.funcao} />}
          <ChecklistTarefas tarefas={a.tarefas} editavel={a.status !== "CANCELADA"} onAcao={(tid, ac) => tarefa({ tarefaId: tid, acao: ac })} onDispensar={(tid) => { setTexto(""); setDlg({ tipo: "dispensarTarefa", alvoId: tid }); }} />
        </div>}
        {aba === "experiencia" && <div className="bg-card rounded-xl border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2 font-semibold">Marco</th><th className="text-left px-3 py-2 font-semibold">Vence</th><th className="text-left px-3 py-2 font-semibold">Decisão</th><th className="text-left px-3 py-2 font-semibold">Por</th></tr></thead>
            <tbody>{a.experiencias.map((m) => (
              <tr key={m.id} className="border-t border-border/60">
                <td className="px-4 py-2">{m.marco}º</td><td className="px-3 py-2 text-muted-foreground">{fmt(m.venceEm)}</td>
                <td className="px-3 py-2">{m.decisao ? DECISOES_EXPERIENCIA[m.decisao] ?? m.decisao : <Link href="/rh/experiencia" className="text-warning hover:underline">pendente — decidir</Link>}
                  {m.desligamentoId && <Link href={`/rh/desligamentos/${m.desligamentoId}`} className="ml-2 text-xs text-info hover:underline">desligamento</Link>}
                  {m.observacao && <span className="block text-[11px] text-muted-foreground">{m.observacao}</span>}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{m.decididoPor ?? "—"}{m.decididoEm && ` · ${fmt(m.decididoEm)}`}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>}
      </div>

      <Dialog open={!!dlg} onOpenChange={(o) => !o && setDlg(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{dlg?.tipo === "cancelar" ? "Cancelar admissão" : dlg?.tipo === "excecaoAso" ? "Liberar a conclusão sem ASO" : "Dispensar"}</DialogTitle></DialogHeader>
          {dlg?.tipo === "excecaoAso" && <p className="text-sm text-warning">A NR-07 exige o ASO admissional antes de o empregado assumir as atividades. A liberação fica registrada com o seu nome.</p>}
          {dlg?.tipo === "cancelar" && <p className="text-sm text-muted-foreground">O cadastro da pré-admissão continua inativo (histórico de ASO/exames preservado).</p>}
          <div><Label>Motivo</Label><Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} autoFocus /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDlg(null)}>Voltar</Button>
            <Button variant={dlg?.tipo === "cancelar" || dlg?.tipo === "excecaoAso" ? "destructive" : "default"} disabled={!texto.trim() || ocupado} onClick={confirmarDlg}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={concluir !== null} onOpenChange={(o) => !o && setConcluir(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Concluir admissão</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Data de início (registro)</Label><DatePicker value={concluir ?? ""} onChange={(v) => setConcluir(v || hoje())} /></div>
            <ul className="text-xs text-muted-foreground list-disc ml-4 space-y-0.5">
              <li>{a.nome} fica <strong>ativo</strong> e entra no histórico (admissão nesta data).</li>
              {a.funcao && <li>Função SST <strong>{a.funcao.nome}</strong> passa a valer — o SST começa a cobrar EPIs, exames e treinamentos.</li>}
              {a.horarioNome && <li>Escala: {a.horarioNome}.</li>}
              {TIPOS_CONTRATO[a.tipoContrato]?.experiencia && <li>Marcos da experiência: {a.experienciaDias1} dias{a.experienciaDias2 ? ` e ${a.experienciaDias1 + a.experienciaDias2} dias` : ""} — o gestor é avisado 10 dias antes.</li>}
            </ul>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConcluir(null)}>Voltar</Button>
            <Button disabled={ocupado || !concluir} onClick={async () => { if (await acao({ acao: "concluir", dataInicio: concluir })) setConcluir(null); }}>Concluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Campo({ l, children, span }: { l: string; children: React.ReactNode; span?: boolean }) {
  return <div className={cn(span && "col-span-2 lg:col-span-4")}><p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-0.5">{l}</p><div className="text-foreground">{children}</div></div>;
}

function Documentos({ a, editavel, doc, onDispensar, onAdicionar }: {
  a: Detalhe; editavel: boolean; doc: (b: Record<string, unknown>) => Promise<boolean>; onDispensar: (docId: string) => void; onAdicionar: (nome: string) => Promise<boolean>;
}) {
  const [novo, setNovo] = useState("");
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr>
          <th className="w-8" /><th className="text-left px-3 py-2 font-semibold">Documento</th><th className="text-left px-3 py-2 font-semibold">Arquivo</th><th className="text-left px-3 py-2 font-semibold">Situação</th><th className="w-48" />
        </tr></thead>
        <tbody>{a.documentos.map((d) => (
          <tr key={d.id} className="border-t border-border/60">
            <td className="pl-4 py-2">{d.status === "RECEBIDO" ? <CheckCircle2 className="w-4 h-4 text-success" /> : d.status === "DISPENSADO" ? <CheckCircle2 className="w-4 h-4 text-muted-foreground" /> : <span className={cn("block w-4 h-4 rounded-full border", d.obrigatorio ? "border-warning" : "border-muted-foreground/40")} />}</td>
            <td className="px-3 py-2">{d.nome}{!d.obrigatorio && <span className="ml-1.5 text-[10px] text-muted-foreground">(se aplicável)</span>}</td>
            <td className="px-3 py-2">{d.documentoId ? <DocLink id={d.documentoId} label="ver" />
              : editavel ? <UploadAnexo tipo="admissao" endpoint="/api/rh/anexos" titulo={`${d.nome} — ${a.nome}`} colaboradorId={a.colaborador.id} value={null} label="anexar"
                  onChange={(docId) => docId && doc({ docId: d.id, acao: "receber", documentoId: docId })} /> : <span className="text-xs text-muted-foreground/60">—</span>}</td>
            <td className="px-3 py-2 text-xs">{d.status === "PENDENTE" ? <span className={d.obrigatorio ? "text-warning" : "text-muted-foreground"}>pendente</span>
              : <span className="text-muted-foreground">{d.status === "RECEBIDO" ? "recebido" : `dispensado: ${d.observacao}`} · {d.recebidoPor} {fmt(d.recebidoEm)}</span>}</td>
            <td className="px-3 py-2 text-right whitespace-nowrap">{editavel && (d.status === "PENDENTE" ? <>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => doc({ docId: d.id, acao: "receber" })} title="Conferido no original, sem arquivo">Recebido</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={() => onDispensar(d.id)}>Dispensar</Button>
            </> : <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={() => doc({ docId: d.id, acao: "reabrir" })}>Reabrir</Button>)}</td>
          </tr>
        ))}</tbody>
      </table>
      {editavel && <div className="border-t border-border/60 px-3 py-2 flex items-center gap-2">
        <Input className="h-8 w-80" value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Outro documento (ex.: certificado NR-35 anterior)" />
        <Button size="sm" variant="ghost" className="gap-1 text-xs" disabled={!novo.trim()} onClick={async () => { if (await onAdicionar(novo)) setNovo(""); }}><Plus className="w-3.5 h-3.5" /> Adicionar</Button>
      </div>}
    </div>
  );
}

function Aso({ a, s, onAgendado }: { a: Detalhe; s: Situacao; onAgendado: () => void }) {
  const [lk, setLk] = useState<{ clinicas: { id: string; nome: string }[]; tipos: { id: string; nome: string; clinico: boolean }[]; sugeridos: string[] } | null>(null);
  const [clinicaId, setClinicaId] = useState("");
  const [data, setData] = useState("");
  const [periodo, setPeriodo] = useState("MANHA");
  const [exames, setExames] = useState<string[]>([]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const podeAgendar = a.status === "EM_ANDAMENTO" && !s.aso && (!s.agendamento || ["REALIZADO", "FALTOU", "CANCELADO"].includes(s.agendamento.status));
  useEffect(() => {
    if (!podeAgendar) return;
    fetch(`/api/rh/admissoes/${a.id}/aso`).then((r) => r.json()).then((j) => {
      if (!j.data) return;
      setLk(j.data); setExames(j.data.sugeridos);
      if (j.data.clinicas.length === 1) setClinicaId(j.data.clinicas[0].id);
    }).catch(() => {});
  }, [a.id, podeAgendar]);

  async function agendar() {
    setErro(""); setSalvando(true);
    const r = await fetch(`/api/rh/admissoes/${a.id}/aso`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clinicaId, data, periodo, exames }) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Erro ao agendar"); return; }
    onAgendado();
  }

  return (
    <div className="space-y-3">
      <div className="bg-card rounded-xl border border-border p-4 text-sm space-y-1">
        {s.aso ? <p className="flex items-center gap-2 text-success"><ShieldCheck className="w-4 h-4" /> ASO admissional {s.aso.resultado === "APTO_RESTRICOES" ? "apto com restrições" : "apto"} em {fmt(s.aso.data)}.</p>
          : s.asoInapto ? <p className="flex items-center gap-2 text-danger"><ShieldAlert className="w-4 h-4" /> ASO admissional INAPTO — a admissão não pode ser concluída.</p>
          : <p className="flex items-center gap-2 text-warning"><ShieldAlert className="w-4 h-4" /> Sem ASO admissional. Ele precisa ser feito antes do início (NR-07).</p>}
        {s.agendamento && <p className="text-xs text-muted-foreground">Agendado na {s.agendamento.clinica} em {fmt(s.agendamento.data)} ({s.agendamento.periodo === "MANHA" ? "manhã" : "tarde"}) — {s.agendamento.status.toLowerCase()}. O SST registra o ASO no retorno (Agendamentos).</p>}
        <Link href={`/sst/colaboradores/${a.colaborador.id}`} className="text-xs text-info hover:underline">Ficha SST do colaborador →</Link>
      </div>
      {podeAgendar && lk && (
        <div className="bg-card rounded-xl border border-border p-4 space-y-3 max-w-3xl">
          <p className="text-sm font-semibold flex items-center gap-1.5"><CalendarPlus className="w-4 h-4" /> Agendar ASO admissional</p>
          <div className="grid grid-cols-3 gap-3">
            <div><Label>Clínica</Label><SelectMenu value={clinicaId} onChange={setClinicaId} placeholder="Selecionar…" options={lk.clinicas.map((c) => ({ value: c.id, label: c.nome }))} /></div>
            <div><Label>Data</Label><DatePicker value={data} onChange={setData} /></div>
            <div><Label>Período</Label><SelectMenu value={periodo} onChange={setPeriodo} options={[{ value: "MANHA", label: "Manhã" }, { value: "TARDE", label: "Tarde" }]} /></div>
          </div>
          <div>
            <Label>Exames <span className="text-muted-foreground font-normal text-xs">(sugeridos pela função SST do cargo)</span></Label>
            <div className="flex flex-wrap gap-1.5 mt-1">{lk.tipos.map((t) => {
              const on = exames.includes(t.id);
              return <button key={t.id} type="button" onClick={() => setExames(on ? exames.filter((x) => x !== t.id) : [...exames, t.id])}
                className={cn("rounded-full border px-2.5 py-0.5 text-xs", on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>{t.nome}</button>;
            })}</div>
          </div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          <div className="flex justify-end"><Button onClick={agendar} disabled={salvando || !clinicaId || !data || exames.length === 0}>{salvando ? "Agendando…" : "Agendar"}</Button></div>
        </div>
      )}
    </div>
  );
}

function Integracoes({ s, temFuncao }: { s: Situacao; temFuncao: boolean }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
      <div className="bg-card rounded-xl border border-border p-3">
        <p className="font-semibold text-muted-foreground mb-1">EPIs obrigatórios da função</p>
        {!temFuncao ? <p className="text-muted-foreground">Cargo sem função SST.</p> : s.episFaltando.length === 0 ? <p className="text-success">Todos entregues.</p>
          : <><p className="text-warning">Faltam: {s.episFaltando.join(", ")}</p><Link href="/sst/epis" className="text-info hover:underline">Registrar entrega no SST →</Link></>}
      </div>
      <div className="bg-card rounded-xl border border-border p-3">
        <p className="font-semibold text-muted-foreground mb-1">Integração e treinamentos</p>
        {!s.integracao.tipoExiste ? <p className="text-muted-foreground">Sem tipo de treinamento "Integração" no SST — a tarefa fica manual.</p>
          : s.integracao.feita ? <p className="text-success">Integração feita.</p> : <p className="text-warning">Integração pendente.</p>}
        {s.treinamentosFaltando.length > 0 && <p className="text-warning mt-1">Função exige: {s.treinamentosFaltando.join(", ")}</p>}
        <Link href="/sst/treinamentos" className="text-info hover:underline">Treinamentos no SST →</Link>
      </div>
      <div className="bg-card rounded-xl border border-border p-3">
        <p className="font-semibold text-muted-foreground mb-1">Acesso ao ERP</p>
        {s.usuario ? <p className="text-success">Usuário {s.usuario.email}.</p> : <><p className="text-muted-foreground">Sem usuário. Se o cargo usar o ERP, crie e vincule ao colaborador.</p><Link href="/admin/usuarios" className="text-info hover:underline">Usuários →</Link></>}
      </div>
    </div>
  );
}
