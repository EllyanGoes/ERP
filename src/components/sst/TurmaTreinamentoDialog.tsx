"use client";

// Detalhe da turma de treinamento — comprovação:
//  • Lista de presença: imprimir (A4 com coluna de assinatura) e anexar a
//    assinada (GED › SST › Listas de presença).
//  • Certificados por participante: A solicitar → Solicitado (data/quem) →
//    Emitido (PDF no GED › SST › Certificados de treinamento). Marcar vários
//    como solicitados de uma vez; anexar o certificado de cada um.
// Tipo que não emite certificado (ex.: integração) só pede a lista.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CheckCircle2, Clock, FileText, Loader2, Printer, Send, Undo2, X } from "lucide-react";
import { UploadAnexo, DocLink, fmtData } from "@/components/sst/comum";

type Participante = {
  colaboradorId: string; aprovado: boolean; validade: string | null;
  certificadoDocumentoId: string | null; certificadoSolicitadoEm: string | null; certificadoSolicitadoPor: string | null;
  colaborador: { id: string; nome: string; cpf: string | null; setor: { nome: string } | null; sstFuncoes: { funcao: { nome: string } }[] };
};
type Turma = {
  id: string; data: string; instrutor: string | null; entidade: string | null; cargaHoraria: number | null; listaPresencaDocumentoId: string | null;
  tipo: { nome: string; norma: string | null; cargaHoraria: number | null; validadeMeses: number | null; emiteCertificado: boolean };
  participantes: Participante[];
};

export type StatusCertificado = "EMITIDO" | "SOLICITADO" | "A_SOLICITAR" | "NAO_SE_APLICA";
export function statusCertificado(p: Pick<Participante, "aprovado" | "certificadoDocumentoId" | "certificadoSolicitadoEm">, emite: boolean): StatusCertificado {
  if (!emite || !p.aprovado) return "NAO_SE_APLICA";
  if (p.certificadoDocumentoId) return "EMITIDO";
  return p.certificadoSolicitadoEm ? "SOLICITADO" : "A_SOLICITAR";
}
export function CertificadoBadge({ s, solicitadoEm }: { s: StatusCertificado; solicitadoEm?: string | null }) {
  if (s === "EMITIDO") return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] bg-success/10 text-success"><CheckCircle2 className="w-3 h-3" /> Emitido</span>;
  if (s === "SOLICITADO") return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] bg-info/10 text-info" title={solicitadoEm ? `Solicitado em ${fmtData(solicitadoEm)}` : undefined}><Clock className="w-3 h-3" /> Aguardando emissão</span>;
  if (s === "A_SOLICITAR") return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] bg-warning/10 text-warning">A solicitar</span>;
  return <span className="text-[11px] text-muted-foreground">—</span>;
}

export type AbaTurma = "certificados" | "lista" | "dados";

