"use client";

// Notas recebidas (Consultor de entrada — docs/fiscal-prd.md §5.2): toda NF-e
// emitida contra o CNPJ da empresa, vinda da SEFAZ pela Focus (a cada hora +
// "Buscar na SEFAZ") ou importada pelo XML. Padrões do Qive: faixa de período
// com total, busca no conteúdo, seleção em lote (etiquetas, relatório, .zip,
// manifestação), ações ao passar o mouse e visualizador com DANFE.
// Só leitura/prestação de contas: não lança entrada.
import { useCallback, useEffect, useState } from "react";
import ImportarXmlFiscal from "@/components/fiscal/ImportarXmlFiscal";
import DocumentoViewer from "@/components/fiscal/DocumentoViewer";
import { AcaoLinhaBtn, AcoesLinha, BarraSelecao, BuscaConteudo, EtiquetasChips, PeriodoTotal, cnpjFmt, dataBr, fmtBRL as fmt, useSelecao } from "@/components/fiscal/arquivo";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { AlertTriangle, ChevronDown, Download, Eye, FileSignature, Link2, Loader2, RefreshCw, Settings2 } from "lucide-react";

type Nota = {
  id: string; chave: string; numero: string | null; serie: string | null; emitenteCnpj: string; emitenteNome: string;
  fornecedorId: string | null; fornecedorNome: string | null; dataEmissao: string | null; valorTotal: number | null;
  situacaoSefaz: string | null; manifestacao: string; statusVinculo: string; xmlCompleto: boolean; temXml: boolean; origem: string;
  pedido: { id: string; numero: string } | null; entradas: { id: string; numero: string }[]; etiquetas: string[];
  encontradoFocusEm: string | null; encontradoNuvemEm: string | null; xmlProvedor: string | null;
};
type Comparacao = { focus: number; nuvem: number; soFocus: number; soNuvem: number; focusAntes: number; nuvemAntes: number };
type Resumo = { total: number; semVinculo: number; semManifestacao: number; canceladas: number };
type Config = { configurado: boolean; provedores: string[]; principal: string | null; ambiente: string | null; manifestacaoAutomatica: boolean };
const NOME_PROV: Record<string, string> = { FOCUS_NFE: "Focus", NUVEM_FISCAL: "Nuvem" };

const MANIF: Record<string, { label: string; cls: string }> = {
  PENDENTE: { label: "Pendente", cls: "bg-warning/15 text-warning" },
  CIENCIA: { label: "Ciência", cls: "bg-info/15 text-info" },
  CONFIRMADA: { label: "Confirmada", cls: "bg-success/15 text-success" },
  DESCONHECIMENTO: { label: "Desconhecida", cls: "bg-danger/15 text-danger" },
  NAO_REALIZADA: { label: "Não realizada", cls: "bg-danger/15 text-danger" },
};
const VINC: Record<string, string> = { NOVA: "Sem vínculo", VINCULADA: "Vinculada", IGNORADA: "Ignorada" };

