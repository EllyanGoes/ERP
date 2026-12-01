"use client";

// Notas recebidas (Consultor de entrada — docs/fiscal-prd.md §5.2): toda NF-e
// emitida contra o CNPJ da empresa, vinda da SEFAZ pela Focus NFe (cron diário
// + "Buscar agora") ou importada pelo XML. Manifestação, XML, vínculo com a
// compra e pendências. Só leitura/prestação de contas: não lança entrada.
import { useCallback, useEffect, useMemo, useState } from "react";
import ImportarXmlFiscal from "@/components/fiscal/ImportarXmlFiscal";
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
import { AlertTriangle, Download, Loader2, MoreHorizontal, RefreshCw, Search, Settings2 } from "lucide-react";

type Nota = {
  id: string; chave: string; numero: string | null; serie: string | null; emitenteCnpj: string; emitenteNome: string;
  fornecedorId: string | null; fornecedorNome: string | null; dataEmissao: string | null; valorTotal: number | null;
  situacaoSefaz: string | null; manifestacao: string; statusVinculo: string; xmlCompleto: boolean; temXml: boolean; origem: string;
  pedido: { id: string; numero: string } | null; entradas: { id: string; numero: string }[];
  encontradoFocusEm: string | null; encontradoNuvemEm: string | null; xmlProvedor: string | null;
};
type Comparacao = { focus: number; nuvem: number; soFocus: number; soNuvem: number; focusAntes: number; nuvemAntes: number };
type Resumo = { total: number; semVinculo: number; semManifestacao: number; canceladas: number };
type Config = { configurado: boolean; provedores: string[]; principal: string | null; ambiente: string | null; manifestacaoAutomatica: boolean };
const NOME_PROV: Record<string, string> = { FOCUS_NFE: "Focus", NUVEM_FISCAL: "Nuvem" };
const dataHora = (iso: string | null) => iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

const MANIF: Record<string, { label: string; cls: string }> = {
  PENDENTE: { label: "Pendente", cls: "bg-warning/15 text-warning" },
  CIENCIA: { label: "Ciência", cls: "bg-info/15 text-info" },
  CONFIRMADA: { label: "Confirmada", cls: "bg-success/15 text-success" },
  DESCONHECIMENTO: { label: "Desconhecida", cls: "bg-danger/15 text-danger" },
  NAO_REALIZADA: { label: "Não realizada", cls: "bg-danger/15 text-danger" },
};
const VINC: Record<string, string> = { NOVA: "Sem vínculo", VINCULADA: "Vinculada", IGNORADA: "Ignorada" };
const fmt = (v: number | null) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";
const cnpjFmt = (c: string) => c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : c;