/** Pop-up único da turma: abas Participantes e certificados · Lista de presença · Dados da turma (edição). */
export default function TurmaTreinamentoDialog({ turmaId, onFechar, onMudou, aba = "certificados", onAba, dados, versao = 0 }: {
  turmaId: string | null; onFechar: () => void; onMudou: () => void;
  aba?: AbaTurma; onAba?: (a: AbaTurma) => void;
  /** Formulário de edição (aba Dados da turma) — vem da tela, que já tem tipos/colaboradores. */
  dados?: React.ReactNode;
  /** Muda depois de salvar os dados — recarrega o cabeçalho/participantes. */
  versao?: number;
}) {
  const [t, setT] = useState<Turma | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    if (!turmaId) return;
    const r = await fetch(`/api/sst/treinamentos/${turmaId}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Erro ao carregar"); return; }
    setT(j.data);
  }, [turmaId]);
  useEffect(() => { setT(null); setSel(new Set()); setErro(""); carregar(); }, [carregar]);
  useEffect(() => { if (versao) carregar(); }, [versao]); // eslint-disable-line react-hooks/exhaustive-deps

  async function acao(corpo: Record<string, unknown>) {
    if (!turmaId) return;
    setSalvando(true); setErro("");
    const r = await fetch(`/api/sst/treinamentos/${turmaId}/participantes`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error ?? "Erro"); return; }
    setSel(new Set());
    await carregar(); onMudou();
  }
  async function salvarLista(documentoId: string | null) {
    if (!turmaId) return;
    setSalvando(true); setErro("");
    const r = await fetch(`/api/sst/treinamentos?id=${turmaId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ listaPresencaDocumentoId: documentoId }) });
    setSalvando(false);
    if (!r.ok) { setErro("Não foi possível salvar a lista."); return; }
    await carregar(); onMudou();
  }

  const emite = t?.tipo.emiteCertificado ?? true;
  const linhas = useMemo(() => (t?.participantes ?? []).map((p) => ({ p, s: statusCertificado(p, emite) })), [t, emite]);
  const cont = useMemo(() => ({
    emitidos: linhas.filter((l) => l.s === "EMITIDO").length,
    solicitados: linhas.filter((l) => l.s === "SOLICITADO").length,
    aSolicitar: linhas.filter((l) => l.s === "A_SOLICITAR").length,
  }), [linhas]);
  const selecionaveis = linhas.filter((l) => l.s === "A_SOLICITAR").map((l) => l.p.colaboradorId);
  const selAtivos = Array.from(sel).filter((id) => selecionaveis.includes(id));
  const dataISO = t?.data.slice(0, 10) ?? "";

  return (
    <Dialog open={!!turmaId} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-5xl h-[88vh] max-h-[88vh] overflow-y-auto content-start">
        <DialogHeader><DialogTitle>{t ? `${t.tipo.nome} — ${fmtData(t.data)}` : "Turma"}</DialogTitle></DialogHeader>
        {!t ? <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div> : (
          <div className="space-y-5">
            <p className="text-sm text-muted-foreground">
              {t.tipo.norma ?? "—"} · {(t.cargaHoraria ?? t.tipo.cargaHoraria) ? `${t.cargaHoraria ?? t.tipo.cargaHoraria}h` : "carga não informada"}
              {t.instrutor && <> · Instrutor: <span className="text-foreground">{t.instrutor}</span>{t.entidade ? ` (${t.entidade})` : ""}</>}
              {" · "}{t.participantes.length} participante(s)
            </p>

            <nav className="flex gap-1 border-b border-border -mt-1">
              {([
                ["certificados", `Participantes e certificados${emite ? ` (${cont.emitidos}/${linhas.filter((l) => l.s !== "NAO_SE_APLICA").length})` : ""}`],
                ["lista", `Lista de presença${t.listaPresencaDocumentoId ? " ✓" : ""}`],
                ...(dados ? [["dados", "Dados da turma"]] : []),
              ] as [AbaTurma, string][]).map(([k, l]) => (
                <button key={k} type="button" onClick={() => onAba?.(k)}
                  className={cn("text-sm px-3 py-2 -mb-px border-b-2", aba === k ? "border-info text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
              ))}
            </nav>

            {/* Lista de presença */}
            {aba === "lista" && <section className="rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm font-semibold text-foreground flex-1">Lista de presença</h3>
                <Button size="sm" variant="outline" className="gap-1.5" asChild>
                  <Link href={`/sst/treinamentos/${t.id}/lista`} target="_blank"><Printer className="w-3.5 h-3.5" /> Imprimir para assinatura</Link>
                </Button>
              </div>
              <div className="mt-2 text-sm">
                {t.listaPresencaDocumentoId ? (
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success" />
                    <DocLink id={t.listaPresencaDocumentoId} label="Lista assinada anexada" />
                    <button type="button" onClick={() => salvarLista(null)} disabled={salvando} className="text-muted-foreground hover:text-danger" title="Remover"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-warning text-xs">Lista assinada ainda não anexada.</span>
                    <UploadAnexo tipo="lista-presenca" titulo={`Lista de presença — ${t.tipo.nome} — ${dataISO}`} value={null} onChange={(id) => id && salvarLista(id)} label="Anexar lista assinada" />
                  </div>
                )}
              </div>
            </section>}

            {aba === "dados" && dados}

            {/* Certificados */}
            {aba === "certificados" && <section className="rounded-xl border border-border p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm font-semibold text-foreground flex-1">
                  Certificados
                  {emite && <span className="ml-2 text-xs font-normal text-muted-foreground">{cont.emitidos} emitido(s) · {cont.solicitados} aguardando · {cont.aSolicitar} a solicitar</span>}
                </h3>
                {emite && (
                  <Button size="sm" className="gap-1.5" disabled={salvando || selAtivos.length === 0} onClick={() => acao({ acao: "solicitar", colaboradorIds: selAtivos })}>
                    <Send className="w-3.5 h-3.5" /> Marcar {selAtivos.length || ""} como solicitado(s)
                  </Button>
                )}
              </div>
              {!emite && <p className="text-xs text-muted-foreground">Este treinamento não emite certificado — a lista de presença assinada é a comprovação.</p>}
              {erro && <p className="text-sm text-danger">{erro}</p>}
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr className="border-b border-border">
                  {emite && <th className="w-8 py-1.5 text-left">
                    <input type="checkbox" className="rounded" disabled={selecionaveis.length === 0}
                      checked={selecionaveis.length > 0 && selecionaveis.every((id) => sel.has(id))}
                      onChange={(e) => setSel(e.target.checked ? new Set(selecionaveis) : new Set())} title="Marcar todos a solicitar" />
                  </th>}
                  <th className="text-left py-1.5">Participante</th>
                  <th className="text-left py-1.5">Função</th>
                  <th className="text-left py-1.5">Validade</th>
                  {emite && <th className="text-left py-1.5">Certificado</th>}
                  {emite && <th className="py-1.5" />}
                </tr></thead>
                <tbody>{linhas.map(({ p, s }) => (
                  <tr key={p.colaboradorId} className={cn("border-b border-border/60", !p.aprovado && "opacity-60")}>
                    {emite && <td className="py-1.5">
                      {s === "A_SOLICITAR" && <input type="checkbox" className="rounded" checked={sel.has(p.colaboradorId)}
                        onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(p.colaboradorId); else n.delete(p.colaboradorId); setSel(n); }} />}
                    </td>}
                    <td className="py-1.5 text-foreground">
                      <Link href={`/sst/colaboradores/${p.colaboradorId}`} className="hover:text-info">{p.colaborador.nome}</Link>
                      {!p.aprovado && <span className="ml-2 text-[11px] text-danger">reprovado</span>}
                    </td>
                    <td className="py-1.5 text-xs text-muted-foreground">{p.colaborador.sstFuncoes[0]?.funcao.nome.split(" — ")[0] ?? "—"}</td>
                    <td className="py-1.5 text-xs text-muted-foreground">{p.validade ? fmtData(p.validade) : "não vence"}</td>
                    {emite && <td className="py-1.5">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={s === "SOLICITADO" && p.certificadoSolicitadoEm ? `Solicitado em ${fmtData(p.certificadoSolicitadoEm)}${p.certificadoSolicitadoPor ? ` por ${p.certificadoSolicitadoPor}` : ""}` : undefined}>
                        <CertificadoBadge s={s} solicitadoEm={p.certificadoSolicitadoEm} />
                        {s === "SOLICITADO" && p.certificadoSolicitadoEm && <span className="text-[11px] text-muted-foreground">desde {fmtData(p.certificadoSolicitadoEm).slice(0, 5)}</span>}
                      </span>
                    </td>}
                    {emite && <td className="py-1.5 text-right whitespace-nowrap">
                      {s === "EMITIDO" ? (
                        <span className="inline-flex items-center gap-2">
                          <DocLink id={p.certificadoDocumentoId} label="ver" />
                          <button type="button" disabled={salvando} onClick={() => acao({ acao: "certificado", colaboradorId: p.colaboradorId, documentoId: null })} className="text-muted-foreground hover:text-danger" title="Remover certificado"><X className="w-3.5 h-3.5" /></button>
                        </span>
                      ) : s !== "NAO_SE_APLICA" ? (
                        <span className="inline-flex items-center gap-3">
                          {s === "SOLICITADO" && <button type="button" disabled={salvando} onClick={() => acao({ acao: "desfazer-solicitacao", colaboradorIds: [p.colaboradorId] })} className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1" title="Desfazer solicitação"><Undo2 className="w-3 h-3" /></button>}
                          <UploadAnexo tipo="certificado" colaboradorId={p.colaboradorId} titulo={`Certificado — ${t.tipo.nome} — ${p.colaborador.nome} — ${dataISO}`} validade={p.validade?.slice(0, 10) ?? null}
                            value={null} onChange={(id) => id && acao({ acao: "certificado", colaboradorId: p.colaboradorId, documentoId: id })} label="Anexar" />
                        </span>
                      ) : null}
                    </td>}
                  </tr>
                ))}</tbody>
              </table>
              {emite && <p className="text-[11px] text-muted-foreground flex items-center gap-1"><FileText className="w-3 h-3" /> Os certificados ficam no GED (SST › Certificados de treinamento), ligados ao colaborador.</p>}
            </section>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
