"use client";

// NF da compra (abas Pedido e Entrada da página da compra): mostra a NF
// vinculada e o botão "Vincular NF" com dois caminhos —
//  • "Já está no radar fiscal": notas recebidas da SEFAZ (DocumentoFiscalRecebido),
//    pré-filtradas pelo CNPJ do fornecedor e ordenadas por valor/data;
//  • "Chegou fisicamente (papel)": número, série, chave (opcional, validada),
//    emissão, valor e foto/PDF do DANFE.
// Grava no pedido e no DE (número/série/chave/emissão); sem DE, a criação do
// DE herda. Com XML completo no radar, "Conferir pelo XML" abre a correção do
// DE já existente (CorrigirPorXmlDialog) — mesma lógica, sem duplicar.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import DatePicker from "@/components/shared/DatePicker";
import CorrigirPorXmlDialog from "@/components/suprimentos/CorrigirPorXmlDialog";
import { useSession } from "@/lib/session-context";
import { cn } from "@/lib/utils";
import { AlertTriangle, ExternalLink, FileCode2, FileText, Link2, Loader2, Paperclip, Radar, Search, Unlink } from "lucide-react";

type NfInfo = {
  pedido: { id: string; numero: string; empresaId: string };
  de: { id: string; numero: string; status: string; numeroNF: string | null; serie: string | null; chaveNFe: string | null; dtEmissao: string | null } | null;
  nf: { origem: string; numero: string | null; serie: string | null; chave: string | null; dataEmissao: string | null; valor: number | null; anexoUrl: string | null; anexoNome: string | null; vinculadaEm: string | null; vinculadaPor: string | null } | null;
  radar: { id: string; chave: string; temXml: boolean; manifestacao: string; situacaoSefaz: string | null; vinculadaAqui: boolean } | null;
  podeEditar: boolean; bloqueio: string | null;
};
type Candidata = {
  id: string; chave: string; numero: string | null; serie: string | null; emitenteNome: string; emitenteCnpj: string; dataEmissao: string | null;
  valorTotal: number | null; situacaoSefaz: string | null; manifestacao: string; temXml: boolean; statusVinculo: string;
  vinculadaAqui: boolean; outraCompra: string | null; valorIgual: boolean;
};

const brl = (v: number | null | undefined) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—";
const digitos = (s: string) => s.replace(/\D/g, "");

