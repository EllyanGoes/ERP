"use client";

// "Corrigir pela NF (XML)" no Documento de Entrada (inclusive concluído):
// envia o XML → prévia (nota × documento × financeiro) → aplicar. Grava número,
// série, emissão e chave da NF, completa o CNPJ do fornecedor e ajusta o contas
// a pagar para o valor desta entrada pela NF. Itens divergentes só são apontados.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from "lucide-react";

type Previa = {
  nf: { chave: string | null; numero: string; serie: string; emissao: string | null; emitente: { cnpj: string; nome: string; fantasia: string | null }; total: number; pagamento: { meio: string; valor: number } | null; duplicatas: { numero: string | null; vencimento: string | null; valor: number }[] };
  documento: { numero: string; status: string; pedido: string | null; numeroNF: string | null; serie: string | null; emissao: string | null; chave: string | null; fornecedor: { nome: string; cnpj: string | null } | null; condicao: string | null };
  itens: { id: string; codigo: string; descricao: string; qtdDE: number; unitDE: number; totalDE: number; nf: { nItem: number; descricao: string; qtd: number; unidade: string; unit: number; total: number | null } | null; divergente: boolean }[];
  itensNfFora: { nItem: number; descricao: string; qtd: number; unidade: string; total: number }[];
  outrasEntradas: { id: string; numero: string; pedido: string | null }[];
  financeiro: { valorEntrada: number; valorCalculadoAntes: number; parteDaNF: number; somaTitulos: number; somaPagos: number; diferenca: number; titulos: { numero: string; status: string; valor: number; pago: number; vencimento: string | null; forma: string | null }[]; formaNF: { id: string; nome: string } | null };
  avisos: string[];
  aplicado?: { grade: { removidos: number; criados: number; soma: number } | null; cnpjFornecedor: boolean };
};

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dt = (s: string | null) => (s ? s.split("-").reverse().join("/") : "—");

