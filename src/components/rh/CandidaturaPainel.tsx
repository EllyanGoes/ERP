"use client";

// Cartão da candidatura (popup no kanban da vaga): dados do candidato, alerta de
// ex-colaborador/não elegível, currículo, linha do tempo e ações (entrevista,
// parecer, contato, proposta, reprovar c/ mensagem pronta, proposta aceita → admissão).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import SelectMenu from "@/components/shared/SelectMenu";
import DatePicker from "@/components/shared/DatePicker";
import { DocLink } from "@/components/sst/comum";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  MOTIVOS_REPROVACAO, ORIGENS_CANDIDATO, RECOMENDACOES, SITUACOES_CANDIDATURA, TIPOS_EVENTO, linkWhatsapp, mensagemRetorno,
} from "@/lib/rh-recrutamento-const";
import type { AdmissaoInicial } from "@/components/rh/NovaAdmissao";
import { AlertTriangle, CalendarClock, Copy, Loader2, MessageCircle, RotateCcw, UserCheck } from "lucide-react";

type Evento = { id: string; tipo: string; data: string; agendadoPara: string | null; entrevistadorId: string | null; recomendacao: string | null; texto: string | null; proposta: { salario: number | null; inicio: string | null; beneficios: string | null } | null; autor: string | null };
type Detalhe = {
  id: string; etapa: string; situacao: string; motivoReprovacao: string | null; origem: string | null; createdAt: string;
  vaga: { id: string; numero: string; titulo: string; etapas: string[]; cargoId: string | null; setorId: string | null; tipoContrato: string; salarioProposto: string | null; status: string; empresa: { razaoSocial: string; nomeFantasia: string | null } };
  candidato: { id: string; nome: string; cpf: string | null; email: string | null; telefone: string | null; cidade: string | null; bairro: string | null; origem: string; cargoInteresse: string | null; pretensaoSalarial: string | null; observacoes: string | null; curriculoDocumentoId: string | null; retencaoAte: string | null; anonimizadoEm: string | null };
  eventos: Evento[]; admissao: { id: string; numero: string; status: string } | null;
  exColaborador: { colaboradorId: string; nome: string; ativo: boolean; dataDemissao: string | null; naoElegivel: boolean; motivoNaoElegivel: string | null; desligamento: string | null } | null;
  outras: { id: string; etapa: string; situacao: string; motivoReprovacao: string | null; createdAt: string; vaga: { id: string; numero: string; titulo: string } }[];
  usuarios: { id: string; nome: string }[]; indicadoPorNome: string | null;
};
type Form = null | "ENTREVISTA" | "PARECER" | "CONTATO" | "NOTA" | "PROPOSTA" | "REPROVAR" | "DESISTIU";

