"use client";

// Treinamentos obrigatórios (NR-10/12/35/33/11, CIPA, brigada): tipos, turmas
// com participantes e certificados, e reciclagens a vencer.
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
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
import { Loader2, Plus, Pencil, Trash2, GraduationCap, FileCheck2, Printer, Send } from "lucide-react";
import TurmaTreinamentoDialog, { CertificadoBadge, statusCertificado } from "@/components/sst/TurmaTreinamentoDialog";
import InstrutorSelect from "@/components/sst/InstrutorSelect";
import QuemFaltaTreinamento from "@/components/sst/QuemFaltaTreinamento";
import { SeveridadeBadge, UploadAnexo, DocLink, fmtData, hojeISO, type Pendencia, AcoesLinha, participaSst } from "@/components/sst/comum";

type Tipo = { id: string; nome: string; norma: string | null; cargaHoraria: number | null; validadeMeses: number | null; emiteCertificado: boolean; ativo: boolean; _count: { requisitos: number; turmas: number } };
type Turma = { id: string; data: string; instrutorId: string | null; instrutor: string | null; entidade: string | null; cargaHoraria: number | null; observacoes: string | null; listaPresencaDocumentoId: string | null; tipo: { id: string; nome: string; norma: string | null; validadeMeses: number | null; emiteCertificado: boolean }; participantes: { colaboradorId: string; validade: string | null; aprovado: boolean; certificadoDocumentoId: string | null; certificadoSolicitadoEm: string | null; certificadoSolicitadoPor: string | null; colaborador: { id: string; nome: string; ativo: boolean } }[] };
const LISTA_PRESENCA_DIAS = 3;
const hojeMeia = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
/** Turma já realizada sem a lista assinada (cobrada após alguns dias). */
const listaPendente = (u: Turma) => !u.listaPresencaDocumentoId && (hojeMeia().getTime() - new Date(u.data).getTime()) / 86_400_000 >= LISTA_PRESENCA_DIAS;
type Colab = { id: string; nome: string; ativo: boolean; afastamento?: unknown | null; funcao: { id?: string; nome: string } | null; pendencias: Pendencia[] };
const TIPOS_TREIN = ["TREINAMENTO_FALTANDO", "TREINAMENTO_VENCIDO", "TREINAMENTO_VENCE_EM_BREVE"];

export default function SstTreinamentosPage() {
  // useSearchParams exige Suspense numa rota estática.
  return <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}><Treinamentos /></Suspense>;
}