export default function NotasRecebidasPage() {
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [periodo, setPeriodo] = useState<{ quantidade: number; valor: number } | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [comparacao, setComparacao] = useState<Comparacao | null>(null);
  const [vinculo, setVinculo] = usePersistedState("fiscal-entrada:vinculo", "todas");
  const [manif, setManif] = usePersistedState("fiscal-entrada:manifestacao", "");
  const [de, setDe] = usePersistedState("fiscal-entrada:de", "");
  const [ate, setAte] = usePersistedState("fiscal-entrada:ate", "");
  const [campo, setCampo] = usePersistedState("fiscal-entrada:campo", "principal");
  const [etiqueta, setEtiqueta] = useState("");
  const [busca, setBusca] = useState("");
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [manifAlvo, setManifAlvo] = useState<{ nota: Nota; evento: string } | null>(null);
  const [vincAlvo, setVincAlvo] = useState<Nota | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);
  const [emLote, setEmLote] = useState(false);
  const { sel, setSel, alternar } = useSelecao(`${vinculo}|${manif}|${de}|${ate}|${busca}|${campo}|${etiqueta}`);

  const carregar = useCallback(async () => {
    const qs = new URLSearchParams({ vinculo, ...(manif ? { manifestacao: manif } : {}), ...(busca.trim() ? { q: busca.trim(), campo } : {}), ...(de ? { de } : {}), ...(ate ? { ate } : {}), ...(etiqueta ? { etiqueta } : {}) });
    const r = await fetch(`/api/fiscal/entrada?${qs}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Falha ao carregar." }); setNotas([]); return; }
    setNotas(j.data); setResumo(j.resumo); setPeriodo(j.periodo ?? null); setConfig(j.config); setComparacao(j.comparacao ?? null);
  }, [vinculo, manif, busca, campo, de, ate, etiqueta]);
  useEffect(() => { const t = setTimeout(carregar, 250); return () => clearTimeout(t); }, [carregar]);

  async function sincronizar() {
    setSincronizando(true); setMsg(null);
    const r = await fetch("/api/fiscal/entrada/sincronizar", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setSincronizando(false);
    if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Falha na consulta." }); return; }
    const d = j.data;
    const porProv = (d.porProvedor ?? []).map((p: { provedor: string; novas: number; erro: string | null }) => `${NOME_PROV[p.provedor] ?? p.provedor}: ${p.erro ? "erro" : `${p.novas} nova(s)`}`).join(" · ");
    setMsg({ tipo: d.erros?.length ? "erro" : "ok", texto: `${porProv ? `[${porProv}] ` : ""}${d.novas} nota(s) nova(s), ${d.atualizadas} atualizada(s), ${d.ciencias} ciência(s), ${d.xmls} XML(s), ${d.vinculadas} vinculada(s), ${d.ctes ?? 0} CT-e.${d.erros?.length ? ` Avisos: ${d.erros.slice(0, 3).join(" · ")}` : ""}` });
    carregar();
  }

  async function patch(n: Nota, body: Record<string, unknown>) {
    const r = await fetch(`/api/fiscal/entrada/${n.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setMsg({ tipo: "erro", texto: j.error ?? "Falha ao salvar." });
    carregar();
  }

  // Manifestação em lote (Ciência / Confirmação / Desconhecimento) — uma chamada por nota.
  async function manifestarLote(evento: string) {
    const alvo = (notas ?? []).filter((n) => sel.has(n.id) && n.situacaoSefaz !== "CANCELADA");
    if (!alvo.length) return;
    setEmLote(true); setMsg(null);
    let ok = 0; const falhas: string[] = [];
    for (const n of alvo) {
      const r = await fetch(`/api/fiscal/entrada/${n.id}/manifestar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ evento }) });
      if (r.ok) ok++; else falhas.push(`NF ${n.numero}: ${(await r.json().catch(() => ({}))).error ?? r.status}`);
    }
    setEmLote(false);
    setMsg({ tipo: falhas.length ? "erro" : "ok", texto: `${ok} manifestação(ões) registrada(s).${falhas.length ? ` Falhas: ${falhas.slice(0, 5).join(" · ")}` : ""}` });
    carregar();
  }

  const lista = notas ?? [];
  const varios = (config?.provedores.length ?? 0) > 1;
  return (
    <div>
      <PageHeader title="Notas recebidas" subtitle="NF-e emitidas contra o CNPJ da empresa — direto da SEFAZ ou importadas do XML"
        actions={<div className="flex gap-2">
          <ImportarXmlFiscal onConcluido={carregar} />
          <Button onClick={sincronizar} disabled={sincronizando || !config?.configurado}>
            {sincronizando ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1.5" />} Buscar na SEFAZ
          </Button>
        </div>} />
      <div className="px-8 pb-8 space-y-3">
        {config && !config.configurado && (
          <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
            <div className="flex-1"><p className="font-medium text-foreground">Consulta automática ainda não ligada</p><p className="text-muted-foreground">Falta a credencial do provedor fiscal desta empresa. Enquanto isso, dá para importar os XMLs.</p></div>
            <Link href="/configuracoes/integracoes/focus-nfe" className="text-info hover:underline flex items-center gap-1 whitespace-nowrap"><Settings2 className="w-3.5 h-3.5" /> Integração</Link>
          </div>
        )}
        {msg && <p className={cn("text-sm rounded-lg px-3 py-2", msg.tipo === "ok" ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{msg.texto}</p>}

        {resumo && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { k: "todas", m: "", label: "Notas recebidas", v: resumo.total, cls: "" },
              { k: "NOVA", m: "", label: "Sem vínculo com compra", v: resumo.semVinculo, cls: resumo.semVinculo ? "text-warning" : "" },
              { k: "todas", m: "PENDENTE", label: "Aguardando manifestação", v: resumo.semManifestacao, cls: resumo.semManifestacao ? "text-warning" : "" },
              { k: "todas", m: "", label: "Canceladas pelo emitente", v: resumo.canceladas, cls: resumo.canceladas ? "text-danger" : "" },
            ].map((c) => (
              <button key={c.label} onClick={() => { setVinculo(c.k); setManif(c.m); }} className="text-left rounded-lg border border-border bg-card px-4 py-2.5 hover:bg-muted/40">
                <p className="text-xs text-muted-foreground">{c.label}</p>
                <p className={cn("text-xl font-semibold tabular-nums", c.cls)}>{c.v}</p>
              </button>
            ))}
          </div>
        )}

        {comparacao && (
          <div className="rounded-lg border border-info/30 bg-info/5 px-4 py-2 text-sm text-muted-foreground flex flex-wrap gap-x-6">
            <span className="font-medium text-foreground">Teste Focus × Nuvem</span>
            <span>Trouxe — Focus <b className="text-foreground">{comparacao.focus}</b> · Nuvem <b className="text-foreground">{comparacao.nuvem}</b></span>
            <span>Só um — Focus <b className="text-foreground">{comparacao.soFocus}</b> · Nuvem <b className="text-foreground">{comparacao.soNuvem}</b></span>
            <span>Chegou antes — Focus <b className="text-foreground">{comparacao.focusAntes}</b> · Nuvem <b className="text-foreground">{comparacao.nuvemAntes}</b></span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <BuscaConteudo campo={campo} onCampo={setCampo} q={busca} onQ={setBusca} placeholderPrincipal="Emitente, CNPJ ou chave…" />
          <SelectMenu value={vinculo} onChange={setVinculo} className="w-44" options={[{ value: "todas", label: "Todos os vínculos" }, { value: "NOVA", label: "Sem vínculo" }, { value: "VINCULADA", label: "Vinculadas" }, { value: "IGNORADA", label: "Ignoradas" }]} />
          <SelectMenu value={manif} onChange={setManif} className="w-48" options={[{ value: "", label: "Toda manifestação" }, ...Object.entries(MANIF).map(([value, m]) => ({ value, label: m.label }))]} />
          <Input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Etiqueta…" className="w-36 h-9" />
        </div>

        <PeriodoTotal de={de} ate={ate} onDe={setDe} onAte={setAte} quantidade={periodo?.quantidade ?? null} valor={periodo?.valor ?? null} />

        <BarraSelecao tipo="recebida" linhas={lista} selecionados={sel} onSelecionar={setSel} onAtualizar={carregar} nomeArquivo="notas-recebidas"
          xmlDe={(n) => n.temXml ? { nome: `NFe${n.chave}.xml`, href: `/api/fiscal/entrada/${n.id}/xml` } : null}
          colunasRelatorio={[
            { titulo: "Emissão", valor: (n) => dataBr(n.dataEmissao) }, { titulo: "Número", valor: (n) => n.numero }, { titulo: "Série", valor: (n) => n.serie },
            { titulo: "Emitente", valor: (n) => n.emitenteNome }, { titulo: "CNPJ emitente", valor: (n) => cnpjFmt(n.emitenteCnpj) }, { titulo: "Valor", valor: (n) => n.valorTotal },
            { titulo: "SEFAZ", valor: (n) => n.situacaoSefaz }, { titulo: "Manifestação", valor: (n) => MANIF[n.manifestacao]?.label ?? n.manifestacao },
            { titulo: "Pedido", valor: (n) => n.pedido?.numero ?? "" }, { titulo: "Etiquetas", valor: (n) => n.etiquetas.join(", ") }, { titulo: "Chave", valor: (n) => n.chave },
          ]}
          extras={
            <DropdownMenu>
              <DropdownMenuTrigger render={<button disabled={!sel.size || emLote || !config?.configurado} className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg text-sm hover:bg-muted disabled:opacity-40" />}>
                {emLote ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSignature className="w-4 h-4" />} Manifestar <ChevronDown className="w-3.5 h-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={() => manifestarLote("CIENCIA")}>Ciência da operação ({sel.size})</DropdownMenuItem>
                <DropdownMenuItem onClick={() => manifestarLote("CONFIRMACAO")}>Confirmar operação ({sel.size})</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-danger" onClick={() => manifestarLote("DESCONHECIMENTO")}>Desconhecer ({sel.size})</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          } />

        <div className="border border-border rounded-lg overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="w-8 px-2" />
                <th className="text-left px-3 py-2">Emissão</th><th className="text-left px-3 py-2">Número</th><th className="text-right px-3 py-2">Valor</th>
                <th className="text-left px-3 py-2">Emitente</th><th className="text-left px-3 py-2">Status</th><th className="text-left px-3 py-2">Manifestação</th>
                <th className="text-left px-3 py-2">Compra</th><th className="text-left px-3 py-2">Etiquetas</th>{varios && <th className="text-left px-3 py-2">Fonte</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notas === null && <tr><td colSpan={10} className="py-12 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></td></tr>}
              {notas !== null && lista.length === 0 && <tr><td colSpan={10} className="py-12 text-center text-muted-foreground">Nenhuma nota{config?.configurado ? "" : " — ligue a consulta ou importe XMLs"}.</td></tr>}
              {lista.map((n, idx) => {
                const cancelada = n.situacaoSefaz === "CANCELADA";
                const m = MANIF[n.manifestacao] ?? MANIF.PENDENTE;
                return (
                  <tr key={n.id} className={cn("group relative hover:bg-muted/40 cursor-pointer", sel.has(n.id) && "bg-info/5", cancelada && "opacity-60")} onClick={() => setAberta(idx)}>
                    <td className="px-2" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="rounded" checked={sel.has(n.id)} onChange={() => alternar(n.id)} /></td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">{dataBr(n.dataEmissao)}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap"><span className="font-medium">{n.numero ?? "—"}</span>{n.serie && <span className="text-xs text-muted-foreground"> / {n.serie}</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{fmt(n.valorTotal)}</td>
                    <td className="px-3 py-1.5">
                      <p className="text-foreground truncate max-w-[20rem]" title={n.emitenteNome}>{n.fornecedorNome ?? n.emitenteNome}</p>
                      <p className="text-xs text-muted-foreground">{cnpjFmt(n.emitenteCnpj)}{!n.fornecedorId && <span className="text-warning"> · não cadastrado</span>}</p>
                    </td>
                    <td className="px-3 py-1.5"><span className={cn("text-[10px] font-semibold rounded px-1.5 py-0.5 uppercase", cancelada ? "bg-danger/15 text-danger" : "bg-success/15 text-success")}>{cancelada ? "Cancelada" : n.situacaoSefaz ? n.situacaoSefaz.toLowerCase() : "autorizada"}</span></td>
                    <td className="px-3 py-1.5"><span className={cn("text-xs rounded px-1.5 py-0.5", m.cls)}>{m.label}</span></td>
                    <td className="px-3 py-1.5 text-xs">
                      {n.pedido ? <Link href={`/compras/compra/${n.pedido.numero}`} onClick={(e) => e.stopPropagation()} className="text-info hover:underline">{n.pedido.numero}</Link>
                        : <span className={n.statusVinculo === "NOVA" && !cancelada ? "text-warning" : "text-muted-foreground"}>{VINC[n.statusVinculo] ?? n.statusVinculo}</span>}
                      {n.entradas.length > 0 && <span className="text-muted-foreground"> · {n.entradas.map((e) => e.numero).join(", ")}</span>}
                    </td>
                    <td className="px-3 py-1.5 text-xs"><EtiquetasChips etiquetas={n.etiquetas} /></td>
                    {varios && <td className="px-3 py-1.5 text-xs whitespace-nowrap">{n.origem === "IMPORT_XML" ? "XML" : [n.encontradoFocusEm && "Focus", n.encontradoNuvemEm && "Nuvem"].filter(Boolean).join(" · ")}</td>}
                    <td className="p-0 w-0">
                      <AcoesLinha>
                        <AcaoLinhaBtn onClick={() => setAberta(idx)}><Eye className="w-3.5 h-3.5" /> Visualizar</AcaoLinhaBtn>
                        {n.temXml && <AcaoLinhaBtn onClick={() => window.open(`/api/fiscal/entrada/${n.id}/xml`, "_blank")}><Download className="w-3.5 h-3.5" /> XML</AcaoLinhaBtn>}
                        {config?.configurado && !cancelada && <AcaoLinhaBtn onClick={() => setManifAlvo({ nota: n, evento: "CONFIRMACAO" })}><FileSignature className="w-3.5 h-3.5" /> Confirmar</AcaoLinhaBtn>}
                        <AcaoLinhaBtn onClick={() => setVincAlvo(n)}><Link2 className="w-3.5 h-3.5" /> {n.pedido ? "Trocar pedido" : "Vincular pedido"}</AcaoLinhaBtn>
                        {n.statusVinculo === "IGNORADA"
                          ? <AcaoLinhaBtn onClick={() => patch(n, { statusVinculo: "NOVA" })}>Voltar p/ pendentes</AcaoLinhaBtn>
                          : !n.pedido && <AcaoLinhaBtn onClick={() => patch(n, { statusVinculo: "IGNORADA" })}>Ignorar</AcaoLinhaBtn>}
                      </AcoesLinha>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">A SEFAZ é consultada a cada hora (e quando você clica em “Buscar na SEFAZ”). Notas novas recebem “Ciência” automática para liberar o XML completo. A SEFAZ só entrega as notas dos últimos ~3 meses; as mais antigas entram por “Importar XMLs”.</p>
      </div>

      <DocumentoViewer tipo="recebida" ids={lista.map((n) => n.id)} indice={aberta} onIndice={setAberta} onFechar={() => setAberta(null)} onAlterado={carregar}
        acoesExtras={(d) => {
          const n = lista.find((x) => x.id === d.id);
          if (!n || !config?.configurado) return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}><FileSignature className="w-4 h-4 mr-1" /> Manifestar <ChevronDown className="w-3.5 h-3.5 ml-1" /></DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onClick={() => setManifAlvo({ nota: n, evento: "CONFIRMACAO" })}>Confirmar operação</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setManifAlvo({ nota: n, evento: "NAO_REALIZADA" })}>Operação não realizada…</DropdownMenuItem>
                <DropdownMenuItem className="text-danger" onClick={() => setManifAlvo({ nota: n, evento: "DESCONHECIMENTO" })}>Desconhecer a nota…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        }} />
      <ManifestarDialog alvo={manifAlvo} onFechar={() => setManifAlvo(null)} onFeito={(t) => { setManifAlvo(null); setMsg({ tipo: "ok", texto: t }); carregar(); }} />
      <VincularDialog nota={vincAlvo} onFechar={() => setVincAlvo(null)} onFeito={() => { setVincAlvo(null); carregar(); }} />
    </div>
  );
}

const TEXTO_EVENTO: Record<string, { titulo: string; desc: string; botao: string }> = {
  CONFIRMACAO: { titulo: "Confirmar operação", desc: "Informa à SEFAZ que a mercadoria/serviço foi recebido. É a manifestação final — use depois de conferir a entrega.", botao: "Confirmar" },
  NAO_REALIZADA: { titulo: "Operação não realizada", desc: "A empresa conhece a operação, mas ela não aconteceu (ex.: mercadoria devolvida/recusada). Exige justificativa.", botao: "Registrar" },
  DESCONHECIMENTO: { titulo: "Desconhecer a nota", desc: "A empresa não reconhece essa nota — protege contra nota emitida indevidamente no seu CNPJ. Não pode ser desfeito.", botao: "Desconhecer" },
};

function ManifestarDialog({ alvo, onFechar, onFeito }: { alvo: { nota: Nota; evento: string } | null; onFechar: () => void; onFeito: (texto: string) => void }) {
  const [just, setJust] = useState("");
  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState("");
  const [antes, setAntes] = useState(alvo);
  if (alvo !== antes) { setAntes(alvo); setJust(""); setErro(""); }
  const t = alvo ? TEXTO_EVENTO[alvo.evento] : null;
  async function enviar() {
    if (!alvo) return;
    setSaving(true); setErro("");
    const r = await fetch(`/api/fiscal/entrada/${alvo.nota.id}/manifestar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ evento: alvo.evento, justificativa: just || undefined }) });
    const j = await r.json().catch(() => ({}));
    setSaving(false);
    if (!r.ok) { setErro(j.error ?? "Falha na manifestação."); return; }
    onFeito(`Manifestação registrada na SEFAZ (NF ${alvo.nota.numero}).`);
  }
  return (
    <Dialog open={!!alvo} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{t?.titulo} — NF {alvo?.nota.numero}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t?.desc}</p>
        <p className="text-sm">{alvo?.nota.emitenteNome} · {fmt(alvo?.nota.valorTotal ?? null)}</p>
        {alvo?.evento === "NAO_REALIZADA" && <div><Label>Justificativa (mín. 15 caracteres)</Label><Textarea rows={3} value={just} onChange={(e) => setJust(e.target.value)} /></div>}
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter><Button variant="outline" onClick={onFechar}>Voltar</Button>
          <Button variant={alvo?.evento === "CONFIRMACAO" ? "default" : "destructive"} disabled={saving || (alvo?.evento === "NAO_REALIZADA" && just.trim().length < 15)} onClick={enviar}>{saving ? "Enviando…" : t?.botao}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type PcOpcao = { id: string; numero: string; fornecedor: { razaoSocial: string; nomeFantasia: string | null } | null; valorTotal?: number | string | null };

function VincularDialog({ nota, onFechar, onFeito }: { nota: Nota | null; onFechar: () => void; onFeito: () => void }) {
  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState<PcOpcao[]>([]);
  const [sel, setSel] = useState("");
  const [erro, setErro] = useState("");
  const [antes, setAntes] = useState(nota);
  if (nota !== antes) { setAntes(nota); setBusca(""); setSel(""); setErro(""); setOpcoes([]); }
  useEffect(() => {
    if (!nota) return;
    const t = setTimeout(() => {
      const q = busca.trim() || nota.fornecedorNome || nota.emitenteNome.split(" ")[0];
      fetch(`/api/suprimentos/pedidos-compra?search=${encodeURIComponent(q)}&limit=30`).then((r) => r.json()).then((j) => setOpcoes(j.data ?? j ?? [])).catch(() => setOpcoes([]));
    }, 250);
    return () => clearTimeout(t);
  }, [busca, nota]);
  async function salvar() {
    if (!nota || !sel) return;
    const r = await fetch(`/api/fiscal/entrada/${nota.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pedidoCompraId: sel }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Falha ao vincular."); return; }
    onFeito();
  }
  return (
    <Dialog open={!!nota} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Vincular NF {nota?.numero} a um pedido</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{nota?.emitenteNome} · {fmt(nota?.valorTotal ?? null)} · {dataBr(nota?.dataEmissao ?? null)}</p>
        <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pedido (número ou fornecedor)…" />
        <div className="max-h-72 overflow-auto border border-border rounded-lg divide-y divide-border">
          {opcoes.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground text-center">Nenhum pedido encontrado.</p>}
          {opcoes.map((p) => (
            <button key={p.id} onClick={() => setSel(p.id)} className={cn("w-full text-left px-3 py-2 text-sm hover:bg-muted/40", sel === p.id && "bg-info/10")}>
              <span className="font-medium">{p.numero}</span> <span className="text-muted-foreground">· {p.fornecedor?.nomeFantasia || p.fornecedor?.razaoSocial || "—"}</span>
              {p.valorTotal != null && <span className="float-right tabular-nums">{fmt(Number(p.valorTotal))}</span>}
            </button>
          ))}
        </div>
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter><Button variant="outline" onClick={onFechar}>Cancelar</Button><Button disabled={!sel} onClick={salvar}>Vincular</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