const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const fmtDH = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const brl = (v: string | number | null) => (v == null || v === "" ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const tel = (d: string | null) => (!d ? "—" : d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d);

export default function CandidaturaPainel({ id, onClose, onMudou, onAdmitir }: {
  id: string | null; onClose: () => void; onMudou: () => void; onAdmitir: (inicial: AdmissaoInicial) => void;
}) {
  const [c, setC] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [form, setForm] = useState<Form>(null);
  const [ocupado, setOcupado] = useState(false);
  const [texto, setTexto] = useState("");
  const [data, setData] = useState("");
  const [hora, setHora] = useState("08:00");
  const [entrevistador, setEntrevistador] = useState("");
  const [recomendacao, setRecomendacao] = useState("RECOMENDA");
  const [salario, setSalario] = useState("");
  const [beneficios, setBeneficios] = useState("");
  const [motivo, setMotivo] = useState("PERFIL");
  const [copiado, setCopiado] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const r = await fetch(`/api/rh/candidaturas/${id}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error || "Erro ao carregar"); return; }
    setC(j.data);
  }, [id]);
  useEffect(() => { setC(null); setErro(""); setForm(null); load(); }, [load]);

  function abrir(f: Form) {
    setForm(f); setErro(""); setTexto(""); setData(""); setHora("08:00"); setEntrevistador(""); setRecomendacao("RECOMENDA");
    setSalario(c?.vaga.salarioProposto ?? ""); setBeneficios(""); setMotivo("PERFIL"); setCopiado(false);
  }
  async function enviar(body: Record<string, unknown>) {
    setOcupado(true); setErro("");
    const r = await fetch(`/api/rh/candidaturas/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Erro"); return false; }
    setForm(null); await load(); onMudou(); return true;
  }
  function salvarForm() {
    if (form === "ENTREVISTA") {
      if (!data) { setErro("Informe a data."); return; }
      return enviar({ acao: "evento", tipo: "ENTREVISTA", agendadoPara: new Date(`${data}T${hora || "08:00"}:00`).toISOString(), entrevistadorId: entrevistador || null, texto });
    }
    if (form === "PARECER") return enviar({ acao: "evento", tipo: "PARECER", recomendacao, texto });
    if (form === "CONTATO" || form === "NOTA") return enviar({ acao: "evento", tipo: form, texto });
    if (form === "PROPOSTA") return enviar({ acao: "evento", tipo: "PROPOSTA", texto, proposta: { salario, inicio: data || null, beneficios } });
    if (form === "REPROVAR") return enviar({ acao: "reprovar", motivo, texto });
    if (form === "DESISTIU") return enviar({ acao: "desistiu", texto });
  }

  const empresa = c ? c.vaga.empresa.nomeFantasia || c.vaga.empresa.razaoSocial : "";
  const msgRetorno = c ? mensagemRetorno(c.candidato.nome, c.vaga.titulo, empresa) : "";
  const ultimaProposta = c?.eventos.find((e) => e.tipo === "PROPOSTA")?.proposta ?? null;
  const aberta = c?.situacao === "EM_ANDAMENTO";

  function admitir() {
    if (!c) return;
    onAdmitir({
      candidaturaId: c.id, cpf: c.candidato.cpf, nome: c.candidato.nome, telefone: c.candidato.telefone, email: c.candidato.email,
      cargoId: c.vaga.cargoId, setorId: c.vaga.setorId, tipoContrato: c.vaga.tipoContrato,
      salario: ultimaProposta?.salario != null ? String(ultimaProposta.salario) : c.vaga.salarioProposto, inicio: ultimaProposta?.inicio ?? null,
    });
  }

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        {!c ? <div className="flex justify-center py-16">{erro ? <p className="text-sm text-danger">{erro}</p> : <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />}</div> : <>
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">{c.candidato.nome}
              <span className="text-xs font-normal text-muted-foreground">{c.vaga.numero} · {c.vaga.titulo}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", aberta ? "bg-info/10 text-info" : c.situacao === "CONTRATADO" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>
                {aberta ? c.etapa : SITUACOES_CANDIDATURA[c.situacao]}{c.motivoReprovacao ? ` — ${MOTIVOS_REPROVACAO[c.motivoReprovacao] ?? c.motivoReprovacao}` : ""}</span>
            </DialogTitle>
          </DialogHeader>

          {c.exColaborador && (
            <div className={cn("rounded-lg border px-3 py-2 text-sm flex items-start gap-2", c.exColaborador.naoElegivel ? "border-danger/50 bg-danger/10" : "border-border bg-muted/40")}>
              {c.exColaborador.naoElegivel && <AlertTriangle className="w-4 h-4 text-danger mt-0.5 shrink-0" />}
              <p>{c.exColaborador.ativo ? "Colaborador ATIVO" : "Ex-colaborador"} — <Link href={`/empresa/colaboradores/${c.exColaborador.colaboradorId}`} className="text-info hover:underline">{c.exColaborador.nome}</Link>
                {c.exColaborador.dataDemissao && `, saiu em ${fmt(c.exColaborador.dataDemissao)}`}
                {c.exColaborador.naoElegivel && <span className="block text-danger font-medium">Marcado como NÃO elegível à recontratação{c.exColaborador.desligamento ? ` (${c.exColaborador.desligamento})` : ""}{c.exColaborador.motivoNaoElegivel ? `: ${c.exColaborador.motivoNaoElegivel}` : ""}.</span>}</p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-2 space-y-3 text-sm">
              <div className="rounded-lg border border-border p-3 space-y-1">
                <Linha l="Telefone">{tel(c.candidato.telefone)}{c.candidato.telefone && <a href={linkWhatsapp(c.candidato.telefone, `Olá, ${c.candidato.nome.split(" ")[0]}! Aqui é do RH da ${empresa}, sobre a vaga de ${c.vaga.titulo}.`) ?? "#"} target="_blank" rel="noreferrer" className="ml-2 text-success inline-flex items-center gap-0.5 text-xs"><MessageCircle className="w-3.5 h-3.5" />WhatsApp</a>}</Linha>
                <Linha l="E-mail">{c.candidato.email ?? "—"}</Linha>
                <Linha l="Cidade">{[c.candidato.bairro, c.candidato.cidade].filter(Boolean).join(", ") || "—"}</Linha>
                <Linha l="Origem">{ORIGENS_CANDIDATO[c.candidato.origem] ?? c.candidato.origem}{c.indicadoPorNome ? ` — ${c.indicadoPorNome}` : ""}</Linha>
                <Linha l="Pretensão">{brl(c.candidato.pretensaoSalarial)}</Linha>
                <Linha l="Currículo">{c.candidato.curriculoDocumentoId ? <DocLink id={c.candidato.curriculoDocumentoId} label="abrir" /> : "—"}</Linha>
                {c.candidato.observacoes && <p className="text-xs text-muted-foreground pt-1">{c.candidato.observacoes}</p>}
                <p className="text-[11px] text-muted-foreground pt-1">Dados guardados até {fmt(c.candidato.retencaoAte)} (LGPD). <Link href={`/rh/candidatos?id=${c.candidato.id}`} className="text-info hover:underline">Banco de talentos</Link></p>
              </div>
              {c.outras.length > 0 && <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-semibold text-muted-foreground mb-1">Outros processos</p>
                {c.outras.map((o) => <p key={o.id} className="text-xs"><Link href={`/rh/vagas/${o.vaga.id}?c=${o.id}`} className="text-info hover:underline">{o.vaga.numero}</Link> {o.vaga.titulo} — {o.situacao === "EM_ANDAMENTO" ? o.etapa : SITUACOES_CANDIDATURA[o.situacao]}{o.motivoReprovacao ? ` (${MOTIVOS_REPROVACAO[o.motivoReprovacao] ?? o.motivoReprovacao})` : ""}</p>)}
              </div>}
            </div>

            <div className="lg:col-span-3 space-y-3">
              {aberta && <div className="flex flex-wrap gap-1.5">
                <SelectMenu value={c.etapa} onChange={(v) => v !== c.etapa && enviar({ acao: "mover", etapa: v })} className="w-44" options={c.vaga.etapas.map((e) => ({ value: e, label: e }))} />
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => abrir("ENTREVISTA")}><CalendarClock className="w-3.5 h-3.5" />Entrevista</Button>
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => abrir("PARECER")}>Parecer</Button>
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => abrir("CONTATO")}>Contato</Button>
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => abrir("NOTA")}>Anotação</Button>
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => abrir("PROPOSTA")}>Proposta</Button>
                <Button size="sm" variant="ghost" className="h-8 text-xs text-danger" onClick={() => abrir("REPROVAR")}>Reprovar</Button>
                <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" onClick={() => abrir("DESISTIU")}>Desistiu</Button>
              </div>}
              {aberta && (ultimaProposta || c.etapa === "Proposta") && <div className="rounded-lg border border-success/40 bg-success/5 px-3 py-2 flex items-center gap-3 text-sm">
                <p className="flex-1">{ultimaProposta ? <>Proposta: {brl(ultimaProposta.salario)}{ultimaProposta.inicio ? `, início ${fmt(ultimaProposta.inicio)}` : ""}</> : "Na etapa de proposta."}</p>
                <Button size="sm" className="gap-1" onClick={admitir} disabled={c.exColaborador?.ativo}><UserCheck className="w-4 h-4" />Proposta aceita — abrir admissão</Button>
              </div>}
              {c.admissao && <p className="text-sm">Admissão <Link href={`/rh/admissoes/${c.admissao.id}`} className="text-info hover:underline">{c.admissao.numero}</Link> ({c.admissao.status.toLowerCase().replace("_", " ")}).</p>}
              {!aberta && c.situacao !== "CONTRATADO" && <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="gap-1 text-xs" disabled={ocupado} onClick={() => enviar({ acao: "reabrir" })}><RotateCcw className="w-3.5 h-3.5" />Voltar ao funil</Button>
                {c.situacao === "REPROVADO" && <MensagemRetorno msg={msgRetorno} telefone={c.candidato.telefone} copiado={copiado} setCopiado={setCopiado} />}
              </div>}

              {form && <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                <p className="text-sm font-semibold">{form === "REPROVAR" ? "Reprovar" : form === "DESISTIU" ? "Candidato desistiu" : TIPOS_EVENTO[form]}</p>
                {form === "ENTREVISTA" && <div className="grid grid-cols-3 gap-2">
                  <div><Label>Data</Label><DatePicker value={data} onChange={setData} /></div>
                  <div><Label>Hora</Label><Input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></div>
                  <div><Label>Entrevistador</Label><SelectMenu value={entrevistador} onChange={setEntrevistador} placeholder="Eu mesmo" options={c.usuarios.map((u) => ({ value: u.id, label: u.nome }))} /></div>
                </div>}
                {form === "PARECER" && <div className="w-56"><Label>Recomendação</Label><SelectMenu value={recomendacao} onChange={setRecomendacao} options={Object.entries(RECOMENDACOES).map(([value, label]) => ({ value, label }))} /></div>}
                {form === "PROPOSTA" && <div className="grid grid-cols-3 gap-2">
                  <div><Label>Salário</Label><Input type="number" step="0.01" value={salario} onChange={(e) => setSalario(e.target.value)} /></div>
                  <div><Label>Início</Label><DatePicker value={data} onChange={setData} /></div>
                  <div><Label>Benefícios</Label><Input value={beneficios} onChange={(e) => setBeneficios(e.target.value)} /></div>
                </div>}
                {form === "REPROVAR" && <div className="w-72"><Label>Motivo</Label><SelectMenu value={motivo} onChange={setMotivo} options={Object.entries(MOTIVOS_REPROVACAO).map(([value, label]) => ({ value, label }))} /></div>}
                <div><Label>{form === "PARECER" ? "Parecer" : form === "CONTATO" ? "O que foi falado" : "Observação"}</Label><Textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
                {form === "REPROVAR" && <MensagemRetorno msg={msgRetorno} telefone={c.candidato.telefone} copiado={copiado} setCopiado={setCopiado} />}
                {erro && <p className="text-sm text-danger">{erro}</p>}
                <div className="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => setForm(null)}>Voltar</Button><Button size="sm" variant={form === "REPROVAR" ? "destructive" : "default"} disabled={ocupado} onClick={salvarForm}>Salvar</Button></div>
              </div>}
              {!form && erro && <p className="text-sm text-danger">{erro}</p>}

              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-1.5">Linha do tempo</p>
                <ol className="space-y-2 border-l border-border pl-3">
                  {c.eventos.map((e) => (
                    <li key={e.id} className="text-sm">
                      <p><span className="font-medium">{TIPOS_EVENTO[e.tipo] ?? e.tipo}</span>
                        {e.tipo === "ENTREVISTA" && e.agendadoPara && <> — {fmtDH(e.agendadoPara)}{e.entrevistadorId && ` com ${c.usuarios.find((u) => u.id === e.entrevistadorId)?.nome ?? "—"}`}</>}
                        {e.tipo === "PARECER" && e.recomendacao && <span className={cn("ml-1.5 text-xs", e.recomendacao === "RECOMENDA" ? "text-success" : e.recomendacao === "NAO_RECOMENDA" ? "text-danger" : "text-warning")}>{RECOMENDACOES[e.recomendacao]}</span>}
                        {e.tipo === "PROPOSTA" && e.proposta && <> — {brl(e.proposta.salario)}{e.proposta.inicio ? `, início ${fmt(e.proposta.inicio)}` : ""}{e.proposta.beneficios ? `, ${e.proposta.beneficios}` : ""}</>}
                      </p>
                      {e.texto && <p className="text-xs text-muted-foreground whitespace-pre-line">{e.texto}</p>}
                      <p className="text-[11px] text-muted-foreground/80">{fmtDH(e.data)} · {e.autor ?? "—"}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </>}
      </DialogContent>
    </Dialog>
  );
}

function Linha({ l, children }: { l: string; children: React.ReactNode }) {
  return <p className="flex gap-2"><span className="w-20 shrink-0 text-xs text-muted-foreground pt-0.5">{l}</span><span className="min-w-0 break-words">{children}</span></p>;
}

function MensagemRetorno({ msg, telefone, copiado, setCopiado }: { msg: string; telefone: string | null; copiado: boolean; setCopiado: (v: boolean) => void }) {
  const wa = linkWhatsapp(telefone, msg);
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-xs w-full">
      <p className="text-muted-foreground mb-1">Retorno ao candidato (o sistema não envia sozinho):</p>
      <p className="italic">{msg}</p>
      <div className="flex gap-2 mt-1.5">
        <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => { navigator.clipboard?.writeText(msg).then(() => setCopiado(true)).catch(() => {}); }}><Copy className="w-3.5 h-3.5" />{copiado ? "Copiado" : "Copiar"}</Button>
        {wa && <a href={wa} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" className="h-7 text-xs gap-1 text-success"><MessageCircle className="w-3.5 h-3.5" />Abrir no WhatsApp</Button></a>}
      </div>
    </div>
  );
}