function Treinamentos() {
  useTabTitle("SST — Treinamentos");
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [colabs, setColabs] = useState<Colab[]>([]);
  const [loading, setLoading] = useState(true);
  const searchParams = useSearchParams();
  const router = useRouter();
  const [aba, setAba] = useState<"turmas" | "porTipo" | "pendencias" | "certificados" | "tipos">(() => {
    const a = searchParams.get("aba");
    return a === "certificados" ? "certificados" : a === "por-treinamento" ? "porTipo" : "turmas";
  });
  // "Criar turma" a partir da aba Por treinamento: participantes escolhidos lá
  // (no lugar da pré-seleção automática de quem tem pendência).
  const preSelRef = useRef<string[] | null>(null);
  // Detalhe da turma (comprovação): ?turma=<id> abre direto (links do painel/pendências).
  const [turmaAberta, setTurmaAberta] = useState<string | null>(() => searchParams.get("turma"));
  // Um pop-up por turma, com abas: certificados · lista de presença · dados (edição).
  const [abaTurma, setAbaTurma] = useState<"certificados" | "lista" | "dados">("certificados");
  function abrirComprovacao(id: string | null, abaInicial: "certificados" | "lista" | "dados" = "certificados") {
    setTurmaAberta(id);
    if (id) { setAbaTurma(abaInicial); const u = turmas.find((x) => x.id === id); if (u) popularForm(u); }
    const p = new URLSearchParams(searchParams.toString());
    if (id) p.set("turma", id); else p.delete("turma");
    router.replace(`/sst/treinamentos${p.size ? `?${p}` : ""}`, { scroll: false });
  }
  async function load() {
    const [t, u, c] = await Promise.all([fetch("/api/sst/treinamentos-tipos").then((r) => r.json()), fetch("/api/sst/treinamentos").then((r) => r.json()), fetch("/api/sst/colaboradores").then((r) => r.json())]);
    setTipos(t.data ?? []); setTurmas(u.data ?? []); setColabs(c.data ?? []); setLoading(false);
  }
  useEffect(() => { load(); }, []);
  const pendencias = useMemo(() => colabs.filter(participaSst).flatMap((c) => c.pendencias.filter((p) => TIPOS_TREIN.includes(p.tipo)).map((p) => ({ ...p, colaboradorNome: c.nome, funcao: c.funcao?.nome }))), [colabs]);

  // Certificados a solicitar / aguardando (participantes aprovados e ativos de turmas já realizadas).
  const certPendentes = useMemo(() => turmas
    .filter((u) => u.tipo.emiteCertificado && new Date(u.data) <= new Date())
    .flatMap((u) => u.participantes.filter((p) => p.colaborador.ativo).map((p) => ({ u, p, s: statusCertificado(p, true) })))
    .filter((x) => x.s === "A_SOLICITAR" || x.s === "SOLICITADO")
    .sort((a, b) => (a.s === b.s ? a.u.data.localeCompare(b.u.data) : a.s === "A_SOLICITAR" ? -1 : 1)), [turmas]);
  const listasPendentes = useMemo(() => turmas.filter((u) => u.participantes.length > 0 && listaPendente(u)), [turmas]);
  const [selCert, setSelCert] = useState<Set<string>>(new Set());
  const [marcando, setMarcando] = useState(false);
  async function marcarSolicitados() {
    const porTurma = new Map<string, string[]>();
    for (const k of Array.from(selCert)) { const [tid, cid] = k.split("|"); porTurma.set(tid, [...(porTurma.get(tid) ?? []), cid]); }
    setMarcando(true);
    for (const [tid, ids] of Array.from(porTurma)) {
      await fetch(`/api/sst/treinamentos/${tid}/participantes`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "solicitar", colaboradorIds: ids }) }).catch(() => {});
    }
    setMarcando(false); setSelCert(new Set()); load();
  }

  // tipo
  const [dlgTipo, setDlgTipo] = useState(false); const [editId, setEditId] = useState<string | null>(null);
  const [tNome, setTNome] = useState(""); const [tNorma, setTNorma] = useState(""); const [tCarga, setTCarga] = useState(""); const [tVal, setTVal] = useState(""); const [tEmite, setTEmite] = useState(true);
  const [saving, setSaving] = useState(false); const [erro, setErro] = useState("");
  function abrirTipo(t?: Tipo) { setEditId(t?.id ?? null); setTNome(t?.nome ?? ""); setTNorma(t?.norma ?? ""); setTCarga(t?.cargaHoraria ? String(t.cargaHoraria) : ""); setTVal(t?.validadeMeses ? String(t.validadeMeses) : ""); setTEmite(t?.emiteCertificado ?? true); setErro(""); setDlgTipo(true); }
  async function salvarTipo() {
    if (!tNome.trim()) { setErro("Informe o nome."); return; }
    setSaving(true); setErro("");
    const res = await fetch(editId ? `/api/sst/treinamentos-tipos/${editId}` : "/api/sst/treinamentos-tipos", { method: editId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome: tNome, norma: tNorma || null, cargaHoraria: tCarga || null, validadeMeses: tVal || null, emiteCertificado: tEmite }) });
    const j = await res.json().catch(() => ({})); setSaving(false);
    if (!res.ok) { setErro(j.error || "Erro"); return; }
    setDlgTipo(false); load();
  }
  const [delTipo, setDelTipo] = useState<Tipo | null>(null);
  async function excluirTipo() { if (!delTipo) return; setSaving(true); const res = await fetch(`/api/sst/treinamentos-tipos/${delTipo.id}`, { method: "DELETE" }); const j = await res.json().catch(() => ({})); setSaving(false); if (!res.ok) alert(j.error || "Erro"); setDelTipo(null); load(); }

  // turma
  const [dlgTurma, setDlgTurma] = useState(false);
  const [uEditId, setUEditId] = useState<string | null>(null); const [uInstrutorId, setUInstrutorId] = useState("");
  const [uTipo, setUTipo] = useState(""); const [uData, setUData] = useState(hojeISO()); const [uInstrutor, setUInstrutor] = useState(""); const [uEntidade, setUEntidade] = useState(""); const [uCarga, setUCarga] = useState(""); const [uLista, setULista] = useState<string | null>(null); const [uObs, setUObs] = useState(""); const [uSel, setUSel] = useState<Record<string, boolean>>({}); const [uBusca, setUBusca] = useState("");
  function abrirTurma(tipoId = "") { setUEditId(null); setUInstrutorId(""); setUTipo(tipoId); setUData(hojeISO()); setUInstrutor(""); setUEntidade(""); setUCarga(""); setULista(null); setUObs(""); setUSel({}); setUBusca(""); setErro(""); setDlgTurma(true); }
  // Formulário de dados da turma: o mesmo da "Nova turma", aqui dentro do pop-up (aba Dados).
  function popularForm(u: Turma) {
    setUEditId(u.id); setUTipo(u.tipo.id); setUData(u.data.slice(0, 10)); setUInstrutorId(u.instrutorId ?? ""); setUInstrutor(u.instrutor ?? ""); setUEntidade(u.entidade ?? "");
    setUCarga(u.cargaHoraria ? String(u.cargaHoraria) : ""); setULista(u.listaPresencaDocumentoId); setUObs(u.observacoes ?? ""); setUBusca(""); setErro(""); setOkTurma("");
    setUSel(Object.fromEntries(u.participantes.map((p) => [p.colaboradorId, true])));
  }
  const editarTurma = (u: Turma) => abrirComprovacao(u.id, "dados");
  // Link direto (?turma=) chega antes da lista: popula o formulário quando ela carrega.
  useEffect(() => {
    if (!turmaAberta || uEditId === turmaAberta) return;
    const u = turmas.find((x) => x.id === turmaAberta);
    if (u) popularForm(u);
  }, [turmaAberta, turmas]); // eslint-disable-line react-hooks/exhaustive-deps
  const [okTurma, setOkTurma] = useState("");
  const tipoSel = tipos.find((t) => t.id === uTipo);
  // pré-seleciona quem tem pendência desse tipo
  useEffect(() => { if (!dlgTurma || !uTipo || uEditId) return; if (preSelRef.current) { const pre = preSelRef.current; preSelRef.current = null; setUSel(Object.fromEntries(pre.map((i) => [i, true]))); return; } const ids = pendencias.filter((p) => p.referenciaId === uTipo).map((p) => p.colaboradorId!); setUSel(Object.fromEntries(ids.map((i) => [i, true]))); }, [uTipo, dlgTurma]); // eslint-disable-line
  async function salvarTurma() {
    const ids = Object.entries(uSel).filter(([, v]) => v).map(([k]) => k);
    if (!uTipo || ids.length === 0) { setErro("Escolha o tipo e ao menos um participante."); return; }
    setSaving(true); setErro("");
    // Na edição a lista assinada é gravada pela aba Lista de presença — não sobrescreve aqui.
    const base = { tipoId: uTipo, data: uData, instrutorId: uInstrutorId || null, instrutor: uInstrutor || null, entidade: uEntidade || null, cargaHoraria: uCarga || null, ...(uEditId ? {} : { listaPresencaDocumentoId: uLista }), observacoes: uObs || null };
    const res = uEditId
      ? await fetch(`/api/sst/treinamentos?id=${uEditId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...base, participantes: ids }) })
      : await fetch("/api/sst/treinamentos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...base, participantes: ids.map((colaboradorId) => ({ colaboradorId })) }) });
    const j = await res.json().catch(() => ({})); setSaving(false);
    if (!res.ok) { setErro(j.error || "Erro"); return; }
    if (uEditId) { setOkTurma("Turma salva."); setTurmaVersao((v) => v + 1); } else setDlgTurma(false);
    load();
  }
  const [turmaVersao, setTurmaVersao] = useState(0);
  const [delTurma, setDelTurma] = useState<Turma | null>(null);
  async function excluirTurma() { if (!delTurma) return; setSaving(true); await fetch(`/api/sst/treinamentos?id=${delTurma.id}`, { method: "DELETE" }); setSaving(false); setDelTurma(null); load(); }

  const formTurma = (
    <>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2"><Label>Treinamento</Label><SelectMenu value={uTipo} onChange={setUTipo} placeholder="Selecionar…" options={tipos.filter((t) => t.ativo).map((t) => ({ value: t.id, label: t.norma ? `${t.nome} (${t.norma})` : t.nome }))} /></div>
              <div><Label>Data</Label><DatePicker value={uData} onChange={setUData} /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Instrutor</Label><InstrutorSelect value={uInstrutorId} colaboradores={colabs.filter(participaSst)}
                onChange={(i) => { setUInstrutorId(i?.id ?? ""); setUInstrutor(i?.nome ?? ""); setUEntidade(i?.entidade ?? ""); }} /></div>
              <div><Label>Entidade</Label><Input value={uEntidade} onChange={(e) => setUEntidade(e.target.value)} placeholder="preenchida pelo instrutor" autoComplete="off" /></div>
              <div><Label>Carga (h)</Label><Input type="number" autoComplete="off" value={uCarga} onChange={(e) => setUCarga(e.target.value)} placeholder={tipoSel?.cargaHoraria ? String(tipoSel.cargaHoraria) : ""} /></div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1"><Label>Participantes ({Object.values(uSel).filter(Boolean).length})</Label><input value={uBusca} onChange={(e) => setUBusca(e.target.value)} placeholder="filtrar…" className="text-xs border border-border rounded px-2 py-1 bg-card" /></div>
              <div className="max-h-80 overflow-y-auto border border-border rounded-lg divide-y divide-border/60">
                {colabs.filter((c) => participaSst(c) && (!uBusca || c.nome.toLowerCase().includes(uBusca.toLowerCase()))).map((c) => (
                  <label key={c.id} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-muted/40">
                    <input type="checkbox" className="rounded" checked={!!uSel[c.id]} onChange={(e) => setUSel({ ...uSel, [c.id]: e.target.checked })} />
                    <span className="flex-1 text-foreground">{c.nome}</span><span className="text-xs text-muted-foreground">{c.funcao?.nome ?? "sem função"}</span>
                  </label>
                ))}
              </div>
              {tipoSel?.validadeMeses && <p className="text-[11px] text-muted-foreground mt-1">Validade de cada participante: data + {tipoSel.validadeMeses} meses.</p>}
            </div>
            <div><Label>Conteúdo programático <span className="text-muted-foreground font-normal text-xs">(sai na lista de presença)</span></Label><Input value={uObs} onChange={(e) => setUObs(e.target.value)} placeholder="Ex.: riscos em altura, uso do cinto, ancoragem, resgate" autoComplete="off" /></div>
    </>
  );

  return (
    <div>
      <PageHeader title="Treinamentos" subtitle="Treinamentos obrigatórios por função — turmas, certificados e reciclagens" breadcrumbs={[{ label: "SST", href: "/sst" }, { label: "Treinamentos" }]}
        action={<div className="flex gap-2"><Button variant="outline" onClick={() => abrirTipo()} className="gap-1.5"><Plus className="w-4 h-4" /> Tipo</Button><Button onClick={() => abrirTurma()} className="bg-blue-600 hover:bg-blue-700 gap-1.5"><GraduationCap className="w-4 h-4" /> Nova turma</Button></div>} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex rounded-lg border border-border overflow-hidden text-sm w-fit">
          {([["turmas", `Turmas (${turmas.length})`], ["porTipo", "Por treinamento"], ["pendencias", `Pendentes / a vencer (${pendencias.length})`], ["certificados", `Certificados e listas (${certPendentes.length + listasPendentes.length})`], ["tipos", `Tipos (${tipos.length})`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setAba(k)} className={cn("px-3 py-1.5", aba === k ? "bg-info/10 text-info font-medium" : "text-muted-foreground hover:bg-muted")}>{l}</button>
          ))}
        </div>
        {loading ? <div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : aba === "turmas" ? (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            {turmas.length === 0 ? <p className="px-4 py-8 text-sm text-muted-foreground text-center">Nenhuma turma registrada.</p> : (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr>
                  <th className="text-left px-4 py-2 font-semibold">Data</th><th className="text-left px-3 py-2 font-semibold">Treinamento</th><th className="text-left px-3 py-2 font-semibold">Norma</th>
                  <th className="text-right px-3 py-2 font-semibold">Carga</th><th className="text-left px-3 py-2 font-semibold">Instrutor</th><th className="text-right px-3 py-2 font-semibold">Participantes</th>
                  <th className="text-left px-3 py-2 font-semibold">Lista de presença</th><th className="text-left px-3 py-2 font-semibold">Certificados</th><th className="px-3 py-2"></th>
                </tr></thead>
                <tbody>{turmas.map((u) => (
                  <tr key={u.id} className="border-t border-border/60 cursor-pointer hover:bg-muted/40" onClick={(e) => {
                    // Menus (⋯) abrem em portal: o clique sobe pelo React até a linha sem
                    // estar dentro dela no DOM — só clique DENTRO da linha abre a comprovação.
                    if (!e.currentTarget.contains(e.target as Node) || (e.target as HTMLElement).closest("button, a")) return;
                    abrirComprovacao(u.id);
                  }}>
                    <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{fmtData(u.data)}</td>
                    <td className="px-3 py-2 text-foreground font-medium">{u.tipo.nome}</td>
                    <td className="px-3 py-2 text-muted-foreground">{u.tipo.norma ?? "—"}</td>
                    <td className="px-3 py-2 text-right text-muted-foreground tabular-nums">{u.cargaHoraria ? `${u.cargaHoraria}h` : "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{u.instrutor ? <>{u.instrutor}{u.entidade && <span className="block text-[11px]">{u.entidade}</span>}</> : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium" title={u.participantes.map((p) => p.colaborador.nome).join("\n")}>{u.participantes.length}</td>
                    <td className="px-3 py-2">{u.listaPresencaDocumentoId ? <DocLink id={u.listaPresencaDocumentoId} label="assinada" /> : listaPendente(u) ? <span className="text-xs text-warning">pendente</span> : <span className="text-xs text-muted-foreground/60">—</span>}</td>
                    <td className="px-3 py-2 text-xs">{(() => {
                      if (!u.tipo.emiteCertificado) return <span className="text-muted-foreground/60">não emite</span>;
                      const st = u.participantes.map((p) => statusCertificado(p, true)).filter((x) => x !== "NAO_SE_APLICA");
                      const em = st.filter((x) => x === "EMITIDO").length, sol = st.filter((x) => x === "SOLICITADO").length, aSol = st.filter((x) => x === "A_SOLICITAR").length;
                      return <span className="whitespace-nowrap"><span className={em === st.length && st.length ? "text-success font-medium" : "text-foreground"}>{em}/{st.length}</span>{sol > 0 && <span className="text-info"> · {sol} aguardando</span>}{aSol > 0 && <span className="text-warning"> · {aSol} a solicitar</span>}</span>;
                    })()}</td>
                    <td className="px-3 py-2 text-right"><AcoesLinha acoes={[
                      { label: "Certificados e lista", icon: <FileCheck2 className="w-4 h-4 mr-2" />, onClick: () => abrirComprovacao(u.id) },
                      { label: "Imprimir lista de presença", icon: <Printer className="w-4 h-4 mr-2" />, href: `/sst/treinamentos/${u.id}/lista` },
                      { label: "Editar", icon: <Pencil className="w-4 h-4 mr-2" />, onClick: () => editarTurma(u), separadorAntes: true },
                      { label: "Excluir", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setDelTurma(u), danger: true, separadorAntes: true },
                    ]} /></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        ) : aba === "porTipo" ? (
          <QuemFaltaTreinamento tipos={tipos} turmas={turmas} colabs={colabs}
            onCriarTurma={(tipoId, ids) => { preSelRef.current = ids; abrirTurma(tipoId); }} />
        ) : aba === "pendencias" ? (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            {pendencias.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground italic">Nenhum treinamento pendente ou vencendo.</p> : (
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2 font-semibold">Colaborador</th><th className="text-left px-3 py-2 font-semibold">Função</th><th className="text-left px-3 py-2 font-semibold">Pendência</th><th className="text-left px-3 py-2 font-semibold">Severidade</th><th className="text-left px-3 py-2 font-semibold">Vence</th><th className="px-3 py-2"></th></tr></thead>
                <tbody>{pendencias.map((p, i) => (
                  <tr key={i} className="border-t border-border/60">
                    <td className="px-4 py-2"><Link href={p.link} className="text-foreground hover:text-info">{p.colaboradorNome}</Link></td>
                    <td className="px-3 py-2 text-muted-foreground">{p.funcao ?? "—"}</td>
                    <td className="px-3 py-2 text-foreground">{p.titulo}</td>
                    <td className="px-3 py-2"><SeveridadeBadge s={p.severidade} /></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{p.vence ? fmtData(p.vence) : "—"}</td>
                    <td className="px-3 py-2 text-right"><button onClick={() => abrirTurma(p.referenciaId)} className="text-xs text-info hover:underline">abrir turma</button></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        ) : aba === "certificados" ? (
          <div className="space-y-4">
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-border">
                <h3 className="text-sm font-semibold text-foreground flex-1">Certificados pendentes <span className="font-normal text-muted-foreground">— treinamento feito, certificado ainda não arquivado</span></h3>
                <Button size="sm" className="gap-1.5" disabled={marcando || selCert.size === 0} onClick={marcarSolicitados}><Send className="w-3.5 h-3.5" /> {marcando ? "Marcando…" : `Marcar ${selCert.size || ""} como solicitado(s)`}</Button>
              </div>
              {certPendentes.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground italic">Nenhum certificado pendente.</p> : (
                <table className="w-full text-sm">
                  <thead className="bg-muted text-xs text-muted-foreground"><tr>
                    <th className="w-8 px-4 py-2 text-left"><input type="checkbox" className="rounded" checked={certPendentes.filter((x) => x.s === "A_SOLICITAR").length > 0 && certPendentes.filter((x) => x.s === "A_SOLICITAR").every((x) => selCert.has(`${x.u.id}|${x.p.colaboradorId}`))}
                      onChange={(e) => setSelCert(e.target.checked ? new Set(certPendentes.filter((x) => x.s === "A_SOLICITAR").map((x) => `${x.u.id}|${x.p.colaboradorId}`)) : new Set())} title="Marcar todos a solicitar" /></th>
                    <th className="text-left px-3 py-2 font-semibold">Colaborador</th><th className="text-left px-3 py-2 font-semibold">Treinamento</th><th className="text-left px-3 py-2 font-semibold">Data</th>
                    <th className="text-left px-3 py-2 font-semibold">Situação</th><th className="text-left px-3 py-2 font-semibold">Solicitado</th><th className="px-3 py-2"></th>
                  </tr></thead>
                  <tbody>{certPendentes.map(({ u, p, s: st }) => {
                    const k = `${u.id}|${p.colaboradorId}`;
                    return (
                      <tr key={k} className="border-t border-border/60">
                        <td className="px-4 py-2">{st === "A_SOLICITAR" && <input type="checkbox" className="rounded" checked={selCert.has(k)} onChange={(e) => { const n = new Set(selCert); if (e.target.checked) n.add(k); else n.delete(k); setSelCert(n); }} />}</td>
                        <td className="px-3 py-2"><Link href={`/sst/colaboradores/${p.colaboradorId}`} className="text-foreground hover:text-info">{p.colaborador.nome}</Link></td>
                        <td className="px-3 py-2 text-foreground">{u.tipo.nome}</td>
                        <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{fmtData(u.data)}</td>
                        <td className="px-3 py-2"><CertificadoBadge s={st} solicitadoEm={p.certificadoSolicitadoEm} /></td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{p.certificadoSolicitadoEm ? `${fmtData(p.certificadoSolicitadoEm)}${p.certificadoSolicitadoPor ? ` · ${p.certificadoSolicitadoPor}` : ""}` : "—"}</td>
                        <td className="px-3 py-2 text-right"><button onClick={() => abrirComprovacao(u.id)} className="text-xs text-info hover:underline">anexar certificado</button></td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              )}
            </div>
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <h3 className="text-sm font-semibold text-foreground px-4 py-2.5 border-b border-border">Listas de presença assinadas não anexadas <span className="font-normal text-muted-foreground">— cobradas {LISTA_PRESENCA_DIAS} dias após a turma</span></h3>
              {listasPendentes.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground italic">Todas as listas estão anexadas.</p> : (
                <table className="w-full text-sm">
                  <tbody>{listasPendentes.map((u) => (
                    <tr key={u.id} className="border-t border-border/60 first:border-t-0">
                      <td className="px-4 py-2 text-muted-foreground whitespace-nowrap w-28">{fmtData(u.data)}</td>
                      <td className="px-3 py-2 text-foreground">{u.tipo.nome}</td>
                      <td className="px-3 py-2 text-muted-foreground">{u.participantes.length} participante(s)</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Link href={`/sst/treinamentos/${u.id}/lista`} target="_blank" className="text-xs text-info hover:underline mr-4">imprimir</Link>
                        <button onClick={() => abrirComprovacao(u.id)} className="text-xs text-info hover:underline">anexar assinada</button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="text-left px-4 py-2 font-semibold">Treinamento</th><th className="text-left px-3 py-2 font-semibold">Norma</th><th className="text-right px-3 py-2 font-semibold">Carga</th><th className="text-right px-3 py-2 font-semibold">Validade</th><th className="text-right px-3 py-2 font-semibold">Funções</th><th className="text-right px-3 py-2 font-semibold">Turmas</th><th className="px-3 py-2"></th></tr></thead>
              <tbody>
                {tipos.map((t) => (
                  <tr key={t.id} className={cn("border-t border-border/60", !t.ativo && "opacity-50")}>
                    <td className="px-4 py-2 text-foreground">{t.nome}</td><td className="px-3 py-2 text-muted-foreground">{t.norma ?? "—"}</td>
                    <td className="px-3 py-2 text-right text-muted-foreground">{t.cargaHoraria ? `${t.cargaHoraria}h` : "—"}</td><td className="px-3 py-2 text-right text-muted-foreground">{t.validadeMeses ? `${t.validadeMeses} m` : "não vence"}{!t.emiteCertificado && <span className="block text-[11px]">sem certificado</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t._count.requisitos}</td><td className="px-3 py-2 text-right tabular-nums">{t._count.turmas}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap"><AcoesLinha acoes={[{ label: "Editar", icon: <Pencil className="w-4 h-4 mr-2" />, onClick: () => abrirTipo(t) }, { label: "Excluir", icon: <Trash2 className="w-4 h-4 mr-2" />, onClick: () => setDelTipo(t), danger: true, separadorAntes: true }]} /></td>
                  </tr>
                ))}
                {tipos.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">Nenhum tipo. Ex.: NR-12 Operação segura de máquinas (8h, 24 m), NR-35 Trabalho em altura (8h, 24 m), NR-10 Básico (40h, 24 m).</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={dlgTipo} onOpenChange={setDlgTipo}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editId ? "Editar tipo" : "Novo tipo de treinamento"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Nome</Label><Input value={tNome} onChange={(e) => setTNome(e.target.value)} placeholder="NR-12 Operação segura de máquinas" /></div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Norma</Label><Input value={tNorma} onChange={(e) => setTNorma(e.target.value)} placeholder="NR-12" /></div>
              <div><Label>Carga (h)</Label><Input type="number" min={1} value={tCarga} onChange={(e) => setTCarga(e.target.value)} /></div>
              <div><Label>Validade (meses)</Label><Input type="number" min={1} value={tVal} onChange={(e) => setTVal(e.target.value)} placeholder="24" /></div>
            </div>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="rounded mt-0.5" checked={tEmite} onChange={(e) => setTEmite(e.target.checked)} />
              <span>Emite certificado por participante<span className="block text-xs text-muted-foreground">Desmarque para treinamentos internos (integração, DDS) — a lista de presença assinada é a comprovação.</span></span>
            </label>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDlgTipo(false)}>Cancelar</Button><Button onClick={salvarTipo} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dlgTurma} onOpenChange={setDlgTurma}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader><DialogTitle>Nova turma</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {formTurma}
            <div><Label>Lista de presença assinada</Label><UploadAnexo tipo="lista-presenca" titulo={`Lista de presença — ${tipoSel?.nome ?? "treinamento"} — ${uData}`} value={uLista} onChange={setULista} />
              <p className="text-[11px] text-muted-foreground mt-1">Imprima a lista pela turma (⋯ › Imprimir lista de presença) e anexe a assinada. Os certificados são anexados por participante, na comprovação da turma.</p></div>
            {erro && <p className="text-sm text-danger">{erro}</p>}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setDlgTurma(false)}>Cancelar</Button><Button onClick={salvarTurma} disabled={saving}>{saving ? "Salvando…" : uEditId ? "Salvar" : "Registrar turma"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <TurmaTreinamentoDialog turmaId={turmaAberta} versao={turmaVersao} aba={abaTurma} onAba={setAbaTurma} onFechar={() => abrirComprovacao(null)} onMudou={load}
        dados={
          <div className="space-y-3">
            {formTurma}
            {erro && <p className="text-sm text-danger">{erro}</p>}
            {okTurma && <p className="text-sm text-success">{okTurma}</p>}
            <div className="flex justify-end"><Button onClick={salvarTurma} disabled={saving}>{saving ? "Salvando…" : "Salvar alterações"}</Button></div>
          </div>
        } />
      <ConfirmDialog open={!!delTipo} onOpenChange={(o) => !o && setDelTipo(null)} title="Excluir tipo?" description={delTipo?.nome ?? ""} onConfirm={excluirTipo} loading={saving} confirmLabel="Excluir" />
      <ConfirmDialog open={!!delTurma} onOpenChange={(o) => !o && setDelTurma(null)} title="Excluir turma?" description="Os participantes perdem o registro deste treinamento. Vai para a lixeira." onConfirm={excluirTurma} loading={saving} confirmLabel="Excluir" />
    </div>
  );
}