/** Dígito verificador da chave de acesso (módulo 11) — mesma regra da API. */
function chaveValida(chave: string): boolean {
  const c = digitos(chave);
  if (c.length !== 44) return false;
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) { soma += Number(c[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const resto = soma % 11;
  return (resto < 2 ? 0 : 11 - resto) === Number(c[43]);
}

/** Faixa da NF dentro da aba (Pedido/Entrada). `onAlterado` recarrega a compra. */
export default function NfCompra({ pedidoId, aba, onAlterado }: { pedidoId: string; aba: "pedido" | "entrada"; onAlterado: () => void }) {
  const { canAccess } = useSession();
  const [info, setInfo] = useState<NfInfo | null>(null);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(false);
  const [msg, setMsg] = useState("");
  const [xml, setXml] = useState<string | null>(null);
  const [corrigir, setCorrigir] = useState(false);
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/suprimentos/pedidos-compra/${pedidoId}/nf`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErro(j.error ?? "Falha ao carregar a NF."); return; }
    setErro(""); setInfo(j.data);
  }, [pedidoId]);
  useEffect(() => { carregar(); }, [carregar]);

  async function desvincular() {
    if (!confirm("Desvincular a NF desta compra? O número/chave saem também do Documento de Entrada.")) return;
    setBusy(true);
    const r = await fetch(`/api/suprimentos/pedidos-compra/${pedidoId}/nf`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg(j.error ?? "Falha ao desvincular."); return; }
    setMsg("NF desvinculada."); carregar(); onAlterado();
  }
  async function abrirConferencia() {
    setBusy(true);
    const r = await fetch(`/api/suprimentos/pedidos-compra/${pedidoId}/nf/xml`);
    setBusy(false);
    if (!r.ok) { const j = await r.json().catch(() => ({})); setMsg(j.error ?? "XML indisponível."); return; }
    setXml(await r.text()); setCorrigir(true);
  }

  if (erro) return <p className="mx-8 mt-4 text-xs text-danger">{erro}</p>;
  if (!info) return null;
  const nf = info.nf;
  const fiscal = canAccess("fiscal");
  const podeConferir = aba === "entrada" && !!info.de && !!info.radar?.temXml && info.radar.vinculadaAqui;
  return (
    <div className="px-8 pt-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm">
        <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
        {nf ? (
          <>
            <span className="font-medium text-foreground">NF {nf.numero ?? "—"}{nf.serie ? ` / ${nf.serie}` : ""}</span>
            <span className="text-muted-foreground">Emissão {dataBr(nf.dataEmissao)}</span>
            <span className="text-foreground tabular-nums">{brl(nf.valor)}</span>
            <span className={cn("text-[10px] font-semibold uppercase rounded px-1.5 py-0.5", nf.origem === "PAPEL" ? "bg-muted text-muted-foreground" : "bg-info/15 text-info")}>
              {nf.origem === "PAPEL" ? (info.radar?.vinculadaAqui ? "Papel · no radar fiscal" : "Papel") : "Radar fiscal"}
            </span>
            {info.radar && info.radar.vinculadaAqui && !info.radar.temXml && <span className="text-xs text-warning">só o resumo da SEFAZ por enquanto</span>}
            {!info.de && <span className="text-xs text-muted-foreground">a NF será usada ao criar a entrada</span>}
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              {nf.anexoUrl && <a href={nf.anexoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 h-7 px-2 rounded-lg text-xs hover:bg-muted" title={nf.anexoNome ?? "Anexo"}><Paperclip className="w-3.5 h-3.5" /> DANFE</a>}
              {fiscal && (nf.chave || info.radar) && (
                <Link href={`/fiscal/entrada?chave=${nf.chave ?? info.radar?.chave}`} className="flex items-center gap-1 h-7 px-2 rounded-lg text-xs hover:bg-muted"><ExternalLink className="w-3.5 h-3.5" /> Ver no fiscal</Link>
              )}
              {podeConferir && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={abrirConferencia} title="Compara a NF (XML do radar fiscal) com o Documento de Entrada e corrige número, chave e contas a pagar">
                  <FileCode2 className="w-3.5 h-3.5 mr-1" /> Conferir pelo XML
                </Button>
              )}
              {info.podeEditar && <>
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAberto(true)}>Trocar</Button>
                <Button size="sm" variant="ghost" className="h-7 text-xs text-danger" disabled={busy} onClick={desvincular}><Unlink className="w-3.5 h-3.5 mr-1" /> Desvincular</Button>
              </>}
            </span>
          </>
        ) : (
          <>
            <span className="text-muted-foreground">
              {info.de?.numeroNF ? <>NF {info.de.numeroNF}{info.de.serie ? ` / ${info.de.serie}` : ""} digitada no DE (sem vínculo com o fiscal)</> : "Nenhuma NF vinculada a esta compra"}
              {!info.de && " — se vincular agora, a NF será usada ao criar a entrada"}
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              {info.podeEditar
                ? <Button size="sm" className="h-7 text-xs" onClick={() => setAberto(true)}><Link2 className="w-3.5 h-3.5 mr-1" /> Vincular NF</Button>
                : info.bloqueio && <span className="text-xs text-muted-foreground">{info.bloqueio}</span>}
            </span>
          </>
        )}
      </div>
      {msg && <p className="mt-1.5 text-xs text-muted-foreground">{msg}</p>}
      <VincularNfDialog open={aberto} pedidoId={pedidoId} temDE={!!info.de} onFechar={() => setAberto(false)}
        onFeito={(texto) => { setAberto(false); setMsg(texto); carregar(); onAlterado(); }} />
      {info.de && <CorrigirPorXmlDialog conferenciaId={info.de.id} open={corrigir} xmlInicial={xml} nomeXmlInicial="XML da NF (radar fiscal)"
        onOpenChange={(v) => { setCorrigir(v); if (!v) setXml(null); }} onAplicado={() => { carregar(); onAlterado(); }} />}
    </div>
  );
}

function VincularNfDialog({ open, pedidoId, temDE, onFechar, onFeito }: { open: boolean; pedidoId: string; temDE: boolean; onFechar: () => void; onFeito: (texto: string) => void }) {
  const [modo, setModo] = useState<"radar" | "papel">("radar");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Radar
  const [q, setQ] = useState("");
  const [todos, setTodos] = useState(false);
  const [lista, setLista] = useState<Candidata[] | null>(null);
  const [filtro, setFiltro] = useState<{ fornecedor: string | null; cnpj: string } | null>(null);
  const [ref, setRef] = useState<{ valor: number | null; data: string } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  // Papel
  const [numero, setNumero] = useState("");
  const [serie, setSerie] = useState("");
  const [chave, setChave] = useState("");
  const [emissao, setEmissao] = useState<string>("");
  const [valor, setValor] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [antes, setAntes] = useState(open);
  if (open !== antes) {
    setAntes(open);
    if (open) { setModo("radar"); setErro(""); setQ(""); setTodos(false); setSel(null); setLista(null); setNumero(""); setSerie(""); setChave(""); setEmissao(""); setValor(""); setArquivo(null); }
  }

  useEffect(() => {
    if (!open || modo !== "radar") return;
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(todos ? { todos: "1" } : {}) });
      fetch(`/api/suprimentos/pedidos-compra/${pedidoId}/nf/candidatas?${qs}`).then((r) => r.json()).then((j) => {
        setLista(j.data ?? []); setFiltro(j.filtro ?? null); setRef(j.referencia ?? null);
      }).catch(() => setLista([]));
    }, 250);
    return () => clearTimeout(t);
  }, [open, modo, q, todos, pedidoId]);

  // Chave digitada preenche número/série (se vazios).
  function aoMudarChave(v: string) {
    setChave(v);
    const c = digitos(v);
    if (c.length === 44) {
      if (!numero) setNumero(String(Number(c.slice(25, 34))));
      if (!serie) setSerie(String(Number(c.slice(22, 25))));
    }
  }
  const chaveDig = digitos(chave);
  const chaveErro = chaveDig.length > 0 && (chaveDig.length !== 44 ? `${chaveDig.length}/44 dígitos` : !chaveValida(chaveDig) ? "dígito verificador não confere" : "");

  async function vincularRadar() {
    if (!sel) return;
    setSalvando(true); setErro("");
    const r = await fetch(`/api/suprimentos/pedidos-compra/${pedidoId}/nf`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notaId: sel }) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error ?? "Falha ao vincular."); return; }
    const nota = lista?.find((n) => n.id === sel);
    onFeito(`NF ${nota?.numero ?? ""} vinculada${temDE ? " e gravada no Documento de Entrada" : " — será usada ao criar a entrada"}.${nota?.temXml && temDE ? " O XML completo está disponível: use “Conferir pelo XML” para conferir itens e contas a pagar." : ""}`);
  }
  async function vincularPapel() {
    if (!numero.trim()) { setErro("Informe o número da NF."); return; }
    if (chaveErro) { setErro(`Chave de acesso: ${chaveErro}.`); return; }
    if (arquivo && arquivo.size > 4.5 * 1024 * 1024) { setErro("Arquivo muito grande (máx. 4,5 MB)."); return; }
    setSalvando(true); setErro("");
    const fd = new FormData();
    fd.set("numero", numero); fd.set("serie", serie); fd.set("chave", chaveDig); fd.set("dataEmissao", emissao ?? ""); fd.set("valor", valor);
    if (arquivo) fd.set("arquivo", arquivo);
    const r = await fetch(`/api/suprimentos/pedidos-compra/${pedidoId}/nf`, { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error ?? "Falha ao salvar a NF."); return; }
    onFeito(`NF ${numero} (papel) vinculada${j.data?.ligadaAoRadar ? " e ligada à nota do radar fiscal com a mesma chave" : ""}${temDE ? "" : " — será usada ao criar a entrada"}.`);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Vincular NF à compra</DialogTitle></DialogHeader>
        <div className="inline-flex gap-1 rounded-lg border border-border bg-muted/40 p-1 self-start">
          {([["radar", "Já está no radar fiscal", Radar], ["papel", "Chegou fisicamente (papel)", FileText]] as const).map(([k, l, Icone]) => (
            <button key={k} type="button" onClick={() => { setModo(k); setErro(""); }}
              className={cn("flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm", modo === k ? "bg-card shadow-sm text-foreground font-medium" : "text-muted-foreground hover:text-foreground")}>
              <Icone className="w-4 h-4" /> {l}
            </button>
          ))}
        </div>

        {modo === "radar" ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              NF-e recebidas da SEFAZ {filtro && !todos ? <>do fornecedor <b className="text-foreground">{filtro.fornecedor ?? filtro.cnpj}</b></> : "de todos os emitentes"}, das mais próximas do valor {ref?.valor ? `(${brl(ref.valor)})` : ""} e da data da compra.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[16rem]">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número, chave, valor ou emitente…" className="pl-8 h-9" />
              </div>
              {filtro?.cnpj && (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                  <input type="checkbox" className="rounded" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Todos os emitentes
                </label>
              )}
            </div>
            <div className="max-h-80 overflow-auto border border-border rounded-lg divide-y divide-border">
              {lista === null && <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
              {lista?.length === 0 && <p className="px-3 py-6 text-sm text-muted-foreground text-center">Nenhuma nota no radar{!todos && filtro?.cnpj ? " para este fornecedor — tente “Todos os emitentes” ou o caminho do papel" : ""}.</p>}
              {lista?.map((n) => (
                <button key={n.id} type="button" onClick={() => setSel(n.id)}
                  className={cn("w-full text-left px-3 py-2 text-sm hover:bg-muted/40", sel === n.id && "bg-info/10", n.situacaoSefaz === "CANCELADA" && "opacity-60")}>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">NF {n.numero ?? "—"}{n.serie ? ` / ${n.serie}` : ""}</span>
                    <span className="text-muted-foreground">{dataBr(n.dataEmissao)}</span>
                    {n.valorIgual && <span className="text-[10px] rounded px-1.5 py-0.5 bg-success/15 text-success">valor igual</span>}
                    {!n.temXml && <span className="text-[10px] rounded px-1.5 py-0.5 bg-muted text-muted-foreground">só resumo</span>}
                    {n.situacaoSefaz === "CANCELADA" && <span className="text-[10px] rounded px-1.5 py-0.5 bg-danger/15 text-danger">cancelada</span>}
                    <span className="ml-auto tabular-nums">{brl(n.valorTotal)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">{n.emitenteNome}</p>
                  {n.vinculadaAqui && <p className="text-xs text-info">já vinculada a esta compra</p>}
                  {n.outraCompra && <p className="text-xs text-warning flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> vinculada à compra {n.outraCompra} — escolher aqui tira de lá</p>}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_6rem_10rem] gap-3">
              <div><Label>Número da NF *</Label><Input value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ""))} inputMode="numeric" /></div>
              <div><Label>Série</Label><Input value={serie} onChange={(e) => setSerie(e.target.value.replace(/\D/g, ""))} inputMode="numeric" /></div>
              <div><Label>Emissão</Label><DatePicker value={emissao} onChange={(v) => setEmissao(v ?? "")} /></div>
            </div>
            <div>
              <Label>Chave de acesso <span className="text-muted-foreground font-normal">(opcional — 44 dígitos)</span></Label>
              <Input value={chave} onChange={(e) => aoMudarChave(e.target.value)} className={cn("font-mono text-xs", chaveErro && "border-danger")} placeholder="0000 0000 0000 …" />
              {chaveErro ? <p className="text-xs text-danger mt-1">{chaveErro}</p> : chaveDig.length === 44 && <p className="text-xs text-success mt-1">Chave válida — se a nota estiver no radar fiscal, as duas ficam ligadas.</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label>Valor total</Label><Input value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d.,]/g, ""))} inputMode="decimal" placeholder="0,00" /></div>
              <div>
                <Label>DANFE (PDF ou foto, até 4,5 MB)</Label>
                <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { setArquivo(e.target.files?.[0] ?? null); e.target.value = ""; }} />
                <Button type="button" variant="outline" size="sm" className="w-full justify-start h-9" onClick={() => fileRef.current?.click()}>
                  <Paperclip className="w-4 h-4 mr-1.5" /> <span className="truncate">{arquivo ? arquivo.name : "Escolher arquivo…"}</span>
                </Button>
              </div>
            </div>
            {!temDE && <p className="text-xs text-muted-foreground">A compra ainda não tem Documento de Entrada: a NF fica no pedido e será usada ao criar a entrada.</p>}
          </div>
        )}

        {erro && <p className="text-sm text-danger">{erro}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          {modo === "radar"
            ? <Button disabled={!sel || salvando} onClick={vincularRadar}>{salvando ? "Vinculando…" : "Vincular"}</Button>
            : <Button disabled={!numero.trim() || !!chaveErro || salvando} onClick={vincularPapel}>{salvando ? "Salvando…" : "Salvar NF"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
