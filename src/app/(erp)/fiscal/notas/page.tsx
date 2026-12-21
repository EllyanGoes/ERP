"use client";

// Notas emitidas (NF-e/NFC-e de saída): arquivo das notas da empresa —
// importadas do XML (emissor atual, contador, SEFAZ quando a empresa é
// transportadora) ou emitidas pelo ERP. Padrões do Qive: faixa de período com
// total, busca no conteúdo, seleção em lote (etiquetas, relatório, .zip),
// ações ao passar o mouse, visualizador com DANFE e "Notas faltantes".
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePersistedState } from "@/lib/use-persisted-state";
import ImportarXmlFiscal from "@/components/fiscal/ImportarXmlFiscal";
import DocumentoViewer from "@/components/fiscal/DocumentoViewer";
import ArquivoViewer, { type ArquivoVisualizavel } from "@/components/shared/ArquivoViewer";
import { AcaoLinhaBtn, AcoesLinha, AjudaBotao, Atualizando, BarraSelecao, useListaCache, BuscaConteudo, EtiquetasChips, TotalCompacto, cnpjFmt, useSelecao } from "@/components/fiscal/arquivo";
import FiltroPeriodo from "@/components/shared/FiltroPeriodo";
import { cn, parseDecimal } from "@/lib/utils";
import { Download, Eye, FileSearch, FileText, Loader2, Plus, RefreshCw, Send, Trash2 } from "lucide-react";

type Nota = {
  id: string; modelo: string; serie: number; numero: number | null; status: string; ambiente: string; dataEmissao: string; dataAutorizacao: string | null;
  chave: string | null; naturezaOperacao: string; destinatario: string; destinatarioDoc: string | null; vTotal: number; motivoRejeicao: string | null;
  pedido: { id: string; numero: string } | null; temDanfe: boolean; temXml: boolean; origem: string; etiquetas: string[];
};
type Operacao = { id: string; codigo: string; descricao: string };

const STATUS: Record<string, { label: string; cls: string }> = {
  EM_DIGITACAO: { label: "Rascunho", cls: "bg-muted text-muted-foreground" },
  ENVIANDO: { label: "Enviando…", cls: "bg-info/15 text-info" },
  AUTORIZADA: { label: "Autorizada", cls: "bg-success/15 text-success" },
  REJEITADA: { label: "Rejeitada", cls: "bg-danger/15 text-danger" },
  DENEGADA: { label: "Denegada", cls: "bg-danger/15 text-danger" },
  CANCELADA: { label: "Cancelada", cls: "bg-muted text-muted-foreground line-through" },
  ERRO: { label: "Erro de envio", cls: "bg-warning/15 text-warning" },
};
const fmt = (v: number | null | undefined) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";

async function api(url: string, method = "GET", body?: unknown) {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, data: j.data, error: j.error as string | undefined };
}