export default function CorrigirPorXmlDialog({ conferenciaId, open, onOpenChange, onAplicado, xmlInicial, nomeXmlInicial }: {
  conferenciaId: string; open: boolean; onOpenChange: (v: boolean) => void; onAplicado: () => void;
  /** XML já em mãos (NF do radar fiscal vinculada à compra): abre direto na prévia. */
  xmlInicial?: string | null; nomeXmlInicial?: string;
}) {
  const [xml, setXml] = useState("");
  const [nomeArq, setNomeArq] = useState("");
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [ajustarCp, setAjustarCp] = useState(true);
  const [usarFormaNF, setUsarFormaNF] = useState(true);
  const ref = useRef<HTMLInputElement>(null);

  // XML da NF vinculada (radar fiscal): mesma prévia/aplicação do arquivo escolhido.
  useEffect(() => {
    if (open && xmlInicial && !xml) { setXml(xmlInicial); setNomeArq(nomeXmlInicial ?? "XML da NF vinculada"); enviar(xmlInicial); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, xmlInicial]);

  function reset() { setXml(""); setNomeArq(""); setPrevia(null); setErro(""); setAjustarCp(true); setUsarFormaNF(true); }

  async function enviar(conteudo: string, aplicar = false) {
    setCarregando(true); setErro("");
    const r = await fetch(`/api/suprimentos/conferencias/${conferenciaId}/corrigir-xml`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xml: conteudo, aplicar, ajustarCp, usarFormaNF }),
    }).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    setCarregando(false);
    if (!r?.ok) { setErro(j?.error ?? "Não foi possível ler o XML."); return; }
    setPrevia(j.data);
    if (aplicar) onAplicado();
  }
  async function escolher(f: File) {
    const t = await f.text();
    setXml(t); setNomeArq(f.name); enviar(t);
  }

  const p = previa;
  const f = p?.financeiro;
  const muda = (a: string | null | undefined, b: string | null | undefined) => (a ?? "") !== (b ?? "");
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Corrigir pela NF (XML)</DialogTitle></DialogHeader>
        <input ref={ref} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) escolher(file); e.target.value = ""; }} />
        {!p ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Envie o XML da NF-e desta entrada. Nada é alterado até você conferir a prévia e aplicar.</p>
            <Button variant="outline" className="gap-1.5" disabled={carregando} onClick={() => ref.current?.click()}>
              {carregando ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />} {carregando ? "Lendo…" : "Escolher XML"}
            </Button>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            {p.aplicado && (
              <div className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-success flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                <span>Correção aplicada: dados da nota gravados{p.aplicado.cnpjFornecedor ? ", CNPJ do fornecedor completado" : ""}{p.aplicado.grade ? ` e contas a pagar ajustado (${p.aplicado.grade.removidos} título(s) substituído(s) por ${p.aplicado.grade.criados}, somando ${brl(p.aplicado.grade.soma)} em aberto)` : ""}.</span>
              </div>
            )}
            {p.avisos.map((a) => <p key={a} className="text-xs text-warning">{a}</p>)}

            {/* Nota × documento */}
            <section className="rounded-lg border border-border">
              <h4 className="px-3 py-2 border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">Nota fiscal × documento {p.documento.numero}{p.documento.pedido ? ` (${p.documento.pedido})` : ""} · {nomeArq}</h4>
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="text-left px-3 py-1.5">Campo</th><th className="text-left py-1.5">No documento</th><th className="text-left py-1.5">Na NF</th></tr></thead>
                <tbody>
                  {[
                    ["Emitente", p.documento.fornecedor ? `${p.documento.fornecedor.nome}${p.documento.fornecedor.cnpj ? ` · ${p.documento.fornecedor.cnpj}` : " · sem CNPJ"}` : "—", `${p.nf.emitente.fantasia || p.nf.emitente.nome} · ${p.nf.emitente.cnpj}`, !p.documento.fornecedor?.cnpj],
                    ["Número", p.documento.numeroNF ?? "—", p.nf.numero, muda(p.documento.numeroNF?.replace(/\D/g, ""), p.nf.numero)],
                    ["Série", p.documento.serie ?? "—", p.nf.serie || "—", muda(p.documento.serie, p.nf.serie)],
                    ["Emissão", dt(p.documento.emissao), dt(p.nf.emissao), muda(p.documento.emissao, p.nf.emissao)],
                    ["Chave", p.documento.chave ?? "—", p.nf.chave ?? "—", muda(p.documento.chave, p.nf.chave)],
                    ["Pagamento", f?.titulos[0]?.forma ?? p.documento.condicao ?? "—", p.nf.pagamento ? `${p.nf.pagamento.meio} · ${brl(p.nf.pagamento.valor)}` : "—", false],
                  ].map(([c, a, b, d]) => (
                    <tr key={String(c)} className="border-t border-border/60"><td className="px-3 py-1.5 text-muted-foreground">{c}</td><td className="py-1.5">{a}</td><td className={cn("py-1.5 break-all", d && "text-info font-medium")}>{b}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Itens */}
            <section className="rounded-lg border border-border">
              <h4 className="px-3 py-2 border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">Itens</h4>
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="text-left px-3 py-1.5">Item do documento</th><th className="text-right py-1.5">Valor no documento</th><th className="text-left py-1.5 pl-4">Item da NF</th><th className="text-right py-1.5 pr-3">Valor na NF</th></tr></thead>
                <tbody>{p.itens.map((i) => (
                  <tr key={i.id} className="border-t border-border/60 align-top">
                    <td className="px-3 py-1.5">{i.codigo} {i.descricao}<span className="block text-xs text-muted-foreground">{i.qtdDE} × {brl(i.unitDE)}</span></td>
                    <td className="py-1.5 text-right tabular-nums">{brl(i.totalDE)}</td>
                    <td className="py-1.5 pl-4">{i.nf ? <>{i.nf.descricao}<span className="block text-xs text-muted-foreground">{i.nf.qtd} {i.nf.unidade} × {brl(i.nf.unit)}</span></> : <span className="text-warning">não encontrado na NF</span>}</td>
                    <td className={cn("py-1.5 pr-3 text-right tabular-nums", i.divergente ? "text-warning font-medium" : "text-success")}>{i.nf?.total != null ? brl(i.nf.total) : "—"}{!i.divergente && " ✓"}</td>
                  </tr>
                ))}</tbody>
              </table>
              {p.itens.some((i) => i.divergente) && <p className="px-3 py-2 text-xs text-warning flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />Há item com valor diferente da NF. Corrija o item pela edição do documento (mexe no estoque e no custo); aqui só os dados da nota e o financeiro são ajustados.</p>}
              {p.itensNfFora.length > 0 && (
                <div className="px-3 py-2 border-t border-border text-xs text-muted-foreground">
                  <b className="text-foreground">Itens da NF que não estão nesta entrada:</b> {p.itensNfFora.map((i) => `${i.descricao} (${brl(i.total)})`).join(" · ")}
                  {p.outrasEntradas.length > 0 && <> — a NF também está em {p.outrasEntradas.map((o) => `${o.numero}${o.pedido ? ` (${o.pedido})` : ""}`).join(", ")}; corrija cada entrada com o mesmo XML.</>}
                </div>
              )}
            </section>

            {/* Financeiro */}
            {f && (
              <section className="rounded-lg border border-border">
                <h4 className="px-3 py-2 border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">Contas a pagar</h4>
                <div className="px-3 py-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div><p className="text-xs text-muted-foreground">Valor desta entrada pela NF</p><p className="font-semibold">{brl(f.valorEntrada)}</p>{f.parteDaNF < 1 && <p className="text-[11px] text-muted-foreground">{Math.round(f.parteDaNF * 100)}% da NF ({brl(p.nf.total)})</p>}</div>
                  <div><p className="text-xs text-muted-foreground">Títulos hoje</p><p className="font-semibold">{brl(f.somaTitulos)}</p><p className="text-[11px] text-muted-foreground">{f.titulos.length} título(s){f.somaPagos > 0 ? ` · ${brl(f.somaPagos)} já pago` : ""}</p></div>
                  <div><p className="text-xs text-muted-foreground">Diferença</p><p className={cn("font-semibold", Math.abs(f.diferenca) > 0.005 ? "text-danger" : "text-success")}>{Math.abs(f.diferenca) > 0.005 ? brl(f.diferenca) : "bate ✓"}</p></div>
                  <div><p className="text-xs text-muted-foreground">Forma pela NF</p><p className="font-semibold">{f.formaNF?.nome ?? p.nf.pagamento?.meio ?? "—"}</p></div>
                </div>
                {Math.abs(f.valorCalculadoAntes - f.valorEntrada) > 0.005 && (
                  <p className="px-3 pb-2 text-xs text-muted-foreground">O sistema calculava {brl(f.valorCalculadoAntes)} para esta entrada (rateando o desconto do pedido). Pela NF o valor é {brl(f.valorEntrada)} — o preço lançado já era o da nota, com desconto.</p>
                )}
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground"><tr><th className="text-left px-3 py-1">Título</th><th className="text-left py-1">Vencimento</th><th className="text-right py-1">Valor</th><th className="text-left py-1 pl-3">Situação</th></tr></thead>
                  <tbody>{f.titulos.map((t) => (
                    <tr key={t.numero} className="border-t border-border/60"><td className="px-3 py-1 font-mono">{t.numero}</td><td className="py-1">{dt(t.vencimento)}</td><td className="py-1 text-right tabular-nums">{brl(t.valor)}</td><td className="py-1 pl-3">{t.status === "ABERTA" && t.pago <= 0 ? "em aberto — será substituído" : `${t.status.toLowerCase()} — fica`}</td></tr>
                  ))}</tbody>
                </table>
                {!p.aplicado && (
                  <div className="px-3 py-2 border-t border-border space-y-1">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="rounded" checked={ajustarCp} onChange={(e) => setAjustarCp(e.target.checked)} /> Ajustar o contas a pagar para {brl(f.valorEntrada)} (refaz os títulos em aberto pela condição do documento{p.documento.condicao ? `: ${p.documento.condicao}` : ""})</label>
                    {f.formaNF && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="rounded" checked={usarFormaNF} onChange={(e) => setUsarFormaNF(e.target.checked)} /> Usar a forma de pagamento da NF ({f.formaNF.nome})</label>}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter>
          {p && !p.aplicado && <Button variant="outline" onClick={() => ref.current?.click()} disabled={carregando}>Trocar XML</Button>}
          {p && !p.aplicado && <Button onClick={() => enviar(xml, true)} disabled={carregando}>{carregando ? "Aplicando…" : "Aplicar correção"}</Button>}
          {p?.aplicado && <Button onClick={() => { reset(); onOpenChange(false); }}>Concluir</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
