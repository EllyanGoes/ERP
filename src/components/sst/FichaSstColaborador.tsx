"use client";

// Ficha SST do colaborador: função vigente, pendências, EPIs (entregar /
// trocar / devolver com termo e saída de estoque), ASOs e exames.
// Usada na página /sst/colaboradores/[id] e como aba "Saúde e Segurança" do
// cadastro em /empresa/colaboradores/[id] (embutido = sem cabeçalho/margens).
import { useCallback, useEffect, useState } from "react";
import { usePersistedState } from "@/lib/use-persisted-state";
import Link from "next/link";
import { CertificadoBadge, statusCertificado } from "@/components/sst/TurmaTreinamentoDialog";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTabTitle } from "@/lib/tabs-context";
import { cn } from "@/lib/utils";
import { Loader2, HardHat, Stethoscope, Trash2, Plus, Printer, GraduationCap, FileText, Pencil, Paperclip, Lock, LockOpen, ShieldCheck, Smartphone } from "lucide-react";
import AssinaturaEpiDialog from "@/components/sst/AssinaturaEpiDialog";
import EnviarLinkAssinaturaDialog from "@/components/sst/EnviarLinkAssinaturaDialog";
import TermoAssinadoDialog from "@/components/sst/TermoAssinadoDialog";
import { FaixaAdesao } from "@/components/sst/AdesaoAssinatura";
import { Semaforo, SeloAfastado, UploadAnexo, DocLink, AcoesLinha, fmtData, hojeISO, useLookups, TIPO_ASO, RESULTADO_ASO, TIPO_ENTREGA, type Pendencia } from "@/components/sst/comum";
import EntregaEpiDialog from "@/components/sst/EntregaEpiDialog";
import CautelaEpiDialog from "@/components/sst/CautelaEpiDialog";
import MedicoSelect, { crmCompleto } from "@/components/sst/MedicoSelect";

type Ficha = {
  id: string; nome: string; ativo: boolean; cargo: string | null; matricula: string | null; dataAdmissao: string | null; dataDemissao: string | null;
  afastamento: { desde: string; ate: string | null; motivo: string | null } | null;
  setor: { nome: string } | null;
  sstFuncoes: { id: string; inicio: string; fim: string | null; funcao: { id: string; nome: string; requisitosExame: { periodicidadeMeses: number; exameTipo: { id: string; nome: string } }[]; requisitosTreinamento: { treinamentoTipo: { id: string; nome: string; validadeMeses: number | null } }[] } }[];
  sstTreinamentos: { validade: string | null; aprovado: boolean; certificadoDocumentoId: string | null; certificadoSolicitadoEm?: string | null; treinamento: { id: string; tipoId: string; data: string; instrutor: string | null; cargaHoraria: number | null; tipo: { nome: string; norma: string | null; emiteCertificado?: boolean } } }[];
  sstEpiEntregas: { id: string; epiId: string; tipo: string; data: string; vencimentoUso: string | null; quantidade: number; tamanho: string | null; ca?: string | null; motivo: string | null; documentoId: string | null; movimentacaoEstoqueId: string | null; assinatura?: { id: string; codigo: string; assinadoEm: string | null; seloTitular: string | null } | null; epi: { nome: string; ca: string | null }; ficha: { id: string; numero: number; documentoId: string | null; historico?: boolean; fechadaEm?: string | null } | null }[];
  sstExames: { id: string; exameTipoId: string; data: string; resultado: string | null; observacao: string | null; documentoId: string | null; asoId: string | null; exameTipo: { nome: string }; aso: { tipo: string; data: string } | null }[];
  sstAsos: { id: string; tipo: string; data: string; validade: string | null; resultado: string; restricoes: string | null; medico: string | null; crm: string | null; medicoId: string | null; documentoId: string | null; exames: { exameTipoId: string; data: string; resultado: string | null; exameTipo: { nome: string } }[] }[];
  pendencias: Pendencia[];
  fichaAberta: { id: string; numero: number; data: string; _count: { itens: number } } | null;
  linksPendentes?: { id: string; validoAte: string; enviadoEm: string; entregaIds: string[] }[];
  telefone?: string | null;
  adesaoAssinaturaEm?: string | null; adesaoAssinaturaDocId?: string | null; adesaoAssinaturaTelefone?: string | null;
  episStatus: { epi: { id: string; nome: string; vidaUtilDias: number | null; ca: string | null; descartavel?: boolean }; obrigatorio: boolean; quantidade: number; entregaVigente: { data: string; vencimentoUso: string | null } | null }[];
};
type Funcao = { id: string; nome: string; ativo: boolean };
type Epi = { id: string; nome: string; ca: string | null; vidaUtilDias: number | null; itemId: string | null; ativo: boolean };
type ExameTipo = { id: string; nome: string; ativo?: boolean };

/** Abas da ficha: uma por necessidade (exigência + registros empilhados). */
type AbaFicha = "epis" | "exames" | "treinamentos";
const ABAS_FICHA: AbaFicha[] = ["epis", "exames", "treinamentos"];
/** Pendências (calculadas no servidor, as mesmas do selo) que pertencem a cada aba. */
function abaDaPendencia(tipo: string): AbaFicha | null {
  if (tipo.startsWith("EPI_") || tipo.startsWith("FICHA_EPI")) return "epis";
  if (tipo.startsWith("ASO_") || tipo.startsWith("EXAME_")) return "exames";
  if (tipo.startsWith("TREINAMENTO_")) return "treinamentos";
  return null;
}