export default function NotasRecebidasPage() {
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [comparacao, setComparacao] = useState<Comparacao | null>(null);
  const [vinculo, setVinculo] = usePersistedState("fiscal-entrada:vinculo", "todas");
  const [manif, setManif] = usePersistedState("fiscal-entrada:manifestacao", "");
  const [busca, setBusca] = useState("");
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [manifAlvo, setManifAlvo] = useState<{ nota: Nota; evento: string } | null>(null);
  const [vincAlvo, setVincAlvo] = useState<Nota | null>(null);
  const [detalhe, setDetalhe] = useState<Nota | null>(null);

  const carregar = useCallback(async () => {
    const qs = new URLSearchParams({ vinculo, ...(manif ? { manifestacao: manif } : {}), ...(busca.trim() ? { q: busca.trim() } : {}) });
    const r = await fetch(`/api/fiscal/entrada?${qs}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Falha ao carregar." }); setNotas([]); return; }
    setNotas(j.data); setResumo(j.resumo); setConfig(j.config); setComparacao(j.comparacao ?? null);
  }, [vinculo, manif, busca]);
  useEffect(() => { const t = setTimeout(carregar, 250); return () => clearTimeout(t); }, [carregar]);

  async function sincronizar() {
    setSincronizando(true); setMsg(null);
    const r = await fetch("/api/fiscal/entrada/sincronizar", { method: "POST" });
    const j = await r.json().catch(() => ({}));
    setSincronizando(false);
    if (!r.ok) { setMsg({ tipo: "erro", texto: j.error ?? "Falha na consulta." }); return; }
    const d = j.data;
    const porProv = (d.porProvedor ?? []).map((p: { provedor: string; novas: number; atualizadas: number; erro: string | null }) => `${NOME_PROV[p.provedor] ?? p.provedor}: ${p.erro ? "erro" : `${p.novas} nova(s)`}`).join(" · ");
    setMsg({ tipo: d.erros?.length ? "erro" : "ok", texto: `${porProv ? `[${porProv}] ` : ""}${d.novas} nota(s) nova(s), ${d.atualizadas} atualizada(s), ${d.ciencias} ciência(s), ${d.xmls} XML(s) baixado(s), ${d.vinculadas} vinculada(s) à compra.${d.erros?.length ? ` Avisos: ${d.erros.slice(0, 3).join(" · ")}` : ""}` });
    carregar();
  }

  async function patch(n: Nota, body: Record<string, unknown>) {
    const r = await fetch(`/api/fiscal/entrada/${n.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setMsg({ tipo: "erro", texto: j.error ?? "Falha ao salvar." });
    carregar();
  }

  const lista = notas ?? [];
  const totalValor = useMemo(() => lista.reduce((t, n) => t + (n.valorTotal ?? 0), 0), [lista]);

  return (
    <div>
      <PageHeader title="Notas recebidas" subtitle="NF-e emitidas contra o CNPJ da empresa, direto da SEFAZ — manifestação, XML e vínculo com a compra"
        actions={<div className="flex gap-2">
          <ImportarXmlFiscal onConcluido={carregar} />
          <Button onClick={sincronizar} disabled={sincronizando || !config?.configurado}>
            {sincronizando ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1.5" />} Buscar na SEFAZ
          </Button>
        </div>} />
      <div className="px-8 pb-8 space-y-4">
        {config && !config.configurado && (
          <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
            <div className="flex-1">
              <p className="font-medium text-foreground">Consulta automática ainda não ligada</p>
              <p className="text-muted-foreground">Falta a credencial da Focus NFe e/ou da Nuvem Fiscal (e o certificado digital A1 cadastrado lá). Enquanto isso, dá para importar os XMLs manualmente.</p>
            </div>
            <Link href="/fiscal/cadastros/configuracao" className="text-info hover:underline flex items-center gap-1 whitespace-nowrap"><Settings2 className="w-3.5 h-3.5" /> Configuração Fiscal</Link>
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
              <button key={c.label} onClick={() => { setVinculo(c.k); setManif(c.m); }} className="text-left rounded-lg border border-border bg-card px-4 py-3 hover:bg-muted/40">
                <p className="text-xs text-muted-foreground">{c.label}</p>
                <p className={cn("text-2xl font-semibold tabular-nums", c.cls)}>{c.v}</p>
              </button>
            ))}
          </div>
        )}

        {comparacao && (
          <div className="rounded-lg border border-info/30 bg-info/5 px-4 py-3 text-sm">
            <p className="font-medium text-foreground mb-1">Teste Focus NFe × Nuvem Fiscal</p>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-1 text-muted-foreground">
              <span>Notas trazidas — Focus: <b className="text-foreground">{comparacao.focus}</b> · Nuvem: <b className="text-foreground">{comparacao.nuvem}</b></span>
              <span>Só um trouxe — Focus: <b className={comparacao.soFocus ? "text-warning" : "text-foreground"}>{comparacao.soFocus}</b> · Nuvem: <b className={comparacao.soNuvem ? "text-warning" : "text-foreground"}>{comparacao.soNuvem}</b></span>
              <span>Chegou antes — Focus: <b className="text-foreground">{comparacao.focusAntes}</b> · Nuvem: <b className="text-foreground">{comparacao.nuvemAntes}</b></span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-80">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Emitente, CNPJ ou chave…" className="pl-8" />
          </div>
          <SelectMenu value={vinculo} onChange={setVinculo} className="w-48" options={[{ value: "todas", label: "Todos os vínculos" }, { value: "NOVA", label: "Sem vínculo" }, { value: "VINCULADA", label: "Vinculadas" }, { value: "IGNORADA", label: "Ignoradas" }]} />
          <SelectMenu value={manif} onChange={setManif} className="w-52" options={[{ value: "", label: "Toda manifestação" }, ...Object.entries(MANIF).map(([value, m]) => ({ value, label: m.label }))]} />
          <span className="ml-auto text-xs text-muted-foreground">{lista.length} nota(s) · {fmt(totalValor)}</span>
        </div>

        <div className="border border-border rounded-lg overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2">NF</th><th className="text-left px-3 py-2">Emissão</th><th className="text-left px-3 py-2">Emitente</th>
                <th className="text-right px-3 py-2">Valor</th><th className="text-left px-3 py-2">SEFAZ</th><th className="text-left px-3 py-2">Manifestação</th>
                <th className="text-left px-3 py-2">Compra</th>{(config?.provedores.length ?? 0) > 1 && <th className="text-left px-3 py-2">Fonte</th>}<th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {notas === null && <tr><td colSpan={9} className="py-12 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-muted-foreground" /></td></tr>}
              {notas !== null && lista.length === 0 && <tr><td colSpan={9} className="py-12 text-center text-muted-foreground">Nenhuma nota{config?.configurado ? "" : " — ligue a consulta ou importe XMLs"}.</td></tr>}
              {lista.map((n) => {
                const cancelada = n.situacaoSefaz === "CANCELADA";
                const m = MANIF[n.manifestacao] ?? MANIF.PENDENTE;
                return (
                  <tr key={n.id} className={cn("hover:bg-muted/30 cursor-pointer", cancelada && "opacity-60")} onClick={() => setDetalhe(n)}>
                    <td className="px-3 py-1.5 whitespace-nowrap"><span className="font-medium">{n.numero ?? "—"}</span>{n.serie && <span className="text-xs text-muted-foreground"> / {n.serie}</span>}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground">{dataBr(n.dataEmissao)}</td>
                    <td className="px-3 py-1.5">
                      <p className="text-foreground truncate max-w-[22rem]" title={n.emitenteNome}>{n.fornecedorNome ?? n.emitenteNome}</p>
                      <p className="text-xs text-muted-foreground">{cnpjFmt(n.emitenteCnpj)}{!n.fornecedorId && <span className="text-warning"> · fornecedor não cadastrado</span>}</p>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{fmt(n.valorTotal)}</td>
                    <td className="px-3 py-1.5"><span className={cn("text-xs", cancelada ? "text-danger font-medium" : "text-muted-foreground")}>{cancelada ? "Cancelada" : n.situacaoSefaz ? n.situacaoSefaz.charAt(0) + n.situacaoSefaz.slice(1).toLowerCase() : "—"}</span>{n.origem === "IMPORT_XML" && <span className="text-xs text-muted-foreground"> · XML</span>}</td>
                    <td className="px-3 py-1.5"><span className={cn("text-xs rounded px-1.5 py-0.5", m.cls)}>{m.label}</span></td>
                    <td className="px-3 py-1.5 text-xs">
                      {n.pedido ? <Link href={`/compras/compra/${n.pedido.numero}`} className="text-info hover:underline">{n.pedido.numero}</Link>
                        : <span className={n.statusVinculo === "NOVA" && !cancelada ? "text-warning" : "text-muted-foreground"}>{VINC[n.statusVinculo] ?? n.statusVinculo}</span>}
                      {n.entradas.length > 0 && <span className="text-muted-foreground"> · {n.entradas.map((e) => e.numero).join(", ")}</span>}
                    </td>
                    {(config?.provedores.length ?? 0) > 1 && (
                      <td className="px-3 py-1.5 text-xs whitespace-nowrap">
                        {n.origem === "IMPORT_XML" ? <span className="text-muted-foreground">XML manual</span> : <div className="flex gap-1">
                          {(["FOCUS_NFE", "NUVEM_FISCAL"] as const).map((p) => {
                            const em = p === "FOCUS_NFE" ? n.encontradoFocusEm : n.encontradoNuvemEm;
                            return <span key={p} title={em ? `${NOME_PROV[p]} trouxe em ${dataHora(em)}${n.xmlProvedor === p ? " · XML baixado daqui" : ""}` : `${NOME_PROV[p]} ainda não trouxe`}
                              className={cn("rounded px-1.5 py-0.5", em ? "bg-success/15 text-success" : "bg-muted text-muted-foreground line-through")}>{NOME_PROV[p]}</span>;
                          })}
                        </div>}
                      </td>
                    )}
                    <td className="px-1" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<button className="p-1 rounded hover:bg-muted text-muted-foreground" aria-label="Ações"><MoreHorizontal className="w-4 h-4" /></button>} />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem disabled={!n.temXml} onClick={() => window.open(`/api/fiscal/entrada/${n.id}/xml`, "_blank")}><Download className="w-3.5 h-3.5 mr-2" /> Baixar XML</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => navigator.clipboard?.writeText(n.chave)}>Copiar chave de acesso</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem disabled={!config?.configurado} onClick={() => setManifAlvo({ nota: n, evento: "CONFIRMACAO" })}>Confirmar operação</DropdownMenuItem>
                          <DropdownMenuItem disabled={!config?.configurado} onClick={() => setManifAlvo({ nota: n, evento: "NAO_REALIZADA" })}>Operação não realizada…</DropdownMenuItem>
                          <DropdownMenuItem disabled={!config?.configurado} className="text-danger" onClick={() => setManifAlvo({ nota: n, evento: "DESCONHECIMENTO" })}>Desconhecer a nota…</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => setVincAlvo(n)}>{n.pedido ? "Trocar pedido vinculado…" : "Vincular a um pedido…"}</DropdownMenuItem>
                          {n.pedido && <DropdownMenuItem onClick={() => patch(n, { pedidoCompraId: null })}>Desfazer vínculo</DropdownMenuItem>}
                          {n.statusVinculo === "IGNORADA"
                            ? <DropdownMenuItem onClick={() => patch(n, { statusVinculo: "NOVA" })}>Voltar para pendentes</DropdownMenuItem>
                            : !n.pedido && <DropdownMenuItem onClick={() => patch(n, { statusVinculo: "IGNORADA" })}>Ignorar (não é compra)</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">A SEFAZ é consultada a cada hora (e quando você clica em “Buscar na SEFAZ”). Notas novas recebem “Ciência” automática para liberar o XML completo. A SEFAZ só entrega as notas dos últimos ~3 meses; as mais antigas entram por “Importar XMLs” (do contador, do portal ou dos fornecedores).</p>
      </div>

      <ManifestarDialog alvo={manifAlvo} onFechar={() => setManifAlvo(null)} onFeito={(t) => { setManifAlvo(null); setMsg({ tipo: "ok", texto: t }); carregar(); }} />
      <DetalheRecebidaDialog nota={detalhe} onFechar={() => setDetalhe(null)} />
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

type DetalheXml = {
  natOp: string; numero: string; serie: string; emissao: string | null; infCpl: string | null;
  itens: { nItem: number; cProd: string; xProd: string; ncm: string | null; cfop: string | null; uCom: string; qCom: number; vUnCom: number; vProd: number; vDesc: number; vICMS: number; vIPI: number }[];
  totais: { vProd: number; vFrete: number; vDesc: number; vIPI: number; vICMS: number; vNF: number };
  duplicatas: { numero: string | null; vencimento: string | null; valor: number }[];
  pagamentos: { meio: string; valor: number }[];
};

function DetalheRecebidaDialog({ nota, onFechar }: { nota: Nota | null; onFechar: () => void }) {
  const [d, setD] = useState<DetalheXml | null>(null);
  const [aviso, setAviso] = useState("");
  const [carregando, setCarregando] = useState(false);
  useEffect(() => {
    if (!nota) return;
    setD(null); setAviso(""); setCarregando(true);
    fetch(`/api/fiscal/entrada/${nota.id}`).then((r) => r.json()).then((j) => { setD(j.data ?? null); setAviso(j.aviso ?? j.error ?? ""); }).finally(() => setCarregando(false));
  }, [nota]);
  return (
    <Dialog open={!!nota} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-[min(96vw,1000px)] max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>NF {nota?.numero}{nota?.serie ? ` / ${nota.serie}` : ""} — {nota?.fornecedorNome ?? nota?.emitenteNome}</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">{nota && `${cnpjFmt(nota.emitenteCnpj)} · emitida em ${dataBr(nota.dataEmissao)} · ${fmt(nota.valorTotal)}`}{d?.natOp ? ` · ${d.natOp}` : ""}</p>
        <p className="text-[11px] font-mono text-muted-foreground break-all">{nota?.chave}</p>
        {carregando && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
        {aviso && <p className="text-sm text-muted-foreground">{aviso}</p>}
        {d && (
          <div className="space-y-3 text-sm">
            <div className="border border-border rounded-lg overflow-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted text-muted-foreground"><tr><th className="text-left px-2 py-1.5">#</th><th className="text-left px-2 py-1.5">Produto</th><th className="text-left px-2 py-1.5">NCM</th><th className="text-left px-2 py-1.5">CFOP</th><th className="text-right px-2 py-1.5">Qtd</th><th className="text-right px-2 py-1.5">Unit.</th><th className="text-right px-2 py-1.5">Total</th><th className="text-right px-2 py-1.5">ICMS</th><th className="text-right px-2 py-1.5">IPI</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {d.itens.map((i) => (
                    <tr key={i.nItem}><td className="px-2 py-1">{i.nItem}</td><td className="px-2 py-1"><span className="text-muted-foreground">{i.cProd}</span> {i.xProd}</td><td className="px-2 py-1 font-mono">{i.ncm ?? "—"}</td><td className="px-2 py-1 font-mono">{i.cfop ?? "—"}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{i.qCom.toLocaleString("pt-BR")} {i.uCom}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(i.vUnCom)}</td><td className="px-2 py-1 text-right tabular-nums">{fmt(i.vProd)}</td><td className="px-2 py-1 text-right tabular-nums">{i.vICMS ? fmt(i.vICMS) : "—"}</td><td className="px-2 py-1 text-right tabular-nums">{i.vIPI ? fmt(i.vIPI) : "—"}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap justify-end gap-x-5 text-xs text-muted-foreground">
              <span>Produtos {fmt(d.totais.vProd)}</span>{d.totais.vFrete > 0 && <span>Frete {fmt(d.totais.vFrete)}</span>}{d.totais.vDesc > 0 && <span>Desconto {fmt(d.totais.vDesc)}</span>}<span>ICMS {fmt(d.totais.vICMS)}</span><span>IPI {fmt(d.totais.vIPI)}</span><span className="text-foreground font-semibold text-sm">Total {fmt(d.totais.vNF)}</span>
            </div>
            {(d.duplicatas.length > 0 || d.pagamentos.length > 0) && (
              <p className="text-xs text-muted-foreground">
                {d.pagamentos.length > 0 && <>Pagamento: {d.pagamentos.map((p) => `${p.meio} ${fmt(p.valor)}`).join(", ")}. </>}
                {d.duplicatas.length > 0 && <>Duplicatas: {d.duplicatas.map((x) => `${x.numero ?? "—"} ${x.vencimento ? dataBr(`${x.vencimento}T12:00:00`) : ""} ${fmt(x.valor)}`).join(" · ")}</>}
              </p>
            )}
            {d.infCpl && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{d.infCpl}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