export default function NotasEmitidasPage() {
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [operacoes, setOperacoes] = useState<Operacao[]>([]);
  const [config, setConfig] = useState<{ ambiente: string; provedor: string } | null>(null);
  const [periodo, setPeriodo] = useState<{ quantidade: number; valor: number } | null>(null);
  const [status, setStatus] = usePersistedState("fiscal-notas:status", "");
  const [de, setDe] = usePersistedState("fiscal-notas:de", "");
  const [ate, setAte] = usePersistedState("fiscal-notas:ate", "");
  const [campo, setCampo] = usePersistedState("fiscal-notas:campo", "principal");
  const [busca, setBusca] = usePersistedState("fiscal-notas:busca", "");
  const [etiqueta, setEtiqueta] = usePersistedState("fiscal-notas:etiqueta", "");
  const [nova, setNova] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null); // emissão pelo ERP (rascunho/acompanhamento)
  // Vindo do PDV (?pedido=<id>&numero=PV-…): abre a nova NF-e com o pedido escolhido.
  // ?nota=<id>: abre a emissão/acompanhamento dessa nota.
  const [doPdv, setDoPdv] = useState<{ pedidoId: string; numero: string } | null>(null);
  // Aberto do PDV (popup=1 com nova/nota/pedido): só a janela, sem a lista por trás;
  // fechar a janela fecha o popup do PDV.
  const [soDialogo, setSoDialogo] = useState(false);
  const fecharDoPdv = () => { if (soDialogo) window.parent?.postMessage({ tipo: "pdv-fiscal-fechar" }, window.location.origin); };
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("popup") === "1" && (sp.get("nova") === "1" || sp.get("nota") || sp.get("pedido"))) setSoDialogo(true);
    const pedidoId = sp.get("pedido");
    if (pedidoId) setDoPdv({ pedidoId, numero: sp.get("numero") ?? "" });
    const notaId = sp.get("nota");
    if (notaId) setAberta(notaId);
    if (sp.get("nova") === "1") setNova(true); // PDV › Fiscal › Nova NF-e
  }, []);

  const [visual, setVisual] = useState<number | null>(null); // visualizador (DANFE)
  const [faltantes, setFaltantes] = useState(false);
  const [pdf, setPdf] = useState<ArquivoVisualizavel | null>(null); // NFS-e: PDF em popup
  const [erro, setErro] = useState("");
  const { sel, setSel, alternar } = useSelecao(`${status}|${de}|${ate}|${busca}|${campo}|${etiqueta}`);

  // Lista com cache (mostra a última resposta na hora e revalida em 2º plano).
  const { buscar, atualizando, temCache } = useListaCache<{ data: Nota[]; operacoes?: Operacao[]; config?: { ambiente: string; provedor: string } | null; periodo?: { quantidade: number; valor: number } | null }>();
  const urlLista = useMemo(() => {
    const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(busca.trim() ? { q: busca.trim(), campo } : {}), ...(de ? { de } : {}), ...(ate ? { ate } : {}), ...(etiqueta ? { etiqueta } : {}) });
    return `/api/fiscal/notas?${qs}`;
  }, [status, busca, campo, de, ate, etiqueta]);
  const carregar = useCallback(() => buscar(urlLista,
    (j) => { setErro(""); setNotas(j.data); setOperacoes(j.operacoes ?? []); setConfig(j.config ?? null); setPeriodo(j.periodo ?? null); },
    (e) => { setErro(e); setNotas((n) => n ?? []); }), [buscar, urlLista]);
  useEffect(() => { const t = setTimeout(carregar, temCache(urlLista) ? 0 : 250); return () => clearTimeout(t); }, [carregar, temCache, urlLista]);

  useEffect(() => {
    if (!doPdv || operacoes.length === 0) return;
    setNova(true);
    window.history.replaceState(null, "", window.location.pathname);
  }, [doPdv, operacoes.length]);

  const lista = notas ?? [];
  const comXml = lista.filter((n) => n.temXml && n.modelo !== "NFSE");
  const verPdf = (n: Nota) => setPdf({ url: `/api/fiscal/notas/${n.id}/arquivo?tipo=danfe`, nome: `${n.modelo === "NFSE" ? "NFSe" : "NFe"}-${n.numero ?? ""}.pdf`, tipo: "application/pdf" });
  const abrir = (n: Nota) => { if (n.modelo === "NFSE") { if (n.temDanfe) verPdf(n); return; } const i = comXml.findIndex((x) => x.id === n.id); if (i >= 0) setVisual(i); else setAberta(n.id); };
  if (soDialogo) return (
    <div className="p-6">
      {notas !== null && operacoes.length === 0 && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground">Para emitir, cadastre antes uma operação fiscal no ERP (Fiscal › Operações Fiscais).</p>
      )}
      <NovaNotaDialog open={nova} operacoes={operacoes} inicial={doPdv} onFechar={() => { setNova(false); setDoPdv(null); fecharDoPdv(); }} onCriada={(id) => { setNova(false); setDoPdv(null); carregar(); setAberta(id); }} />
      <NotaDialog id={aberta} onFechar={() => { setAberta(null); fecharDoPdv(); }} />
    </div>
  );
  return (
    <div>
      <PageHeader title="Notas emitidas"
        actions={<div className="flex gap-2">
          <AjudaBotao>
            <p>Arquivo das NF-e/NFC-e/NFS-e de saída da empresa — importadas do XML, emitidas pelo ERP ou (NFS-e) vindas sozinhas da Asaas quando a empresa tem a integração.</p>
            <p>A SEFAZ não fornece a lista das notas que a própria empresa emitiu: elas ficam no sistema que as emitiu. Exporte os XMLs desse emissor (ou peça ao contador) e use <b className="text-foreground">Importar XMLs</b> — o ERP separa sozinho emitidas, recebidas, CT-e e cancelamentos.</p>
            <p>Notas em que a empresa também é a transportadora chegam sozinhas pela SEFAZ. <b className="text-foreground">Notas faltantes</b> mostra os buracos na numeração (XMLs que ainda faltam importar).</p>
          </AjudaBotao>
          {operacoes.length > 0 && <Button variant="outline" onClick={() => setNova(true)}><Plus className="w-4 h-4 mr-1.5" /> Nova NF-e</Button>}
          <ImportarXmlFiscal onConcluido={carregar} variant="default" />
        </div>} />
      <div className="px-8 pb-8 space-y-3">
        {config?.ambiente === "HOMOLOGACAO" && operacoes.length > 0 && (
          <p className="text-sm rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-foreground">Ambiente de <b>homologação</b>: notas emitidas pelo ERP são de teste, sem valor fiscal.</p>
        )}
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {doPdv && notas !== null && operacoes.length === 0 && (
          <p className="text-sm rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-foreground">Para emitir a nota do pedido {doPdv.numero}, cadastre antes uma operação fiscal em Fiscal → Operações Fiscais.</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <BuscaConteudo campo={campo} onCampo={setCampo} q={busca} onQ={setBusca} placeholderPrincipal="Número, destinatário ou chave…" />
          <SelectMenu value={status} onChange={setStatus} className="w-48" options={[{ value: "", label: "Todas as situações" }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
          <Input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Etiqueta…" className="w-32 h-9" />
          <FiltroPeriodo rotulo="Emissão" de={de} ate={ate} onChange={(d, a) => { setDe(d); setAte(a); }} />
        </div>
        <BarraSelecao tipo="emitida" linhas={lista} selecionados={sel} onSelecionar={setSel} onAtualizar={carregar} nomeArquivo="notas-emitidas"
          xmlDe={(n) => n.temXml ? { nome: `NFe${n.chave ?? n.numero}.xml`, href: `/api/fiscal/notas/${n.id}/arquivo?tipo=xml` } : null}
          colunasRelatorio={[
            { titulo: "Emissão", valor: (n) => dataBr(n.dataEmissao) }, { titulo: "Número", valor: (n) => n.numero }, { titulo: "Série", valor: (n) => n.serie },
            { titulo: "Destinatário", valor: (n) => n.destinatario }, { titulo: "CPF/CNPJ", valor: (n) => cnpjFmt(n.destinatarioDoc) }, { titulo: "Natureza", valor: (n) => n.naturezaOperacao },
            { titulo: "Valor", valor: (n) => n.vTotal }, { titulo: "Situação", valor: (n) => STATUS[n.status]?.label ?? n.status }, { titulo: "Pedido", valor: (n) => n.pedido?.numero ?? "" },
            { titulo: "Etiquetas", valor: (n) => n.etiquetas.join(", ") }, { titulo: "Chave", valor: (n) => n.chave },
          ]}
          extras={<button onClick={() => setFaltantes(true)} title="Notas faltantes na numeração" className="flex items-center h-8 px-1.5 rounded-lg text-sm hover:bg-muted"><FileSearch className="w-4 h-4" /></button>}
          direita={<span className="ml-auto flex items-center gap-2"><Atualizando ativo={atualizando && notas !== null} /><TotalCompacto quantidade={periodo?.quantidade ?? null} valor={periodo?.valor ?? null} rotulo="autorizadas" /></span>} />
        <div className="border border-border rounded-lg overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr><th className="w-8 px-2" /><th className="text-left px-3 py-2">Emissão</th><th className="text-left px-3 py-2">Número</th><th className="text-right px-3 py-2">Valor</th><th className="text-left px-3 py-2">Destinatário</th><th className="text-left px-3 py-2">Natureza</th><th className="text-left px-3 py-2">Status</th><th className="text-left px-3 py-2">Pedido / origem</th><th className="text-left px-3 py-2">Etiquetas</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notas === null && <tr><td colSpan={9} className="py-12 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></td></tr>}
              {notas !== null && lista.length === 0 && <tr><td colSpan={9} className="py-12 text-center text-muted-foreground">Nenhuma nota no período/filtro.</td></tr>}
              {lista.map((n) => {
                const s = STATUS[n.status] ?? STATUS.EM_DIGITACAO;
                return (
                  <tr key={n.id} className={cn("group relative hover:bg-muted/40 cursor-pointer", sel.has(n.id) && "bg-info/5")} onClick={() => abrir(n)}>
                    <td className="px-2" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="rounded" checked={sel.has(n.id)} onChange={() => alternar(n.id)} /></td>
                    <td className="px-3 py-1.5 text-muted-foreground whitespace-nowrap">{dataBr(n.dataEmissao)}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap font-medium">{n.modelo === "NFSE" && <span className="mr-1 text-[10px] rounded bg-info/15 text-info px-1 py-0.5 font-normal">NFS-e</span>}{n.numero ?? "—"}<span className="text-xs text-muted-foreground font-normal">{n.numero ? ` / ${n.serie}` : ""}</span>{n.ambiente === "HOMOLOGACAO" && <span className="ml-1 text-[10px] text-warning">teste</span>}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmt(n.vTotal)}</td>
                    <td className="px-3 py-1.5"><p className="truncate max-w-[20rem]">{n.destinatario}</p><p className="text-xs text-muted-foreground">{cnpjFmt(n.destinatarioDoc)}</p></td>
                    <td className="px-3 py-1.5 text-xs text-muted-foreground">{n.naturezaOperacao}</td>
                    <td className="px-3 py-1.5"><span className={cn("text-xs rounded px-1.5 py-0.5", s.cls)} title={n.motivoRejeicao ?? undefined}>{s.label}</span></td>
                    <td className="px-3 py-1.5 text-xs">{n.pedido?.numero ?? (n.origem === "IMPORTADA" ? <span className="text-muted-foreground">XML importado</span> : n.origem === "ASAAS" ? <span className="text-muted-foreground">Asaas</span> : "—")}</td>
                    <td className="px-3 py-1.5 text-xs"><EtiquetasChips etiquetas={n.etiquetas} /></td>
                    <td className="p-0 w-0">
                      <AcoesLinha>
                        <AcaoLinhaBtn onClick={() => abrir(n)}><Eye className="w-3.5 h-3.5" /> Visualizar</AcaoLinhaBtn>
                        {n.temXml && <AcaoLinhaBtn onClick={() => window.open(`/api/fiscal/notas/${n.id}/arquivo?tipo=xml`, "_blank")}><Download className="w-3.5 h-3.5" /> XML</AcaoLinhaBtn>}
                        {n.temDanfe && <AcaoLinhaBtn onClick={() => verPdf(n)}><FileText className="w-3.5 h-3.5" /> {n.modelo === "NFSE" ? "Nota (PDF)" : "DANFE (PDF)"}</AcaoLinhaBtn>}
                        {n.origem === "ERP" && <AcaoLinhaBtn onClick={() => setAberta(n.id)}><Send className="w-3.5 h-3.5" /> Emissão</AcaoLinhaBtn>}
                      </AcoesLinha>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {pdf && <ArquivoViewer arquivo={pdf} onClose={() => setPdf(null)} />}
      <DocumentoViewer tipo="emitida" ids={comXml.map((n) => n.id)} indice={visual} onIndice={setVisual} onFechar={() => setVisual(null)} onAlterado={carregar} />
      <NovaNotaDialog open={nova} operacoes={operacoes} inicial={doPdv} onFechar={() => { setNova(false); setDoPdv(null); }} onCriada={(id) => { setNova(false); setDoPdv(null); carregar(); setAberta(id); }} />
      <NotaDialog id={aberta} onFechar={() => { setAberta(null); carregar(); }} />
      <FaltantesDialog open={faltantes} onFechar={() => setFaltantes(false)} />
    </div>
  );
}

type Faltante = { modelo: string; serie: number; menor: number; maior: number; total: number; faltam: number; faixas: { de: number; ate: number; entre: [string, string] }[] };

function FaltantesDialog({ open, onFechar }: { open: boolean; onFechar: () => void }) {
  const [data, setData] = useState<Faltante[] | null>(null);
  useEffect(() => { if (open) { setData(null); fetch("/api/fiscal/notas/faltantes").then((r) => r.json()).then((j) => setData(j.data ?? [])).catch(() => setData([])); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Notas faltantes na numeração</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Números entre a menor e a maior nota guardada de cada série que não estão no arquivo — XML ainda não importado, ou nota inutilizada/não usada.</p>
        {!data && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
        {data?.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma nota emitida no arquivo ainda.</p>}
        {data?.map((g) => (
          <div key={`${g.modelo}-${g.serie}`} className="rounded-lg border border-border p-3 space-y-2">
            <p className="text-sm"><b>{g.modelo === "NFCE" ? "NFC-e" : g.modelo === "NFSE" ? "NFS-e" : "NF-e"} série {g.serie}</b> · do nº {g.menor} ao {g.maior} · {g.total} no arquivo · {g.faltam ? <span className="text-warning font-medium">{g.faltam} faltando</span> : <span className="text-success">sequência completa</span>}</p>
            {g.faixas.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {g.faixas.map((f) => <span key={f.de} className="rounded bg-warning/10 text-warning px-2 py-0.5 text-xs" title={`Entre ${dataBr(f.entre[0])} e ${dataBr(f.entre[1])}`}>{f.de === f.ate ? f.de : `${f.de}–${f.ate}`}</span>)}
              </div>
            )}
          </div>
        ))}
        <DialogFooter><Button onClick={onFechar}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type PedidoOpcao = { id: string; numero: string; valorTotal: number; dataEmissao: string; cliente: { razaoSocial: string; nomeFantasia: string | null }; notas: { numero: number | null; status: string }[] };

function NovaNotaDialog({ open, operacoes, inicial, onFechar, onCriada }: { open: boolean; operacoes: Operacao[]; inicial?: { pedidoId: string; numero: string } | null; onFechar: () => void; onCriada: (id: string) => void }) {
  const [busca, setBusca] = usePersistedState("fiscal-notas:busca", "");
  const [pedidos, setPedidos] = useState<PedidoOpcao[]>([]);
  const [pedidoId, setPedidoId] = useState("");
  const [operacaoId, setOperacaoId] = useState("");
  const [erro, setErro] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setBusca(inicial?.numero ?? ""); setPedidoId(inicial?.pedidoId ?? ""); setErro(""); setOperacaoId(operacoes.find((o) => o.codigo === "VENDA")?.id ?? operacoes[0]?.id ?? ""); } }, [open, operacoes, inicial]);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => { fetch(`/api/fiscal/notas?buscarPedidos=${encodeURIComponent(busca)}`).then((r) => r.json()).then((j) => setPedidos(j.data ?? [])).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [busca, open]);
  async function criar() {
    setSaving(true); setErro("");
    const r = await api("/api/fiscal/notas", "POST", { pedidoVendaId: pedidoId, operacaoFiscalId: operacaoId });
    setSaving(false);
    if (!r.ok) { setErro(r.error ?? "Falha ao criar."); return; }
    onCriada(r.data.id);
  }
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Nova NF-e a partir do pedido de venda</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label>Operação fiscal</Label>
            <SelectMenu value={operacaoId} onChange={setOperacaoId} placeholder={operacoes.length ? "Escolha…" : "Nenhuma operação cadastrada"} options={operacoes.map((o) => ({ value: o.id, label: `${o.codigo} — ${o.descricao}` }))} />
          </div>
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pedido (número ou cliente)…" />
          <div className="max-h-80 overflow-auto border border-border rounded-lg divide-y divide-border">
            {pedidos.length === 0 && <p className="px-3 py-4 text-sm text-center text-muted-foreground">Nenhum pedido confirmado encontrado.</p>}
            {pedidos.map((p) => (
              <button key={p.id} onClick={() => setPedidoId(p.id)} className={cn("w-full text-left px-3 py-2 text-sm hover:bg-muted/40", pedidoId === p.id && "bg-info/10")}>
                <span className="font-medium">{p.numero}</span> <span className="text-muted-foreground">· {p.cliente.nomeFantasia || p.cliente.razaoSocial} · {dataBr(p.dataEmissao)}</span>
                <span className="float-right tabular-nums">{fmt(p.valorTotal)}</span>
                {p.notas.length > 0 && <span className="block text-xs text-warning">Já tem nota: {p.notas.map((n) => `${n.numero ?? "rascunho"} (${STATUS[n.status]?.label ?? n.status})`).join(", ")}</span>}
              </button>
            ))}
          </div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onFechar}>Cancelar</Button><Button onClick={criar} disabled={!pedidoId || !operacaoId || saving}>{saving ? "Criando…" : "Criar rascunho"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type LinhaEdit = { id: string; codigo: string; descricao: string; unidade: string; qtd: string; unit: string; desconto: number; vDesconto: number };
const num4 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 10, useGrouping: false });

type Detalhe = {
  id: string; serie: number; numero: number | null; status: string; ambiente: string; naturezaOperacao: string; chave: string | null; protocolo: string | null;
  motivoRejeicao: string | null; codigoRejeicao: string | null; observacoes: string | null; dataAutorizacao: string | null;
  destSnapshot: { nome: string; cpfCnpj: string | null; ie: string | null; indIE: number; endereco: { logradouro: string; numero: string; bairro: string; municipio: string; uf: string; cep: string; codigoMunicipioIBGE: string } | null };
  itens: { id: string; ordem: number; codigo: string; descricao: string; ncm: string; cfop: string; cstIcms: string | null; unidade: string; quantidade: number; vUnitario: number; vDesconto: number; vTotal: number; aliqIcms: number | null; vIcms: number | null; vIpi: number | null; vPis: number | null; vCofins: number | null }[];
  eventos: { id: string; tipo: string; status: string; justificativa: string | null; correcao: string | null; dataEvento: string; sequencia: number }[];
  totais: { vProdutos: number; vDesconto: number; vFrete: number; vIcms: number; vIpi: number; vPis: number; vCofins: number; vTotal: number };
  pendencias: string[]; pedido: { id: string; numero: string } | null; xmlUrl: string | null; danfeUrl: string | null; origem: string;
};

function NotaDialog({ id, onFechar }: { id: string | null; onFechar: () => void }) {
  const [n, setN] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [evento, setEvento] = useState<"cancelar" | "cce" | null>(null);
  const [texto, setTexto] = useState("");
  const [obs, setObs] = useState("");
  // Itens em edição (texto, como digitado). Valores da nota são só fiscais.
  const [linhas, setLinhas] = useState<LinhaEdit[] | null>(null);
  const [freteTxt, setFreteTxt] = useState("");

  const carregar = useCallback(async () => {
    if (!id) return;
    const r = await api(`/api/fiscal/notas/${id}`);
    if (!r.ok) { setErro(r.error ?? "Falha ao carregar."); return; }
    setN(r.data); setObs(r.data.observacoes ?? ""); setLinhas(null);
  }, [id]);
  useEffect(() => { setN(null); setErro(""); setEvento(null); carregar(); }, [carregar]);
  // Enquanto "Enviando…", consulta a cada 4 s.
  useEffect(() => {
    if (n?.status !== "ENVIANDO" || !id) return;
    const t = setTimeout(async () => { await api(`/api/fiscal/notas/${id}`, "POST", { acao: "atualizar" }); carregar(); }, 4000);
    return () => clearTimeout(t);
  }, [n, id, carregar]);

  async function acao(a: string, extra: Record<string, unknown> = {}) {
    if (!id) return;
    setBusy(a); setErro("");
    const r = await api(`/api/fiscal/notas/${id}`, "POST", { acao: a, ...extra });
    setBusy(null);
    if (!r.ok) setErro(r.error ?? "Falha.");
    else if (a === "cancelar" || a === "cce") { setEvento(null); setTexto(""); }
    carregar();
  }
  async function excluir() {
    if (!id) return;
    const r = await api(`/api/fiscal/notas/${id}`, "DELETE");
    if (!r.ok) { setErro(r.error ?? "Falha."); return; }
    onFechar();
  }

  const editavel = n && ["EM_DIGITACAO", "REJEITADA", "ERRO"].includes(n.status);
  const podeEditarItens = !!n && ["EM_DIGITACAO", "REJEITADA"].includes(n.status);
  const editarItens = () => {
    if (!n) return;
    setLinhas(n.itens.map((i) => ({ id: i.id, codigo: i.codigo, descricao: i.descricao, unidade: i.unidade, qtd: num4(i.quantidade), unit: num4(i.vUnitario), desconto: i.vDesconto, vDesconto: i.vDesconto })));
    setFreteTxt(n.totais.vFrete ? String(n.totais.vFrete).replace(".", ",") : "");
  };
  const mudarLinha = (k: number, campo: keyof LinhaEdit, v: string) => setLinhas((ls) => ls && ls.map((l, j) => (j === k ? { ...l, [campo]: v } : l)));
  async function salvarItens() {
    if (!linhas) return;
    await acao("itens", {
      itens: linhas.map((l) => ({ id: l.id, descricao: l.descricao, unidade: l.unidade, quantidade: parseDecimal(l.qtd), vUnitario: parseDecimal(l.unit), vDesconto: l.vDesconto })),
      vFrete: parseDecimal(freteTxt) || 0,
    });
  }
  const s = n ? STATUS[n.status] ?? STATUS.EM_DIGITACAO : null;
  const d = n?.destSnapshot;
  return (
    <Dialog open={!!id} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-[min(96vw,1100px)] max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2">
          <FileText className="w-4 h-4" /> NF-e {n?.numero ? `${n.numero} / ${n.serie}` : "(rascunho)"}
          {s && <span className={cn("text-xs rounded px-1.5 py-0.5 font-normal", s.cls)}>{s.label}</span>}
          {n?.ambiente === "HOMOLOGACAO" && <span className="text-xs text-warning font-normal">homologação</span>}
        </DialogTitle></DialogHeader>
        {!n && !erro && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
        {erro && <p className="text-sm text-danger bg-danger/10 rounded-lg px-3 py-2 whitespace-pre-wrap">{erro}</p>}
        {n && d && (
          <div className="space-y-4 text-sm">
            {n.motivoRejeicao && ["REJEITADA", "DENEGADA", "ERRO"].includes(n.status) && (
              <p className="rounded-lg bg-danger/10 text-danger px-3 py-2">{n.codigoRejeicao ? `[${n.codigoRejeicao}] ` : ""}{n.motivoRejeicao}</p>
            )}
            {n.pendencias.length > 0 && (
              <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2">
                <p className="font-medium text-foreground mb-1">Falta para emitir</p>
                <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">{n.pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-lg border border-border p-3 md:col-span-2">
                <p className="text-xs text-muted-foreground">Destinatário</p>
                <p className="font-medium">{d.nome}</p>
                <p className="text-xs text-muted-foreground">{d.cpfCnpj ?? "sem CPF/CNPJ"}{d.ie ? ` · IE ${d.ie}` : d.indIE === 9 ? " · não contribuinte" : d.indIE === 2 ? " · isento" : ""}</p>
                <p className="text-xs text-muted-foreground">{d.endereco ? `${d.endereco.logradouro}, ${d.endereco.numero} — ${d.endereco.bairro} — ${d.endereco.municipio}/${d.endereco.uf} — CEP ${d.endereco.cep}${d.endereco.codigoMunicipioIBGE ? ` (IBGE ${d.endereco.codigoMunicipioIBGE})` : ""}` : "sem endereço"}</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted-foreground">Operação</p>
                <p className="font-medium">{n.naturezaOperacao}</p>
                {n.pedido && <p className="text-xs text-muted-foreground">Pedido {n.pedido.numero}</p>}
                {n.chave && <p className="text-[11px] text-muted-foreground font-mono break-all mt-1">{n.chave}</p>}
              </div>
            </div>
            {linhas ? (
              <div className="space-y-2 rounded-lg border border-info/40 bg-info/5 p-3">
                <p className="text-xs text-muted-foreground">Os valores da nota são só fiscais: mudar unidade, quantidade ou preço aqui <b className="text-foreground">não altera</b> o pedido, o estoque nem o financeiro. Os tributos são recalculados ao salvar.</p>
                <div className="overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground"><tr>
                      <th className="text-left px-1 py-1">#</th><th className="text-left px-1 py-1">Descrição na nota</th><th className="text-left px-1 py-1 w-20">Unidade</th>
                      <th className="text-right px-1 py-1 w-28">Quantidade</th><th className="text-right px-1 py-1 w-32">Valor unitário</th><th className="text-right px-1 py-1 w-28">Total</th><th className="w-8" />
                    </tr></thead>
                    <tbody>
                      {linhas.map((l, k) => {
                        const tot = parseDecimal(l.qtd) * parseDecimal(l.unit);
                        return (
                          <tr key={l.id}>
                            <td className="px-1 py-1 text-muted-foreground">{k + 1}</td>
                            <td className="px-1 py-1"><Input className="h-8 text-xs" value={l.descricao} onChange={(e) => mudarLinha(k, "descricao", e.target.value)} maxLength={120} /></td>
                            <td className="px-1 py-1"><Input className="h-8 text-xs uppercase" value={l.unidade} onChange={(e) => mudarLinha(k, "unidade", e.target.value)} maxLength={6} /></td>
                            <td className="px-1 py-1"><Input className="h-8 text-xs text-right tabular-nums" inputMode="decimal" value={l.qtd} onChange={(e) => mudarLinha(k, "qtd", e.target.value)} /></td>
                            <td className="px-1 py-1"><Input className="h-8 text-xs text-right tabular-nums" inputMode="decimal" value={l.unit} onChange={(e) => mudarLinha(k, "unit", e.target.value)} /></td>
                            <td className="px-1 py-1 text-right tabular-nums">{fmt(Math.round(tot * 100) / 100)}</td>
                            <td className="px-1 py-1">{linhas.length > 1 && <button type="button" title="Tirar da nota" className="text-muted-foreground hover:text-danger" onClick={() => setLinhas((ls) => ls && ls.filter((_, j) => j !== k))}><Trash2 className="w-3.5 h-3.5" /></button>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <Label className="text-xs">Frete na nota</Label>
                  <Input className="h-8 w-28 text-xs text-right" inputMode="decimal" value={freteTxt} onChange={(e) => setFreteTxt(e.target.value)} placeholder="0,00" />
                  <span className="text-sm font-semibold">Total {fmt(Math.round((linhas.reduce((t, l) => t + parseDecimal(l.qtd) * parseDecimal(l.unit) - l.vDesconto, 0) + (parseDecimal(freteTxt) || 0)) * 100) / 100)}</span>
                  <Button variant="outline" size="sm" onClick={() => setLinhas(null)} disabled={!!busy}>Descartar</Button>
                  <Button size="sm" onClick={salvarItens} disabled={!!busy}>{busy === "itens" ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null} Salvar itens</Button>
                </div>
              </div>
            ) : (
            <div className="border border-border rounded-lg overflow-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted text-muted-foreground"><tr>
                  <th className="text-left px-2 py-1.5">#</th><th className="text-left px-2 py-1.5">Produto</th><th className="text-left px-2 py-1.5">NCM</th><th className="text-left px-2 py-1.5">CFOP</th><th className="text-left px-2 py-1.5">CST</th>
                  <th className="text-right px-2 py-1.5">Qtd</th><th className="text-right px-2 py-1.5">Unit.</th><th className="text-right px-2 py-1.5">Total</th><th className="text-right px-2 py-1.5">ICMS</th><th className="text-right px-2 py-1.5">IPI</th><th className="text-right px-2 py-1.5">PIS/COFINS</th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {n.itens.map((i) => (
                    <tr key={i.id}>
                      <td className="px-2 py-1">{i.ordem}</td>
                      <td className="px-2 py-1"><span className="text-muted-foreground">{i.codigo}</span> {i.descricao}</td>
                      <td className={cn("px-2 py-1 font-mono", i.ncm.length !== 8 && "text-danger")}>{i.ncm || "falta"}</td>
                      <td className={cn("px-2 py-1 font-mono", !i.cfop && "text-danger")}>{i.cfop || "falta"}</td>
                      <td className="px-2 py-1 font-mono">{i.cstIcms ?? "—"}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{i.quantidade.toLocaleString("pt-BR")} {i.unidade}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{fmt(i.vUnitario)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{fmt(i.vTotal)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{i.vIcms != null ? `${fmt(i.vIcms)}${i.aliqIcms != null ? ` (${i.aliqIcms}%)` : ""}` : "—"}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{i.vIpi != null ? fmt(i.vIpi) : "—"}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{i.vPis != null || i.vCofins != null ? `${fmt(i.vPis ?? 0)} / ${fmt(i.vCofins ?? 0)}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            {podeEditarItens && !linhas && (
              <div className="flex justify-end"><Button variant="outline" size="sm" onClick={editarItens}>Editar itens da nota</Button></div>
            )}
            <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-xs text-muted-foreground">
              <span>Produtos {fmt(n.totais.vProdutos)}</span>{n.totais.vDesconto > 0 && <span>Desconto {fmt(n.totais.vDesconto)}</span>}{n.totais.vFrete > 0 && <span>Frete {fmt(n.totais.vFrete)}</span>}
              <span>ICMS {fmt(n.totais.vIcms)}</span><span>IPI {fmt(n.totais.vIpi)}</span><span>PIS {fmt(n.totais.vPis)}</span><span>COFINS {fmt(n.totais.vCofins)}</span>
              <span className="text-foreground font-semibold text-sm">Total {fmt(n.totais.vTotal)}</span>
            </div>
            <div className="space-y-1.5">
              <Label>Informações complementares</Label>
              <Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} disabled={!editavel} onBlur={() => editavel && obs !== (n.observacoes ?? "") && acao("observacoes", { observacoes: obs })} />
            </div>
            {n.eventos.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Eventos</p>
                {n.eventos.map((e) => <p key={e.id} className="text-xs">{new Date(e.dataEvento).toLocaleString("pt-BR")} · {e.tipo === "CANCELAMENTO" ? "Cancelamento" : `Carta de correção ${e.sequencia}`} · {e.status === "REGISTRADO" ? "registrado" : "rejeitado"} — {e.justificativa ?? e.correcao}</p>)}
              </div>
            )}
            {evento && (
              <div className="rounded-lg border border-border p-3 space-y-2">
                <Label>{evento === "cancelar" ? "Justificativa do cancelamento (mín. 15 caracteres; até 24 h da autorização)" : "Texto da carta de correção (não corrige valores, impostos, destinatário nem datas)"}</Label>
                <Textarea rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEvento(null)}>Voltar</Button>
                  <Button size="sm" variant={evento === "cancelar" ? "destructive" : "default"} disabled={texto.trim().length < 15 || !!busy} onClick={() => acao(evento, evento === "cancelar" ? { justificativa: texto } : { correcao: texto })}>
                    {busy === evento ? "Enviando…" : evento === "cancelar" ? "Cancelar na SEFAZ" : "Registrar CC-e"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {n && (
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <div className="flex gap-2">
              {n.status === "EM_DIGITACAO" && !n.numero && <Button variant="ghost" size="sm" className="text-danger" onClick={excluir}><Trash2 className="w-3.5 h-3.5 mr-1" /> Excluir rascunho</Button>}
              {editavel && <Button variant="outline" size="sm" disabled={!!busy} onClick={() => acao("recarregar")} title="Puxa de novo os dados do cliente e dos produtos e refaz os tributos">{busy === "recarregar" ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <RefreshCw className="w-3.5 h-3.5 mr-1" />} Atualizar cadastros e tributos</Button>}
            </div>
            <div className="flex gap-2">
              {n.danfeUrl && <a href={`/api/fiscal/notas/${n.id}/arquivo?tipo=danfe`} target="_blank" rel="noreferrer"><Button variant="outline" size="sm"><Download className="w-3.5 h-3.5 mr-1" /> DANFE</Button></a>}
              {n.xmlUrl && <a href={`/api/fiscal/notas/${n.id}/arquivo?tipo=xml`}><Button variant="outline" size="sm"><Download className="w-3.5 h-3.5 mr-1" /> XML</Button></a>}
              {["ENVIANDO", "AUTORIZADA"].includes(n.status) && n.origem !== "IMPORTADA" && <Button variant="outline" size="sm" disabled={!!busy} onClick={() => acao("atualizar")}>{busy === "atualizar" ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <RefreshCw className="w-3.5 h-3.5 mr-1" />} Consultar SEFAZ</Button>}
              {n.status === "AUTORIZADA" && n.origem !== "IMPORTADA" && <>
                <Button variant="outline" size="sm" onClick={() => { setEvento("cce"); setTexto(""); }}>Carta de correção</Button>
                <Button variant="outline" size="sm" className="text-danger" onClick={() => { setEvento("cancelar"); setTexto(""); }}>Cancelar nota</Button>
              </>}
              {editavel && <Button size="sm" disabled={!!busy || n.pendencias.length > 0 || !!linhas} title={linhas ? "Salve ou descarte a edição dos itens antes" : undefined} onClick={() => acao("emitir")}>{busy === "emitir" ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Send className="w-3.5 h-3.5 mr-1" />} {n.status === "EM_DIGITACAO" ? "Emitir NF-e" : "Reenviar"}</Button>}
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