/** Rótulo de seção dentro da aba ("O que a função exige" / "Entregas e registros"). */
function Secao({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground px-1 -mb-3">{children}</p>;
}

/** Cartão de cada seção da aba. */
function Card({ icon, titulo, acao, children }: { icon: React.ReactNode; titulo: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-card rounded-xl border border-border h-full min-w-0 flex flex-col">
      <div className="px-4 py-3 border-b border-border bg-muted flex items-center justify-between gap-2 rounded-t-xl">
        <h2 className="font-semibold text-sm text-foreground inline-flex items-center gap-2">{icon} {titulo}</h2>
        {acao}
      </div>
      <div className="flex-1 overflow-x-auto">{children}</div>
    </section>
  );
}

export default function FichaSstColaborador({ id, embutido = false }: { id: string; embutido?: boolean }) {
  const [f, setF] = useState<Ficha | null>(null);
  const [loading, setLoading] = useState(true);
  const [funcoes, setFuncoes] = useState<Funcao[]>([]);
  const [epis, setEpis] = useState<Epi[]>([]);
  const [exameTipos, setExameTipos] = useState<ExameTipo[]>([]);
  const lk = useLookups();
  useTabTitle(embutido ? null : f ? `SST · ${f.nome}` : "SST");

  // Aba ativa: ?aba= na URL (link direto / voltar) e, sem ela, a última usada
  // pelo usuário. Embutida no cadastro do colaborador não mexe na URL.
  const [abaSalva, setAbaSalva] = usePersistedState<AbaFicha>("sst:ficha-colaborador:aba", "epis");
  const aba: AbaFicha = ABAS_FICHA.includes(abaSalva) ? abaSalva : "epis";
  useEffect(() => {
    if (embutido) return;
    const q = new URLSearchParams(window.location.search).get("aba") as AbaFicha | null;
    if (q && ABAS_FICHA.includes(q)) setAbaSalva(q);
  }, [embutido, setAbaSalva]);
  function setAba(a: AbaFicha) {
    setAbaSalva(a);
    if (embutido) return;
    const url = new URL(window.location.href);
    url.searchParams.set("aba", a);
    window.history.replaceState(window.history.state, "", url.toString());
  }

  const load = useCallback(async () => {
    const j = await fetch(`/api/sst/colaboradores/${id}`).then((r) => r.json()).catch(() => null);
    setF(j?.data ?? null); setLoading(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch("/api/sst/funcoes").then((r) => r.json()).then((j) => setFuncoes(j.data ?? []));
    fetch("/api/sst/epis").then((r) => r.json()).then((j) => setEpis(j.data ?? []));
    fetch("/api/sst/exames-tipos").then((r) => r.json()).then((j) => setExameTipos((j.data ?? []).filter((t: { clinico?: boolean }) => !t.clinico)));
  }, []);

  // ── Função ──
  const [dlgFuncao, setDlgFuncao] = useState(false);
  const [fFuncaoId, setFFuncaoId] = useState("");
  const [fInicio, setFInicio] = useState(hojeISO());
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  async function salvarFuncao() {
    setSalvando(true); setErro("");
    const res = await fetch(`/api/sst/colaboradores/${id}/funcao`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ funcaoId: fFuncaoId || null, inicio: fInicio }) });
    const j = await res.json().catch(() => ({}));
    setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro"); return; }
    setDlgFuncao(false); load();
  }

  // ── Entrega de EPI (diálogo compartilhado: vários EPIs → ficha p/ assinar) ──
  const [dlgEpi, setDlgEpi] = useState(false);
  const [epiInicial, setEpiInicial] = useState<string | null>(null);
  function abrirEntrega(epiId = "") { setEpiInicial(epiId || null); setDlgEpi(true); }
  // Ações da ficha (as mesmas da aba Fichas em EPIs): anexar o papel/termo
  // assinado (fecha a de histórico), fechar sem anexo e reabrir.
  type FichaAlvo = { id: string; numero: number; historico: boolean; fechadaEm: string | null; linhas: number };
  const [anexar, setAnexar] = useState<FichaAlvo | null>(null);
  // Assinatura eletrônica na tela: linhas da entrega a assinar.
  const [assinar, setAssinar] = useState<string[] | null>(null);
  const [linkPara, setLinkPara] = useState<string[] | null>(null);
  const [verTermo, setVerTermo] = useState<string | null>(null);
  async function patchFicha(fichaId: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/sst/entregas/fichas/${fichaId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Erro ao atualizar a ficha"); }
    setAnexar(null); load();
  }

  // ── ASO ──
  const [dlgAso, setDlgAso] = useState(false);
  // Lançar exame avulso (com vínculo opcional a um ASO já lançado).
  const [dlgExame, setDlgExame] = useState(false);
  const [eData, setEData] = useState(hojeISO());
  const [eSel, setESel] = useState<Record<string, boolean>>({});
  const [eResultado, setEResultado] = useState("");
  const [eObs, setEObs] = useState("");
  const [eAsoId, setEAsoId] = useState("");
  const [eDoc, setEDoc] = useState<string | null>(null);
  const [aTipo, setATipo] = useState("PERIODICO");
  const [aData, setAData] = useState(hojeISO());
  const [aValidade, setAValidade] = useState("");
  const [aResultado, setAResultado] = useState("APTO");
  const [aRestricoes, setARestricoes] = useState("");
  const [aMedico, setAMedico] = useState("");
  const [aCrm, setACrm] = useState("");
  const [aMedicoId, setAMedicoId] = useState("");
  const [aDoc, setADoc] = useState<string | null>(null);
  const [aExames, setAExames] = useState<Record<string, boolean>>({});
  const [aEditId, setAEditId] = useState<string | null>(null);
  const [eEditId, setEEditId] = useState<string | null>(null);
  function abrirAso() {
    setAEditId(null);
    setATipo("PERIODICO"); setAData(hojeISO()); setAValidade(""); setAResultado("APTO"); setARestricoes(""); setAMedico(""); setACrm(""); setAMedicoId(""); setADoc(null); setErro("");
    // pré-marca os exames exigidos pela função
    const exigidos = f?.sstFuncoes.find((v) => !v.fim)?.funcao.requisitosExame.map((r) => r.exameTipo.id) ?? [];
    setAExames(Object.fromEntries(exigidos.map((e) => [e, true])));
    setDlgAso(true);
  }
  /** Edita um ASO lançado (mesmo diálogo; exames marcados = exames ligados a ele). */
  function editarAso(a: Ficha["sstAsos"][number]) {
    setAEditId(a.id); setATipo(a.tipo); setAData(a.data.slice(0, 10)); setAValidade(a.validade ? a.validade.slice(0, 10) : ""); setAResultado(a.resultado);
    setARestricoes(a.restricoes ?? ""); setAMedico(a.medico ?? ""); setACrm(a.crm ?? ""); setAMedicoId(a.medicoId ?? ""); setADoc(a.documentoId); setErro("");
    setAExames(Object.fromEntries(a.exames.map((e) => [e.exameTipoId, true])));
    setDlgAso(true);
  }
  async function salvarAso() {
    setSalvando(true); setErro("");
    if (aEditId) {
      const res = await fetch(`/api/sst/asos/${aEditId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: aTipo, data: aData, validade: aValidade || null, resultado: aResultado, restricoes: aRestricoes || null, medicoId: aMedicoId || null, medico: aMedico || null, crm: aCrm || null, documentoId: aDoc, exames: Object.entries(aExames).filter(([, v]) => v).map(([k]) => k) }) });
      const j = await res.json().catch(() => ({}));
      setSalvando(false);
      if (!res.ok) { setErro(j.error || "Erro"); return; }
      setDlgAso(false); load(); return;
    }
    const exames = Object.entries(aExames).filter(([, v]) => v).map(([exameTipoId]) => ({ exameTipoId, data: aData }));
    const res = await fetch("/api/sst/asos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ colaboradorId: id, tipo: aTipo, data: aData, validade: aValidade || null, resultado: aResultado, restricoes: aRestricoes || null, medicoId: aMedicoId || null, medico: aMedico || null, crm: aCrm || null, documentoId: aDoc, exames }) });
    const j = await res.json().catch(() => ({}));
    setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro"); return; }
    setDlgAso(false); load();
  }
  function abrirExame() {
    setEEditId(null);
    setEData(hojeISO()); setEResultado(""); setEObs(""); setEDoc(null); setErro("");
    // Pré-marca os exames exigidos que estão pendentes (nunca feitos ou vencidos).
    const pend = f?.pendencias.filter((p) => p.tipo === "EXAME_PENDENTE" && p.referenciaId).map((p) => p.referenciaId!) ?? [];
    setESel(Object.fromEntries(pend.map((x) => [x, true])));
    setEAsoId(f?.sstAsos[0]?.id ?? "");
    setDlgExame(true);
  }
  function editarExame(e: Ficha["sstExames"][number]) {
    setEEditId(e.id); setEData(e.data.slice(0, 10)); setEResultado(e.resultado ?? ""); setEObs(e.observacao ?? ""); setEDoc(e.documentoId); setEAsoId(e.asoId ?? ""); setErro("");
    setESel({ [e.exameTipoId]: true });
    setDlgExame(true);
  }
  async function salvarExame() {
    if (eEditId) {
      setSalvando(true); setErro("");
      const res = await fetch(`/api/sst/exames/${eEditId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: eData, resultado: eResultado, observacao: eObs, documentoId: eDoc, asoId: eAsoId || null }) });
      const j = await res.json().catch(() => ({}));
      setSalvando(false);
      if (!res.ok) { setErro(j.error || "Erro"); return; }
      setDlgExame(false); load(); return;
    }
    const exames = Object.entries(eSel).filter(([, v]) => v).map(([exameTipoId]) => ({ exameTipoId, resultado: eResultado || null }));
    if (exames.length === 0) { setErro("Selecione ao menos um exame."); return; }
    setSalvando(true); setErro("");
    const res = await fetch("/api/sst/exames", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ colaboradorId: id, data: eData, asoId: eAsoId || null, documentoId: eDoc, observacao: eObs || null, exames }) });
    const j = await res.json().catch(() => ({}));
    setSalvando(false);
    if (!res.ok) { setErro(j.error || "Erro"); return; }
    setDlgExame(false); load();
  }

  // ── Exclusões ──
  const [excluir, setExcluir] = useState<{ tipo: "entrega" | "aso" | "ficha" | "exame"; id: string } | null>(null);
  const [cautelaAberta, setCautelaAberta] = useState<string | null>(null);
  async function confirmarExclusao() {
    if (!excluir) return;
    setSalvando(true);
    const url = excluir.tipo === "entrega" ? `/api/sst/entregas?id=${excluir.id}` : excluir.tipo === "ficha" ? `/api/sst/entregas/fichas/${excluir.id}` : excluir.tipo === "exame" ? `/api/sst/exames/${excluir.id}` : `/api/sst/asos/${excluir.id}`;
    const r = await fetch(url, { method: "DELETE" }).catch(() => null);
    const j = r && !r.ok ? await r.json().catch(() => ({})) : null;
    setSalvando(false); setExcluir(null); load();
    if (r && !r.ok) alert(j?.error || "Não foi possível excluir.");
  }

  if (loading) return <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  if (!f) return <p className={cn("text-sm text-danger", !embutido && "px-8 py-8")}>Colaborador não encontrado.</p>;
  const vinculo = f.sstFuncoes.find((v) => !v.fim) ?? null;
  const semaforo = f.pendencias.some((p) => p.severidade === "CRITICA" || p.severidade === "ALTA") ? "CRITICO" : f.pendencias.length ? "ATENCAO" : "OK";

  return (
    <div>
      {embutido ? (
        <div className="flex items-center justify-end gap-2 mb-4">{f.afastamento ? <SeloAfastado a={f.afastamento} /> : <Semaforo s={semaforo} />}<Link href={`/sst/colaboradores/${f.id}`} className="text-xs text-info hover:underline">abrir no módulo SST</Link><Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5"><Printer className="w-3.5 h-3.5" /> Ficha</Button></div>
      ) : (
      <PageHeader
        title={f.nome}
        subtitle={[f.cargo, f.setor?.nome, f.matricula ? `matrícula ${f.matricula}` : null, f.dataAdmissao ? `admitido em ${fmtData(f.dataAdmissao)}` : null].filter(Boolean).join(" · ")}
        breadcrumbs={[{ label: "SST", href: "/sst" }, { label: "Colaboradores", href: "/sst/colaboradores" }, { label: f.nome }]}
        action={<div className="flex items-center gap-2">{f.afastamento ? <SeloAfastado a={f.afastamento} /> : <Semaforo s={semaforo} />}<Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5"><Printer className="w-3.5 h-3.5" /> Ficha</Button></div>}
      />
      )}
      <div className={cn(!embutido && "px-8 pb-8")}>
        {/* Função no topo (largura toda); abaixo, uma aba por necessidade (EPIs,
            exames/ASO, treinamentos) com a exigência e os registros empilhados. */}
        <div className="space-y-6">
          {/* Função */}
          <section className="bg-card rounded-xl border border-border">
            <div className="px-4 py-3 border-b border-border bg-muted flex items-center justify-between">
              <h2 className="font-semibold text-sm text-foreground">Função SST</h2>
              <Button size="sm" variant="outline" onClick={() => { setFFuncaoId(vinculo?.funcao.id ?? ""); setFInicio(hojeISO()); setErro(""); setDlgFuncao(true); }}>{vinculo ? "Mudar função" : "Atribuir função"}</Button>
            </div>
            <div className="p-4 text-sm">
              {vinculo ? <>
                <p className="text-foreground font-medium">{vinculo.funcao.nome} <span className="text-xs text-muted-foreground font-normal">desde {fmtData(vinculo.inicio)}</span></p>
                {vinculo.funcao.requisitosExame.length > 0 && <p className="text-xs text-muted-foreground mt-1">Exames exigidos: {vinculo.funcao.requisitosExame.map((r) => `${r.exameTipo.nome} (${r.periodicidadeMeses}m)`).join(", ")}</p>}
              </> : <p className="text-muted-foreground italic">Sem função atribuída — sem função não há requisitos de EPI/exames para cobrar.</p>}
              {f.sstFuncoes.filter((v) => v.fim).length > 0 && (
                <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">Histórico de funções</summary>
                  <ul className="mt-1 space-y-0.5">{f.sstFuncoes.filter((v) => v.fim).map((v) => <li key={v.id}>{v.funcao.nome}: {fmtData(v.inicio)} → {fmtData(v.fim)}</li>)}</ul>
                </details>
              )}
            </div>
          </section>

          {/* Uma aba por necessidade: primeiro o que a função exige, depois as
              entregas e registros, empilhados em largura total. As abas inativas
              ficam só ocultas (hidden print:block) p/ o botão "Ficha" imprimir tudo. */}
          {(() => {
            const nEntregas = f.sstEpiEntregas.length;
            const linkDe = (itens: { id: string }[]) => f.linksPendentes?.find((l) => itens.some((i) => l.entregaIds.includes(i.id))) ?? null;
            const abas: { id: AbaFicha; label: string; icon: React.ReactNode }[] = [
              { id: "epis", label: "EPIs", icon: <HardHat className="w-4 h-4" /> },
              { id: "exames", label: "Exames e ASO", icon: <Stethoscope className="w-4 h-4" /> },
              { id: "treinamentos", label: "Treinamentos", icon: <GraduationCap className="w-4 h-4" /> },
            ];
            return (
              <div className="space-y-6">
                {/* Linha de base via sombra interna (não borda + -mb-px): nada transborda na
                    vertical, então não aparece barra de rolagem. Horizontal só rola (toque/
                    trackpad, sem barra visível) quando as abas não cabem — mobile. */}
                <div className="flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_hsl(var(--border))] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden print:hidden">
                  {abas.map((a) => {
                    const pend = f.pendencias.filter((p) => abaDaPendencia(p.tipo) === a.id);
                    const grave = pend.some((p) => p.severidade === "CRITICA" || p.severidade === "ALTA");
                    return (
                      <button key={a.id} type="button" onClick={() => setAba(a.id)} className={cn("text-sm px-3 py-2 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0", aba === a.id ? "border-info text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
                        {a.icon}{a.label}
                        {/* Conta tudo da aba; vermelho só com pendência real (EPI nunca entregue, CA vencido…) —
                            troca de EPI vencida sozinha é reposição (âmbar). */}
                        {pend.length > 0 && <span className={cn("text-[11px] rounded-full px-1.5 tabular-nums border", grave ? "border-danger/30 bg-danger/10 text-danger" : "border-warning/30 bg-warning/10 text-warning")}>{pend.length} {grave ? (pend.length === 1 ? "pendente" : "pendentes") : (pend.length === 1 ? "aviso" : "avisos")}</span>}
                      </button>
                    );
                  })}
                </div>

                {/* EPIs */}
                <div className={cn("space-y-6", aba !== "epis" && "hidden print:block")}>
                  <Secao>O que a função exige</Secao>
                  <Card icon={<HardHat className="w-4 h-4" />} titulo="EPIs exigidos (NR-06)">
                    {f.episStatus.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground italic">{vinculo ? "A função não exige EPI." : "Sem função — nada a cobrar."}</p> : (
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="text-left px-4 py-1.5 font-semibold">Exigido pela função</th><th className="text-left px-3 py-1.5 font-semibold">Situação</th><th className="text-left px-3 py-1.5 font-semibold">Última entrega</th><th className="text-left px-3 py-1.5 font-semibold">Troca prevista</th><th className="px-3 py-1.5"></th></tr></thead>
                <tbody>
                  {f.episStatus.map((s) => {
                    const v = s.entregaVigente;
                    const vencido = v?.vencimentoUso ? new Date(v.vencimentoUso).getTime() < Date.now() : false;
                    // Mesma janela da pendência "EPI a trocar em breve" (30 dias) — a lista conta como atenção.
                    const diasTroca = v?.vencimentoUso && !vencido ? Math.ceil((new Date(v.vencimentoUso).getTime() - Date.now()) / 86_400_000) : null;
                    const trocaEmBreve = diasTroca != null && diasTroca <= 30;
                    // Descartável: retirada recorrente, sem troca prevista.
                    if (s.epi.descartavel) return (
                      <tr key={s.epi.id} className="border-t border-border/60">
                        <td className="px-4 py-2 text-foreground">{s.epi.nome}{s.epi.ca ? <span className="text-xs text-muted-foreground"> · CA {s.epi.ca}</span> : null}{!s.obrigatorio && <span className="text-xs text-muted-foreground"> (opcional)</span>}</td>
                        <td className="px-3 py-2">{v ? <span className="text-xs font-medium text-success">retirado</span> : <span className="text-xs font-medium text-danger">não entregue</span>}</td>
                        <td className="px-3 py-2 text-muted-foreground">{v ? fmtData(v.data) : "—"}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground italic">consumo frequente</td>
                        <td className="px-3 py-2 text-right"><button onClick={() => abrirEntrega(s.epi.id)} className="text-xs text-info hover:underline">Entregar</button></td>
                      </tr>
                    );
                    return (
                      <tr key={s.epi.id} className="border-t border-border/60">
                        <td className="px-4 py-2 text-foreground">{s.epi.nome}{s.epi.ca ? <span className="text-xs text-muted-foreground"> · CA {s.epi.ca}</span> : null}{!s.obrigatorio && <span className="text-xs text-muted-foreground"> (opcional)</span>}</td>
                        <td className="px-3 py-2">{!v ? <span className="text-xs font-medium text-danger">não entregue</span> : vencido ? <span className="text-xs font-medium text-warning">troca vencida — reentregar</span> : trocaEmBreve ? <span className="text-xs font-medium text-warning">troca em {diasTroca} dia(s)</span> : <span className="text-xs font-medium text-success">em uso</span>}</td>
                        <td className="px-3 py-2 text-muted-foreground">{v ? fmtData(v.data) : "—"}</td>
                        <td className={cn("px-3 py-2", vencido ? "text-warning font-medium" : trocaEmBreve ? "text-warning" : "text-muted-foreground")}>{v?.vencimentoUso ? fmtData(v.vencimentoUso) : "—"}</td>
                        <td className="px-3 py-2 text-right"><button onClick={() => abrirEntrega(s.epi.id)} className="text-xs text-info hover:underline">{v ? "Trocar" : "Entregar"}</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
                    )}
                  </Card>
                  <Secao>Entregas e registros</Secao>
                  <div className="mb-3"><FaixaAdesao c={f} onMudou={load} /></div>
                  <Card icon={<HardHat className="w-4 h-4" />} titulo={`Entregas de EPI${nEntregas ? ` · ${nEntregas}` : ""}`}
                    acao={<Button size="sm" onClick={() => abrirEntrega()} className="gap-1.5 bg-blue-600 hover:bg-blue-700"><Plus className="w-3.5 h-3.5" /> Entrega</Button>}>
              {f.fichaAberta && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 border-b border-border bg-info/5 text-sm">
                  <FileText className="w-4 h-4 text-info shrink-0" />
                  <span className="text-foreground"><b>Ficha de histórico nº {String(f.fichaAberta.numero).padStart(4, "0")}</b> <span className="text-muted-foreground">· aberta desde {fmtData(f.fichaAberta.data)} · {f.fichaAberta._count.itens} linha(s)</span></span>
                  <span className="ml-auto flex items-center gap-3">
                    <button onClick={() => setCautelaAberta(f.fichaAberta!.id)} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><Printer className="w-3.5 h-3.5" /> Imprimir</button>
                    <button onClick={() => setAnexar({ id: f.fichaAberta!.id, numero: f.fichaAberta!.numero, historico: true, fechadaEm: null, linhas: f.fichaAberta!._count.itens })} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><Paperclip className="w-3.5 h-3.5" /> Fechar e anexar papel</button>
                  </span>
                </div>
              )}
              {f.sstEpiEntregas.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground italic">Nenhuma entrega registrada.</p> : (() => {
                // Uma linha por cautela (termo avulso); ficha de histórico, lote e
                // avulsas ficam uma por linha (cada uma tem a própria data).
                type Ent = Ficha["sstEpiEntregas"][number];
                const grupos: { chave: string; data: string; ficha: Ent["ficha"]; itens: Ent[] }[] = [];
                for (const e of f.sstEpiEntregas) {
                  const chave = e.ficha && !e.ficha.historico ? `f:${e.ficha.id}` : `e:${e.id}`;
                  const g = grupos.find((x) => x.chave === chave);
                  if (g) g.itens.push(e); else grupos.push({ chave, data: e.data, ficha: e.ficha, itens: [e] });
                }
                const acoesFicha = (fi: NonNullable<Ent["ficha"]>, termo: string | null, itens: Ent[]) => {
                  const fechada = !!fi.fechadaEm, hist = !!fi.historico;
                  const n = f.sstEpiEntregas.filter((e) => e.ficha?.id === fi.id).length;
                  const alvo = { id: fi.id, numero: fi.numero, historico: hist, fechadaEm: fi.fechadaEm ?? null, linhas: n };
                  const pendentes = itens.filter((i) => !i.documentoId && !i.assinatura).map((i) => i.id);
                  const eletrs = Array.from(new Map(itens.filter((i) => i.assinatura).map((i) => [i.assinatura!.id, i.assinatura!])).values());
                  return [
                    ...eletrs.map((a) => ({ label: "Ver termo assinado", icon: <FileText className="w-4 h-4 mr-2" />, onClick: () => setVerTermo(a.id) })),
                    ...(pendentes.length && (hist || !termo) ? [
                      { label: "Enviar link p/ o celular", icon: <Smartphone className="w-4 h-4 mr-2" />, onClick: () => setLinkPara(pendentes) },
                      { label: "Assinar aqui na tela", icon: <ShieldCheck className="w-4 h-4 mr-2" />, onClick: () => setAssinar(pendentes) },
                    ] : []),
                    { label: hist ? "Imprimir ficha" : "Imprimir cautela", icon: <Printer className="w-4 h-4 mr-2" />, onClick: () => setCautelaAberta(fi.id) },
                    ...(hist && !fechada ? [{ label: "Fechar ficha (papel cheio / fim do mês)", icon: <Lock className="w-4 h-4 mr-2" />, onClick: () => patchFicha(fi.id, { fechar: true }) }] : []),
                    ...(!termo ? [{ label: hist ? (fechada ? "Anexar papel assinado" : "Fechar e anexar papel assinado") : "Anexar termo em papel (escaneado)", icon: <Paperclip className="w-4 h-4 mr-2" />, onClick: () => setAnexar(alvo) }] : []),
                    ...(hist && fechada ? [{ label: "Reabrir ficha", icon: <LockOpen className="w-4 h-4 mr-2" />, onClick: () => patchFicha(fi.id, { reabrir: true }) }] : []),
                    ...(hist && !itens[0].assinatura ? [{ label: "Excluir esta entrega", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setExcluir({ tipo: "entrega", id: itens[0].id }), danger: true, separadorAntes: true }] : []),
                    ...(eletrs.length && !hist ? [] : [{ label: "Desfazer ficha", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setExcluir({ tipo: "ficha", id: fi.id }), danger: true, separadorAntes: !hist }]),
                  ];
                };
                return (
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead className="text-xs text-muted-foreground bg-muted/50"><tr>
                      <th className="text-left px-4 py-1.5 font-semibold">Data</th><th className="text-left px-3 py-1.5 font-semibold">Ficha</th><th className="text-left px-3 py-1.5 font-semibold">EPIs</th><th className="text-left px-3 py-1.5 font-semibold">Termo</th><th className="px-2 py-1.5"></th>
                    </tr></thead>
                    <tbody>
                      {grupos.map((g) => {
                        // Linha assinada na tela tem o próprio PDF (vale mais que o papel da ficha).
                        const eletr = g.itens.find((i) => i.assinatura)?.assinatura ?? null;
                        const termo = (eletr ? g.itens.find((i) => i.assinatura)?.documentoId : null) ?? g.ficha?.documentoId ?? g.itens.find((i) => i.documentoId)?.documentoId ?? null;
                        return (
                          <tr key={g.chave} className="border-t border-border/60 align-top">
                            <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{fmtData(g.data)}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {g.ficha
                                ? <button onClick={() => setCautelaAberta(g.ficha!.id)} className="inline-flex items-center gap-1 text-xs font-medium text-info hover:underline"><FileText className="w-3.5 h-3.5" /> nº {String(g.ficha.numero).padStart(4, "0")}<span className="font-normal text-muted-foreground">· {g.ficha.historico ? "histórico" : "termo"}</span></button>
                                : <span className="text-xs text-muted-foreground/70">{g.itens[0].movimentacaoEstoqueId ? "lote/avulsa · estoque" : "lote/avulsa"}</span>}
                            </td>
                            <td className="px-3 py-2">
                              <ul className="space-y-0.5">
                                {g.itens.map((e) => {
                                  const vencida = e.vencimentoUso ? new Date(e.vencimentoUso).getTime() < Date.now() : false;
                                  return (
                                    <li key={e.id} className="text-sm text-foreground leading-snug">
                                      {e.quantidade > 1 && <span className="tabular-nums text-muted-foreground">{e.quantidade}× </span>}
                                      {e.epi.nome}
                                      {e.tamanho && <span className="ml-1 text-[11px] px-1 rounded border border-border text-muted-foreground">{/^\d/.test(e.tamanho) ? `tam. ${e.tamanho}` : e.tamanho}</span>}
                                      {e.tipo !== "ENTREGA" && <span className={cn("ml-1 text-[11px] px-1 rounded border", e.tipo === "DEVOLUCAO" ? "border-border text-muted-foreground" : "border-warning/30 text-warning bg-warning/5")}>{TIPO_ENTREGA[e.tipo]}</span>}
                                      <span className="text-[11px] text-muted-foreground">{(e.ca || e.epi.ca) ? ` · CA ${e.ca || e.epi.ca}` : ""}{e.vencimentoUso && <> · troca <span className={cn(vencida && "text-warning font-medium")}>{fmtData(e.vencimentoUso)}</span></>}</span>
                                      {e.motivo && <span className="block text-[11px] text-muted-foreground">{e.motivo}</span>}
                                    </li>
                                  );
                                })}
                              </ul>
                            </td>
                            <td className="px-3 py-2">{eletr ? (
                              <span className="inline-flex items-center gap-1.5"><button type="button" onClick={() => setVerTermo(eletr.id)} className="inline-flex items-center gap-1 text-xs text-info hover:underline"><FileText className="w-3 h-3" />assinado</button>
                                <span title={`Assinado eletronicamente${eletr.assinadoEm ? ` em ${new Date(eletr.assinadoEm).toLocaleString("pt-BR")}` : ""} · código ${eletr.codigo}${eletr.seloTitular ? " · selado ICP-Brasil" : ""}`} className="inline-flex items-center gap-0.5 text-[11px] px-1 rounded border border-success/30 text-success bg-success/5"><ShieldCheck className="w-3 h-3" /> eletrônica</span></span>
                            ) : !termo && linkDe(g.itens) ? (
                              <span title={`Link enviado em ${new Date(linkDe(g.itens)!.enviadoEm).toLocaleString("pt-BR")} — vale até ${new Date(linkDe(g.itens)!.validoAte).toLocaleString("pt-BR")}`} className="inline-flex items-center gap-1 text-xs text-info"><Smartphone className="w-3.5 h-3.5" /> link enviado · aguardando</span>
                            ) : !termo && g.ficha?.historico
                              ? (g.ficha.fechadaEm ? <span className="text-xs text-warning">aguardando assinatura</span> : <span className="text-xs text-info">ficha aberta · sem assinatura</span>)
                              : termo ? <DocLink id={termo} label="papel assinado" /> : <span className="text-xs font-medium text-warning">aguardando assinatura</span>}</td>
                            <td className="px-2 py-2 text-right"><AcoesLinha acoes={g.ficha ? acoesFicha(g.ficha, termo, g.itens) : [
                              ...(eletr ? [{ label: "Ver termo assinado", icon: <FileText className="w-4 h-4 mr-2" />, onClick: () => setVerTermo(eletr.id) }] : []),
                              ...(!termo && !eletr ? [
                                { label: "Enviar link p/ o celular", icon: <Smartphone className="w-4 h-4 mr-2" />, onClick: () => setLinkPara(g.itens.map((i) => i.id)) },
                                { label: "Assinar aqui na tela", icon: <ShieldCheck className="w-4 h-4 mr-2" />, onClick: () => setAssinar(g.itens.map((i) => i.id)) },
                              ] : []),
                              ...(eletr ? [] : [{ label: "Excluir entrega", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setExcluir({ tipo: "entrega", id: g.itens[0].id }), danger: true }]),
                            ]} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></div>
                );
              })()}

                  </Card>
                </div>

                {/* Exames */}
                <div className={cn("space-y-6", aba !== "exames" && "hidden print:block")}>
                  <Secao>O que a função exige</Secao>
                  <Card icon={<Stethoscope className="w-4 h-4" />} titulo="Exames exigidos (NR-07)">
            {(() => {
              const asoPend = f.pendencias.filter((p) => p.tipo.startsWith("ASO"));
              const exigidos = vinculo?.funcao.requisitosExame ?? [];
              if (asoPend.length === 0 && exigidos.length === 0) return <p className="px-4 py-3 text-sm text-muted-foreground italic">{vinculo ? "A função não exige exames complementares." : "Sem função — nada a cobrar."}</p>;
              const feitos = f.sstExames;
              return (
                <div>
                  {asoPend.length > 0 && (
                    <div className="px-4 py-2 flex flex-wrap gap-1.5">
                      {asoPend.map((p, i) => <span key={i} className={cn("text-xs px-2 py-0.5 rounded-full border", p.severidade === "CRITICA" ? "border-danger/30 text-danger bg-danger/5" : "border-warning/30 text-warning bg-warning/5")}>{p.titulo}{p.vence ? ` · ${fmtData(p.vence)}` : ""}</span>)}
                    </div>
                  )}
                  {exigidos.length > 0 && (
                    <table className="w-full text-sm">
                      <thead className="text-xs text-muted-foreground"><tr><th className="text-left px-4 py-1.5 font-semibold">Exame exigido pela função</th><th className="text-left px-3 py-1.5 font-semibold">Situação</th><th className="text-left px-3 py-1.5 font-semibold">Último</th><th className="text-left px-3 py-1.5 font-semibold">Próximo</th></tr></thead>
                      <tbody>
                        {/* Em dia no topo, depois vencendo, vencidos e, por fim, nunca realizados. */}
                        {exigidos.map((r) => {
                          const doTipo = feitos.filter((e) => e.exameTipoId === r.exameTipo.id).sort((x, y) => new Date(y.data).getTime() - new Date(x.data).getTime());
                          const ult = doTipo[0] ?? null;
                          const prox = ult ? new Date(new Date(ult.data).setMonth(new Date(ult.data).getMonth() + r.periodicidadeMeses)) : null;
                          const dias = prox ? Math.ceil((prox.getTime() - Date.now()) / 86_400_000) : null;
                          const st = !ult ? { t: "nunca realizado", cls: "text-danger", ordem: 3 } : dias! < 0 ? { t: "vencido", cls: "text-danger", ordem: 2 } : dias! <= 30 ? { t: `vence em ${dias} d`, cls: "text-warning", ordem: 1 } : { t: "em dia", cls: "text-success", ordem: 0 };
                          return { r, ult, prox, dias, st };
                        }).sort((a, b) => a.st.ordem - b.st.ordem).map(({ r, ult, prox, dias, st }) => (
                          <tr key={r.exameTipo.id} className="border-t border-border/60">
                            <td className="px-4 py-1.5 text-foreground">{r.exameTipo.nome} <span className="text-xs text-muted-foreground">· a cada {r.periodicidadeMeses} m</span></td>
                            <td className={cn("px-3 py-1.5 text-xs font-medium", st.cls)}>{st.t}</td>
                            <td className="px-3 py-1.5 text-muted-foreground">{ult ? fmtData(ult.data) : "—"}</td>
                            <td className={cn("px-3 py-1.5", dias !== null && dias < 0 ? "text-danger" : "text-muted-foreground")}>{prox ? fmtData(prox) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })()}
                  </Card>
                  <Secao>Entregas e registros</Secao>
                  <Card icon={<Stethoscope className="w-4 h-4" />} titulo="ASOs e exames realizados"
                    acao={<div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={abrirExame} className="gap-1.5"><Plus className="w-3.5 h-3.5" /> Exame</Button>
                      <Button size="sm" onClick={abrirAso} className="gap-1.5 bg-blue-600 hover:bg-blue-700"><Plus className="w-3.5 h-3.5" /> Lançar ASO</Button>
                    </div>}>
            <p className="px-4 pt-2 text-xs font-semibold text-muted-foreground">ASOs</p>
            {f.sstAsos.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground italic">Nenhum ASO registrado.</p> : (
              <ul className="divide-y divide-border/60 px-4">
                {f.sstAsos.map((a) => {
                  const vencido = a.validade ? new Date(a.validade).getTime() < Date.now() : false;
                  return (
                    <li key={a.id} className="py-2 text-sm">
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-muted-foreground w-20">{fmtData(a.data)}</span>
                        <span className="font-medium text-foreground">{TIPO_ASO[a.tipo] ?? a.tipo}</span>
                        <span className={cn("text-[11px] px-1.5 py-0.5 rounded", RESULTADO_ASO[a.resultado]?.cls)}>{RESULTADO_ASO[a.resultado]?.label ?? a.resultado}</span>
                        <span className={cn("text-xs ml-auto", vencido ? "text-danger font-medium" : "text-muted-foreground")}>{a.validade ? `válido até ${fmtData(a.validade)}` : ""}</span>
                        <DocLink id={a.documentoId} label="ASO" />
                        <AcoesLinha acoes={[
                          { label: "Editar", icon: <Pencil className="w-4 h-4 mr-2" />, onClick: () => editarAso(a) },
                          { label: "Excluir", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setExcluir({ tipo: "aso", id: a.id }), danger: true, separadorAntes: true },
                        ]} />
                      </div>
                      {(a.medico || a.exames.length > 0 || a.restricoes) && (
                        <p className="text-xs text-muted-foreground mt-0.5 pl-[92px]">
                          {a.medico && <>Dr(a). {a.medico}{a.crm ? ` CRM ${a.crm}` : ""} · </>}
                          {a.exames.length > 0 && <>Exames: {a.exames.map((e) => e.exameTipo.nome).join(", ")}</>}
                          {a.restricoes && <> · Restrições: {a.restricoes}</>}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {/* Exames vivem sozinhos: podem vir com o ASO ou depois dele (o médico
                deu apto e pediu exames novos). */}
            <p className="px-4 pt-3 text-xs font-semibold text-muted-foreground border-t border-border/60 mt-1">Exames complementares</p>
            {f.sstExames.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground italic">Nenhum exame registrado.</p> : (
              <ul className="divide-y divide-border/60 px-4 pb-1">
                {f.sstExames.map((e) => (
                  <li key={e.id} className="py-1.5 text-sm flex items-center gap-3">
                    <span className="text-xs text-muted-foreground w-20 shrink-0">{fmtData(e.data)}</span>
                    <span className="flex-1 min-w-0 text-foreground">{e.exameTipo.nome}
                      {e.resultado && <span className="text-xs text-muted-foreground"> · {e.resultado}</span>}
                      <span className="block text-[11px] text-muted-foreground">{e.aso ? `com o ASO ${(TIPO_ASO[e.aso.tipo] ?? e.aso.tipo).toLowerCase()} de ${fmtData(e.aso.data)}` : "avulso (sem ASO)"}{e.observacao ? ` · ${e.observacao}` : ""}</span>
                    </span>
                    <DocLink id={e.documentoId} label="laudo" />
                    <AcoesLinha acoes={[
                      { label: "Editar", icon: <Pencil className="w-4 h-4 mr-2" />, onClick: () => editarExame(e) },
                      { label: "Excluir", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setExcluir({ tipo: "exame", id: e.id }), danger: true, separadorAntes: true },
                    ]} />
                  </li>
                ))}
              </ul>
            )}
                  </Card>
                </div>

                {/* Treinamentos */}
                <div className={cn("space-y-6", aba !== "treinamentos" && "hidden print:block")}>
                  <Secao>O que a função exige</Secao>
                  <Card icon={<GraduationCap className="w-4 h-4" />} titulo="Treinamentos exigidos">
                    {!vinculo || vinculo.funcao.requisitosTreinamento.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground italic">{vinculo ? "A função não exige treinamento." : "Sem função — nada a cobrar."}</p> : (
                      <table className="w-full text-sm">
                        <thead className="text-xs text-muted-foreground"><tr><th className="text-left px-4 py-1.5 font-semibold">Treinamento</th><th className="text-left px-3 py-1.5 font-semibold">Situação</th><th className="text-left px-3 py-1.5 font-semibold">Último</th><th className="text-left px-3 py-1.5 font-semibold">Válido até</th></tr></thead>
                        <tbody>
                          {vinculo.funcao.requisitosTreinamento.map((r) => {
                            const ult = f.sstTreinamentos.find((t) => t.aprovado && t.treinamento.tipoId === r.treinamentoTipo.id);
                            const vencido = ult?.validade ? new Date(ult.validade).getTime() < Date.now() : false;
                            return { r, ult, vencido, ordem: !ult ? 2 : vencido ? 1 : 0 };
                          }).sort((a, b) => a.ordem - b.ordem).map(({ r, ult, vencido }) => (
                            <tr key={r.treinamentoTipo.id} className="border-t border-border/60">
                              <td className="px-4 py-1.5 text-foreground">{r.treinamentoTipo.nome}</td>
                              <td className={cn("px-3 py-1.5 text-xs font-medium", !ult || vencido ? "text-danger" : "text-success")}>{!ult ? "faltando" : vencido ? "vencido" : "em dia"}</td>
                              <td className="px-3 py-1.5 text-muted-foreground">{ult ? fmtData(ult.treinamento.data) : "—"}</td>
                              <td className={cn("px-3 py-1.5", vencido ? "text-danger" : "text-muted-foreground")}>{ult ? (ult.validade ? fmtData(ult.validade) : "não vence") : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </Card>
                  <Secao>Entregas e registros</Secao>
                  <Card icon={<GraduationCap className="w-4 h-4" />} titulo="Treinamentos realizados"
                    acao={<Link href="/sst/treinamentos" className="text-xs text-info hover:underline">nova turma</Link>}>
            {f.sstTreinamentos.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground italic">Nenhum treinamento registrado.</p> : (
              <ul className="divide-y divide-border/60 px-4">
                {f.sstTreinamentos.map((t) => (
                  <li key={t.treinamento.id} className="py-2 text-sm flex items-center gap-3">
                    <span className="text-xs text-muted-foreground w-20">{fmtData(t.treinamento.data)}</span>
                    <span className="text-foreground flex-1">{t.treinamento.tipo.nome}{t.treinamento.tipo.norma ? <span className="text-xs text-muted-foreground"> · {t.treinamento.tipo.norma}</span> : null}{t.treinamento.cargaHoraria ? <span className="text-xs text-muted-foreground"> · {t.treinamento.cargaHoraria}h</span> : null}{!t.aprovado && <span className="text-xs text-danger"> · reprovado</span>}</span>
                    <span className={cn("text-xs", t.validade && new Date(t.validade).getTime() < Date.now() ? "text-danger font-medium" : "text-muted-foreground")}>{t.validade ? `válido até ${fmtData(t.validade)}` : "não vence"}</span>
                    {t.certificadoDocumentoId ? <DocLink id={t.certificadoDocumentoId} label="certificado" />
                      : <Link href={`/sst/treinamentos?turma=${t.treinamento.id}`} title="Abrir a comprovação da turma"><CertificadoBadge s={statusCertificado({ ...t, certificadoSolicitadoEm: t.certificadoSolicitadoEm ?? null }, t.treinamento.tipo.emiteCertificado !== false)} solicitadoEm={t.certificadoSolicitadoEm} /></Link>}
                  </li>
                ))}
              </ul>
            )}
                  </Card>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Dialog função */}
      <Dialog open={dlgFuncao} onOpenChange={setDlgFuncao}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>{vinculo ? "Mudar função SST" : "Atribuir função SST"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Função</Label><SelectMenu value={fFuncaoId} onChange={setFFuncaoId} placeholder="Selecionar…" options={[{ value: "", label: "— Sem função —" }, ...funcoes.filter((x) => x.ativo).map((x) => ({ value: x.id, label: x.nome }))]} /></div>
            <div><Label>Início</Label><DatePicker value={fInicio} onChange={setFInicio} /></div>
            {vinculo && <p className="text-xs text-muted-foreground">Mudar de função encerra o vínculo atual e passa a exigir exame de mudança de risco e os EPIs/exames da nova função.</p>}
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDlgFuncao(false)}>Cancelar</Button><Button onClick={salvarFuncao} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog entrega de EPI */}
      {f && <EntregaEpiDialog open={dlgEpi} onOpenChange={setDlgEpi} epis={epis} colabs={[]} lk={lk} colaboradorFixo={{ id: f.id, nome: f.nome }} epiInicialId={epiInicial} onSaved={load} />}

      {/* Dialog ASO */}
      <Dialog open={dlgAso} onOpenChange={setDlgAso}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader><DialogTitle>{aEditId ? "Editar ASO" : "Lançar ASO"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Tipo</Label><SelectMenu value={aTipo} onChange={setATipo} options={Object.entries(TIPO_ASO).map(([value, label]) => ({ value, label }))} /></div>
              <div><Label>Data do exame</Label><DatePicker value={aData} onChange={setAData} /></div>
              <div><Label>Válido até</Label><DatePicker value={aValidade} onChange={setAValidade} /><p className="text-[11px] text-muted-foreground mt-0.5">Vazio: calcula pela periodicidade da função (ou 12 meses).</p></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Resultado</Label><SelectMenu value={aResultado} onChange={setAResultado} options={Object.entries(RESULTADO_ASO).map(([value, v]) => ({ value, label: v.label }))} /></div>
              <div><Label>Médico</Label><MedicoSelect value={aMedicoId} onChange={(m) => { setAMedicoId(m?.id ?? ""); setAMedico(m?.nome ?? ""); setACrm(m ? crmCompleto(m) : ""); }} /></div>
              <div><Label>CRM</Label><Input value={aCrm} readOnly={!!aMedicoId} onChange={(e) => setACrm(e.target.value)} className={cn(aMedicoId && "bg-muted text-muted-foreground")} placeholder="preenchido pelo médico" /></div>
            </div>
            {aResultado === "APTO_RESTRICOES" && <div><Label>Restrições</Label><Input value={aRestricoes} onChange={(e) => setARestricoes(e.target.value)} /></div>}
            {exameTipos.length > 0 && (
              <div><Label>Exames complementares realizados</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                  {exameTipos.map((t) => (
                    <label key={t.id} className={cn("inline-flex items-center gap-1.5 text-sm px-2.5 py-1 rounded-lg border cursor-pointer", aExames[t.id] ? "border-info bg-info/10 text-info" : "border-border text-foreground")}>
                      <input type="checkbox" className="rounded" checked={!!aExames[t.id]} onChange={(e) => setAExames({ ...aExames, [t.id]: e.target.checked })} />{t.nome}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div><Label>ASO digitalizado (confidencial)</Label><UploadAnexo tipo="aso" titulo={`ASO ${TIPO_ASO[aTipo]} — ${f.nome}`} colaboradorId={id} validade={aValidade || null} value={aDoc} onChange={setADoc} /></div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDlgAso(false)}>Cancelar</Button><Button onClick={salvarAso} disabled={salvando}>{salvando ? "Salvando…" : aEditId ? "Salvar" : "Lançar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog exame avulso */}
      <Dialog open={dlgExame} onOpenChange={setDlgExame}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{eEditId ? "Editar exame" : "Lançar exame"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {eEditId ? (
              <div><Label>Exame</Label><p className="text-sm font-medium text-foreground mt-1">{exameTipos.find((t) => eSel[t.id])?.nome ?? f?.sstExames.find((x) => x.id === eEditId)?.exameTipo.nome}</p></div>
            ) : <>
            <p className="text-xs text-muted-foreground">Exames feitos fora do ASO — por exemplo, pedidos pelo médico depois de um ASO apto. Contam para a periodicidade exigida pela função.</p>
            <div><Label>Exames realizados</Label>
              <div className="flex flex-wrap gap-2 mt-1">
                {exameTipos.filter((t) => t.ativo !== false).map((t) => (
                  <label key={t.id} className={cn("inline-flex items-center gap-1.5 text-sm px-2.5 py-1 rounded-lg border cursor-pointer", eSel[t.id] ? "border-info bg-info/10 text-info" : "border-border text-foreground")}>
                    <input type="checkbox" className="rounded" checked={!!eSel[t.id]} onChange={(ev) => setESel({ ...eSel, [t.id]: ev.target.checked })} />{t.nome}
                  </label>
                ))}
              </div>
            </div>
            </>}
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Data do exame</Label><DatePicker value={eData} onChange={setEData} /></div>
              <div><Label>Referente ao ASO (opcional)</Label>
                <SelectMenu value={eAsoId} onChange={setEAsoId} options={[{ value: "", label: "— Sem ASO (avulso) —" }, ...(f?.sstAsos ?? []).map((a) => ({ value: a.id, label: `${TIPO_ASO[a.tipo] ?? a.tipo} · ${fmtData(a.data)}` }))]} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Resultado</Label><Input value={eResultado} onChange={(ev) => setEResultado(ev.target.value)} placeholder="Ex.: normal, alterado…" /></div>
              <div><Label>Observação</Label><Input value={eObs} onChange={(ev) => setEObs(ev.target.value)} placeholder="Opcional" /></div>
            </div>
            <div><Label>Laudo (confidencial)</Label>{f && <UploadAnexo tipo="exame" titulo={`Exame — ${f.nome}`} colaboradorId={id} value={eDoc} onChange={setEDoc} />}</div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDlgExame(false)}>Cancelar</Button><Button onClick={salvarExame} disabled={salvando}>{salvando ? "Salvando…" : eEditId ? "Salvar" : "Lançar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Popup da cautela (imprime na mesma aba) */}
      <CautelaEpiDialog fichaId={cautelaAberta} onClose={() => { setCautelaAberta(null); load(); }} />
      <TermoAssinadoDialog assinaturaId={verTermo} onClose={() => setVerTermo(null)} />
      <EnviarLinkAssinaturaDialog alvo={linkPara ? { entregaIds: linkPara, nome: f.nome, colaboradorId: f.id } : null} onClose={() => { setLinkPara(null); load(); }} />
      <AssinaturaEpiDialog entregaIds={assinar} onClose={() => { setAssinar(null); load(); }} onAssinado={() => load()} />
      <Dialog open={!!anexar} onOpenChange={(o) => !o && setAnexar(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{anexar?.historico ? (anexar.fechadaEm ? "Anexar papel assinado" : "Fechar ficha de histórico") : "Anexar termo assinado"} — nº {anexar ? String(anexar.numero).padStart(4, "0") : ""}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{anexar?.historico
            ? <>Confira antes: o papel deve ter as {anexar.linhas} linha(s) lançadas no sistema, cada uma assinada. Anexe o escaneado (vai para o GED){anexar.fechadaEm ? "." : " — a próxima entrega abre uma ficha nova."}</>
            : "Anexe o termo assinado pelo colaborador (PDF/foto). Vai para o GED (SST — Termo de EPI) e fica ligado a cada item da cautela."}</p>
          {anexar && <UploadAnexo tipo="termo-epi" titulo={`${anexar.historico ? "Ficha" : "Termo"} de EPI nº ${String(anexar.numero).padStart(4, "0")} — ${f.nome}`} colaboradorId={f.id} value={null} onChange={(d) => { if (d) patchFicha(anexar.id, { documentoId: d }); }} label={anexar.historico && !anexar.fechadaEm ? "Enviar papel assinado (PDF/foto) e fechar" : "Enviar assinado (PDF/foto)"} />}
          <DialogFooter className="items-center">
            {anexar?.historico && !anexar.fechadaEm && <button type="button" onClick={() => patchFicha(anexar.id, { fechar: true })} className="mr-auto text-xs text-muted-foreground hover:text-foreground hover:underline" title="O papel encheu mas ainda não foi escaneado — anexe depois">Só fechar (anexo depois)</button>}
            <Button variant="outline" onClick={() => setAnexar(null)}>Cancelar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!excluir} onOpenChange={(o) => !o && setExcluir(null)} title={excluir?.tipo === "entrega" ? "Excluir entrega de EPI?" : excluir?.tipo === "ficha" ? "Desfazer ficha?" : excluir?.tipo === "exame" ? "Excluir exame?" : "Excluir ASO?"} description={excluir?.tipo === "aso" ? "O registro vai para a lixeira. Os exames lançados com ele continuam registrados." : excluir?.tipo === "exame"  ? "O registro vai para a lixeira." : excluir?.tipo === "ficha" ? "Todas as entregas da ficha são excluídas e as saídas de estoque estornadas. Vai para a lixeira." : "A saída de estoque (se houve) é estornada. O registro vai para a lixeira."} onConfirm={confirmarExclusao} loading={salvando} confirmLabel="Excluir" />
    </div>
  );
}
