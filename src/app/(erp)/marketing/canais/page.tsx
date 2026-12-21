"use client";

// Marketing › Canais — gestão dos canais da EMPRESA ATIVA (como os canais dos
// Competidores, mas os nossos). Cada canal tem o seu link rastreado
// (/l/<slug>/<codigo>) que leva à página de links → WhatsApp com "(ref: CÓDIGO)".
// O canal WhatsApp é o destino; canais marcados "na página" viram botões.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { IconeCanal, PreviaInstagram, PreviaSite, instaHandle, siteUrl } from "@/components/marketing/ConcorrenteCanais";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useTabTitle } from "@/lib/tabs-context";
import { TIPOS_CANAL, labelTipoCanal } from "@/lib/marketing/canais-tipos";
import { cn } from "@/lib/utils";
import { Check, Copy, ExternalLink, Loader2, Plus, QrCode, Save, Trash2 } from "lucide-react";
import { buscarComCache } from "@/lib/use-relatorio-cache";

type Met = { visitas: number; pessoas: number; whatsapp: number; cliquesNaPagina: number; leads: number; ganhos: number; conversas: number };
type Canal = { id: string; tipo: string; codigo: string; nome: string; valor: string | null; rotulo: string | null; naPagina: boolean; ordem: number; ativo: boolean; metricas: Met };
type Pagina = { id: string; slug: string; dominio: string | null; titulo: string; descricao: string | null; mensagem: string | null; cor: string | null; ativo: boolean; whatsapp: string | null };
type Dados = { empresa: string; pagina: Pagina; canais: Canal[]; semCanal: Met; dias: number; origens: { origem: string; visitas: number }[]; serie: { dia: string; tipo: string; n: number }[] };
type FormCanal = { id?: string; tipo: string; nome: string; valor: string; rotulo: string; naPagina: boolean; codigo: string; ativo: boolean };

const labelCls = "text-xs font-semibold uppercase tracking-wide text-foreground";
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const slugify = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
// 5596991101397 → (96) 99110-1397
const fone = (v: string) => {
  const d = v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : v;
};
const linkavel = (t: string) => TIPOS_CANAL.find((x) => x.value === t)?.linkavel ?? true;
const PLACEHOLDER: Record<string, string> = {
  WHATSAPP: "(96) 99999-9999", INSTAGRAM: "@perfil", FACEBOOK: "https://facebook.com/…", GOOGLE: "https://g.page/…", SITE: "https://…",
  ANUNCIO: "Ex.: Campanha tijolo 8 furos", IMPRESSO: "Ex.: Adesivo dos caminhões", LOCALIZACAO: "Endereço ou link do Google Maps",
  MARKETPLACE: "https://…", TELEFONE: "(96) 3000-0000", EMAIL: "contato@empresa.com", INDICACAO: "Quem indica", OUTRO: "Link ou descrição",
};
const NOME_PADRAO: Record<string, string> = { WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram — bio", GOOGLE: "Google", IMPRESSO: "QR code", ANUNCIO: "Anúncio" };

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" title="Copiar link" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      onClick={async (e) => { e.stopPropagation(); await navigator.clipboard.writeText(texto).catch(() => null); setOk(true); setTimeout(() => setOk(false), 1500); }}>
      {ok ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function QrDialog({ url, nome, onClose }: { url: string; nome: string; onClose: () => void }) {
  const [png, setPng] = useState("");
  useEffect(() => { QRCode.toDataURL(url, { width: 640, margin: 2 }).then(setPng).catch(() => setPng("")); }, [url]);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>QR code — {nome}</DialogTitle><DialogDescription className="break-all">{url}</DialogDescription></DialogHeader>
        {png ? <img src={png} alt="QR code" className="mx-auto w-64" /> : <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
        {png && <a href={png} download={`qr-${slugify(nome)}.png`} data-sem-popup className="mx-auto text-sm font-medium text-primary">Baixar PNG</a>}
      </DialogContent>
    </Dialog>
  );
}

type Relatorio = {
  dias: number;
  funil: { visitas: number; pessoas: number; whatsapp: number; conversas: number; leads: number; ganhos: number };
  serie: { dia: string; visitas: number; whatsapp: number }[];
  origens: { origem: string; n: number }[];
  aparelhos: { aparelho: string | null; n: number }[];
  leads: { id: string; nome: string; status: string; createdAt: string }[];
};
const STATUS_LEAD: Record<string, string> = { ABERTO: "Aberto", GANHO: "Ganho", PERDIDO: "Perdido" };

// Relatório de um canal (aba do diálogo): funil, série, origem, aparelho, leads.
function RelatorioCanal({ id, dias, whatsapp }: { id: string; dias: string; whatsapp: boolean }) {
  const [r, setR] = useState<Relatorio | null>(null);
  useEffect(() => { fetch(`/api/marketing/canais/canal/${id}/relatorio?dias=${dias}`).then((x) => x.json()).then((j) => setR(j.data ?? null)).catch(() => setR(null)); }, [id, dias]);
  if (!r) return <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  const f = r.funil;
  const etapas: [string, number, string][] = [
    ["Pessoas", f.pessoas, `${f.visitas} visita(s)`],
    [whatsapp ? "Abriram a conversa" : "Foram ao WhatsApp", f.whatsapp, pct(f.whatsapp, f.pessoas)],
    ["Conversas", f.conversas, "chegaram com o código"],
    ["Leads", f.leads, pct(f.leads, f.whatsapp)],
    ["Ganhos", f.ganhos, pct(f.ganhos, f.leads)],
  ];
  const max = Math.max(1, ...r.serie.map((s) => s.visitas));
  const totAp = r.aparelhos.reduce((a, b) => a + b.n, 0);
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Últimos {r.dias} dias (muda no filtro de período da tela).</p>
      <div className="grid grid-cols-5 gap-2">
        {etapas.map(([k, v, sub]) => (
          <div key={k} className="rounded-lg bg-muted/50 px-2.5 py-2"><p className="text-[11px] text-muted-foreground">{k}</p><p className="text-lg font-semibold tabular-nums">{v}</p><p className="text-[11px] text-muted-foreground">{sub}</p></div>
        ))}
      </div>
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Por dia <span className="font-normal normal-case">(barra = pessoas · verde = foram ao WhatsApp)</span></p>
        {r.serie.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma visita no período.</p> : (
          <div className="flex h-24 items-end gap-0.5 rounded-lg border border-border p-2">
            {r.serie.map((s) => (
              <div key={s.dia} className="relative max-w-6 flex-1 rounded-t bg-primary/25" style={{ height: `${(s.visitas / max) * 100}%` }} title={`${s.dia.split("-").reverse().join("/")}: ${s.visitas} pessoa(s) · ${s.whatsapp} no WhatsApp`}>
                <div className="absolute bottom-0 w-full rounded-t bg-success/70" style={{ height: `${s.visitas ? Math.min(100, (s.whatsapp / s.visitas) * 100) : 0}%` }} />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">De onde abriram</p>
          {r.origens.length === 0 ? <p className="text-sm text-muted-foreground">Sem informação (app ou link direto).</p>
            : <ul className="space-y-0.5 text-sm">{r.origens.map((o) => <li key={o.origem} className="flex justify-between"><span>{o.origem}</span><span className="tabular-nums text-muted-foreground">{o.n}</span></li>)}</ul>}
          {totAp > 0 && <p className="mt-2 text-xs text-muted-foreground">{r.aparelhos.map((a) => `${a.aparelho === "MOBILE" ? "Celular" : "Computador"} ${pct(a.n, totAp)}`).join(" · ")}</p>}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Leads deste canal</p>
          {r.leads.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum lead no período.</p>
            : <ul className="space-y-0.5 text-sm">{r.leads.map((l) => <li key={l.id}><a href={`/marketing/leads?lead=${l.id}`} data-sem-popup className="flex justify-between gap-2 hover:underline"><span className="truncate">{l.nome}</span><span className="shrink-0 text-xs text-muted-foreground">{STATUS_LEAD[l.status] ?? l.status} · {new Date(l.createdAt).toLocaleDateString("pt-BR")}</span></a></li>)}</ul>}
        </div>
      </div>
    </div>
  );
}

function CanalDialog({ inicial, dias, onClose, onSalvo }: { inicial: FormCanal; dias: string; onClose: () => void; onSalvo: () => void }) {
  const [f, setF] = useState(inicial);
  const [abaDlg, setAbaDlg] = useState<"relatorio" | "editar">(inicial.id ? "relatorio" : "editar");
  const [erro, setErro] = useState(""); const [ocupado, setOcupado] = useState(false);
  const set = (p: Partial<FormCanal>) => setF((x) => ({ ...x, ...p }));
  const novo = !f.id;
  // Prévia ao lado (como nos Competidores): Instagram (embed do perfil) e site.
  const previa = f.tipo === "INSTAGRAM" ? "ig" : f.tipo === "SITE" ? "site" : null;

  async function salvar() {
    setOcupado(true); setErro("");
    const r = await fetch(novo ? "/api/marketing/canais/canal" : `/api/marketing/canais/canal/${f.id}`, {
      method: novo ? "POST" : "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo: f.tipo, nome: f.nome, valor: f.valor || null, rotulo: f.rotulo || null, naPagina: linkavel(f.tipo) && f.naPagina, codigo: f.codigo || undefined, ativo: f.ativo }),
    });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setErro(j.error || "Não foi possível salvar."); return; }
    onSalvo();
  }
  async function excluir() {
    if (!f.id || !confirm(`Excluir o canal "${f.nome}"? Se ele já teve visitas, fica desativado (o link para de contar) para manter o histórico.`)) return;
    setOcupado(true);
    const r = await fetch(`/api/marketing/canais/canal/${f.id}`, { method: "DELETE" });
    setOcupado(false);
    if (r.ok) onSalvo(); else setErro("Não foi possível excluir.");
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={abaDlg === "relatorio" ? "sm:max-w-3xl" : previa ? "sm:max-w-4xl" : "sm:max-w-md"}>
        <DialogHeader><DialogTitle className="flex items-center gap-2">{!novo && <IconeCanal tipo={f.tipo} />}{novo ? "Novo canal" : f.nome}</DialogTitle>
          <DialogDescription>{f.tipo === "WHATSAPP" ? "É o destino dos links: todo canal leva o cliente para este WhatsApp." : "Cada canal ganha o seu link rastreado — use-o só neste lugar."}</DialogDescription></DialogHeader>
        {!novo && (
          <div className="-mt-1 flex gap-1 border-b border-border">
            {([["relatorio", "Relatório"], ["editar", "Configurar"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setAbaDlg(k)} className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", abaDlg === k ? "border-blue-600 text-info" : "border-transparent text-muted-foreground hover:text-foreground")}>{l}</button>
            ))}
          </div>
        )}
        {abaDlg === "relatorio" && f.id ? <RelatorioCanal id={f.id} dias={dias} whatsapp={f.tipo === "WHATSAPP"} /> : (
        <div className={cn(previa && "grid gap-5 md:grid-cols-2")}>
        <div className="space-y-3">
          <div><label className={labelCls}>Tipo</label>
            <SelectMenu className="mt-1" value={f.tipo} options={TIPOS_CANAL.map((t) => ({ value: t.value, label: t.label, render: () => <span className="inline-flex items-center gap-2"><IconeCanal tipo={t.value} />{t.label}</span> }))}
              onChange={(v) => set({ tipo: v, nome: !f.nome || Object.values(NOME_PADRAO).includes(f.nome) ? (NOME_PADRAO[v] ?? labelTipoCanal(v)) : f.nome })} /></div>
          <div><label className={labelCls}>Nome</label><Input className="mt-1" value={f.nome} onChange={(e) => set({ nome: e.target.value })} placeholder="Ex.: Instagram — stories" /></div>
          <div><label className={labelCls}>{f.tipo === "WHATSAPP" ? "Número" : "Endereço / perfil"}</label>
            <Input className="mt-1" value={f.valor} onChange={(e) => set({ valor: e.target.value })} placeholder={PLACEHOLDER[f.tipo]} /></div>
          {linkavel(f.tipo) && (
            <div className="rounded-lg border border-border p-3">
              <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={f.naPagina} onChange={(e) => set({ naPagina: e.target.checked })} />Aparece como botão na página de links</label>
              {f.naPagina && <Input className="mt-2 h-9" value={f.rotulo} onChange={(e) => set({ rotulo: e.target.value })} placeholder={f.tipo === "WHATSAPP" ? "Fazer orçamento no WhatsApp" : `Texto do botão (vazio = "${f.nome || "nome"}")`} />}
            </div>
          )}
          {(
            <div><label className={labelCls}>Código do link{f.tipo === "WHATSAPP" && <span className="ml-1 font-normal normal-case text-muted-foreground">— este link vai direto para a conversa</span>}</label>
              <Input className="mt-1 font-mono text-sm" value={f.codigo} onChange={(e) => set({ codigo: slugify(e.target.value) })} placeholder="gerado pelo nome" />
              {!novo && inicial.codigo && f.codigo !== inicial.codigo && <p className="mt-1 text-xs text-warning">Mudar o código muda o link — o antigo (bio, QR impresso) para de contar.</p>}
            </div>
          )}
          {!novo && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ativo} onChange={(e) => set({ ativo: e.target.checked })} />Canal ativo</label>}
          {erro && <p className="text-sm text-danger">{erro}</p>}
          <div className="flex items-center gap-2">
            {!novo && <Button variant="ghost" className="text-danger" disabled={ocupado} onClick={excluir}><Trash2 className="mr-1 h-4 w-4" />Excluir</Button>}
            <span className="flex-1" />
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button disabled={ocupado || !f.nome.trim()} onClick={salvar}>{ocupado && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{novo ? "Adicionar" : "Salvar"}</Button>
          </div>
        </div>
        {previa && (
          <div className="flex min-h-[420px] flex-col rounded-lg bg-muted/30 p-3">
            <p className="mb-2 text-[11px] font-semibold uppercase text-muted-foreground">{previa === "ig" ? "Prévia do Instagram" : "Prévia do site"}</p>
            {previa === "ig" ? <PreviaInstagram handle={instaHandle(f.valor)} /> : <PreviaSite url={siteUrl(f.valor)} />}
          </div>
        )}
        </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function CanaisPage() {
  useTabTitle("Canais");
  const [dias, setDias] = usePersistedState<string>("mkt-canais:dias", "30");
  const [aba, setAba] = usePersistedState<"canais" | "pagina" | "resultado">("mkt-canais:aba", "canais");
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [pag, setPag] = useState<Pagina | null>(null);
  const [canalForm, setCanalForm] = useState<FormCanal | null>(null);
  const [qr, setQr] = useState<{ url: string; nome: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; txt: string } | null>(null);
  const [origin, setOrigin] = useState("");
  const ultimaPagina = useRef<Pagina | null>(null);
  const [previaVer, setPreviaVer] = useState(0);
  useEffect(() => setOrigin(window.location.origin), []);

  const carregar = useCallback(async (resetPagina = false) => {
    let veio = false;
    await buscarComCache<{ data?: Dados; error?: string }>(`/api/marketing/canais?dias=${dias}`, (r) => {
      if (!r.data) { if (r.error) setErro(r.error); return; }
      veio = true;
      const servidor = r.data.pagina;
      // Form só é preservado se o usuário mexeu nele (≠ do que veio antes).
      setPag((p) => (p && !resetPagina && JSON.stringify(p) !== JSON.stringify(ultimaPagina.current) ? p : servidor));
      ultimaPagina.current = servidor;
      setD(r.data);
    });
    if (!veio) setErro((e) => e || "Não foi possível carregar.");
  }, [dias]);
  useEffect(() => { carregar(); }, [carregar]);

  // Com domínio próprio o link fica curto (link.empresa.com.br/ig-bio).
  const base = d ? (d.pagina.dominio ? `https://${d.pagina.dominio}` : `${origin}/l/${d.pagina.slug}`) : "";
  const ativos = d?.canais.filter((c) => c.ativo) ?? [];
  const inativos = d?.canais.filter((c) => !c.ativo) ?? [];
  const tot = useMemo(() => {
    if (!d) return null;
    const todos = [...d.canais.map((c) => c.metricas), d.semCanal];
    return todos.reduce((s, m) => ({ pessoas: s.pessoas + m.pessoas, visitas: s.visitas + m.visitas, whatsapp: s.whatsapp + m.whatsapp, leads: s.leads + m.leads, ganhos: s.ganhos + m.ganhos }), { pessoas: 0, visitas: 0, whatsapp: 0, leads: 0, ganhos: 0 });
  }, [d]);
  const serie = useMemo(() => {
    const map = new Map<string, { v: number; c: number }>();
    for (const s of d?.serie ?? []) { const x = map.get(s.dia) ?? { v: 0, c: 0 }; if (s.tipo === "VISITA") x.v += s.n; else x.c += s.n; map.set(s.dia, x); }
    return Array.from(map.entries()).map(([dia, x]) => ({ dia, ...x }));
  }, [d]);
  const maxSerie = Math.max(1, ...serie.map((s) => s.v));
  const semWhats = d && !d.canais.some((c) => c.ativo && c.tipo === "WHATSAPP");
  const pagSuja = !!pag && !!d && JSON.stringify(pag) !== JSON.stringify(d.pagina);

  async function salvarPagina() {
    if (!pag) return;
    setSalvando(true); setMsg(null);
    const r = await fetch("/api/marketing/canais", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pag) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setMsg({ ok: false, txt: j.error || "Não foi possível salvar." }); return; }
    setMsg({ ok: true, txt: "Salvo." }); await carregar(true); setPreviaVer((v) => v + 1);
  }

  const abrirCanal = (c: Canal) => setCanalForm({ id: c.id, tipo: c.tipo, nome: c.nome, valor: c.valor ?? "", rotulo: c.rotulo ?? "", naPagina: c.naPagina, codigo: c.codigo, ativo: c.ativo });

  function Linha({ c }: { c: Canal }) {
    const url = `${base}/${c.codigo}`;
    const m = c.metricas;
    return (
      <tr className={cn("cursor-pointer hover:bg-muted/40", !c.ativo && "opacity-50")} onClick={() => abrirCanal(c)}>
        <td className="py-2 pl-3 pr-2">
          <div className="flex items-center gap-2.5"><IconeCanal tipo={c.tipo} />
            <div className="min-w-0"><p className="font-medium text-foreground">{c.nome}</p>
              <p className="truncate text-xs text-muted-foreground">{labelTipoCanal(c.tipo)}{c.valor ? ` · ${c.tipo === "WHATSAPP" ? fone(c.valor) : c.valor}` : ""}</p></div>
          </div>
        </td>
        <td className="py-2 pr-2">
          <div className="flex flex-wrap gap-1">
            {c.tipo === "WHATSAPP" && c.ativo && <span className="rounded bg-success/15 px-1.5 py-0.5 text-[11px] font-medium text-success">Destino dos links</span>}
            {c.naPagina && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">Botão na página</span>}
            {!c.ativo && <span className="rounded bg-muted px-1.5 py-0.5 text-[11px]">Inativo</span>}
          </div>
        </td>
        <td className="py-2 pr-2" onClick={(e) => e.stopPropagation()}>
          {c.ativo && (
            <span className="inline-flex max-w-[280px] items-center gap-1" title={c.tipo === "WHATSAPP" ? "Vai direto para a conversa, sem passar pela página" : url}><code className="truncate text-xs">{d?.pagina.dominio ? url.replace(/^https?:\/\//, "") : url.replace(/^https?:\/\/[^/]+/, "")}</code>
              <Copiar texto={url} /><button type="button" title="QR code" className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => setQr({ url, nome: c.nome })}><QrCode className="h-3.5 w-3.5" /></button></span>
          )}
        </td>
        <td className="py-2 pr-2 text-right tabular-nums">{m.pessoas}</td>
        <td className="py-2 pr-2 text-right tabular-nums">{m.whatsapp}</td>
        <td className="py-2 pr-2 text-right tabular-nums">{pct(m.whatsapp, m.pessoas)}</td>
        <td className="py-2 pr-2 text-right tabular-nums">{m.conversas}</td>
        <td className="py-2 pr-2 text-right tabular-nums" onClick={(e) => e.stopPropagation()}>
          {m.leads ? <a href={`/marketing/leads?canal=${c.id}`} data-sem-popup className="font-medium text-primary hover:underline" title={`${m.ganhos} ganho(s)`}>{m.leads}{m.ganhos ? <span className="ml-1 text-xs text-success">({m.ganhos}✓)</span> : null}</a> : 0}
        </td>
        <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">{c.naPagina ? m.cliquesNaPagina : "—"}</td>
      </tr>
    );
  }

  return (
    <div>
      <PageHeader title={`Canais${d?.empresa ? ` — ${d.empresa}` : ""}`}
        subtitle="Onde a empresa está e de onde vêm os clientes. Cada canal tem o seu link rastreado que leva ao WhatsApp. Troque a empresa no topo para ver os canais de outra."
        actions={aba === "canais" && <Button size="sm" disabled={!d} onClick={() => setCanalForm({ tipo: semWhats ? "WHATSAPP" : "INSTAGRAM", nome: semWhats ? "WhatsApp" : "Instagram — bio", valor: "", rotulo: semWhats ? "Fazer orçamento no WhatsApp" : "", naPagina: !!semWhats, codigo: "", ativo: true })}><Plus className="mr-1 h-4 w-4" />Novo canal</Button>} />
      <div className="space-y-4 px-8 pb-8">
        {!d || !tot || !pag ? (erro ? <p className="text-sm text-danger">{erro}</p> : <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>) : (
          <>
            {semWhats && (
              <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm text-foreground">
                Cadastre o canal <b>WhatsApp</b> da empresa — é para onde os links levam o cliente.
              </div>
            )}

            <div className="flex items-end gap-2 border-b border-border">
              {([["canais", `Canais (${ativos.length})`], ["pagina", "Página de links"], ["resultado", "Resultado"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setAba(k)}
                  className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
                    aba === k ? "border-blue-600 text-info" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground")}>{l}</button>
              ))}
              <span className="flex-1" />
              {aba !== "pagina" && <div className="pb-1.5"><SelectMenu value={dias} onChange={setDias} triggerClassName="h-8" options={[{ value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }, { value: "365", label: "Últimos 12 meses" }]} /></div>}
            </div>

            {aba === "resultado" && <section className="rounded-xl border border-border bg-card p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[["Pessoas", tot.pessoas], ["Visitas", tot.visitas], ["Foram ao WhatsApp", tot.whatsapp], ["Conversão", pct(tot.whatsapp, tot.pessoas)], ["Leads", tot.leads], ["Leads ganhos", tot.ganhos]].map(([k, v]) => (
                  <div key={k as string} className="rounded-lg bg-muted/50 px-3 py-2"><p className="text-xs text-muted-foreground">{k}</p><p className="text-xl font-semibold tabular-nums">{v}</p></div>
                ))}
              </div>
              {serie.length > 0 && (
                <div className="mt-4 flex h-20 items-end justify-end gap-0.5">
                  {serie.map((s) => (
                    <div key={s.dia} className="relative max-w-5 flex-1 rounded-t bg-primary/25" style={{ height: `${(s.v / maxSerie) * 100}%` }} title={`${s.dia.split("-").reverse().join("/")}: ${s.v} visitas · ${s.c} cliques`}>
                      <div className="absolute bottom-0 w-full rounded-t bg-success/70" style={{ height: `${s.v ? Math.min(100, (s.c / s.v) * 100) : 0}%` }} />
                    </div>
                  ))}
                </div>
              )}
              {d.origens.length > 0 && <p className="mt-3 text-xs text-muted-foreground">De onde abriram: {d.origens.map((o) => `${o.origem} (${o.visitas})`).join(" · ")}</p>}
            </section>}

            {aba === "canais" && <section className="overflow-hidden rounded-xl border border-border bg-card">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>
                  <th className="py-2 pl-3 pr-2 font-medium">Canal</th><th className="py-2 pr-2 font-medium" /><th className="py-2 pr-2 font-medium">Link rastreado</th>
                  <th className="py-2 pr-2 text-right font-medium">Pessoas</th><th className="py-2 pr-2 text-right font-medium">→ WhatsApp</th><th className="py-2 pr-2 text-right font-medium">Conv.</th><th className="py-2 pr-2 text-right font-medium" title="Conversas no WhatsApp que chegaram com o código deste canal">Conversas</th><th className="py-2 pr-2 text-right font-medium" title="Leads cadastrados com este canal (✓ = ganhos)">Leads</th>
                  <th className="py-2 pr-3 text-right font-medium" title="Cliques no botão deste canal na página de links">Cliques no botão</th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {ativos.map((c) => <Linha key={c.id} c={c} />)}
                  {d.semCanal.visitas > 0 && (
                    <tr className="text-muted-foreground"><td className="py-2 pl-3 pr-2 italic" colSpan={2}>Sem canal (link puro da página)</td>
                      <td className="py-2 pr-2"><span className="inline-flex items-center gap-1"><code className="text-xs">{base.replace(/^https?:\/\//, "")}</code><Copiar texto={base} /></span></td>
                      <td className="py-2 pr-2 text-right tabular-nums">{d.semCanal.pessoas}</td><td className="py-2 pr-2 text-right tabular-nums">{d.semCanal.whatsapp}</td>
                      <td className="py-2 pr-2 text-right tabular-nums">{pct(d.semCanal.whatsapp, d.semCanal.pessoas)}</td><td /><td /><td /></tr>
                  )}
                  {inativos.map((c) => <Linha key={c.id} c={c} />)}
                  {d.canais.length === 0 && <tr><td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">Nenhum canal ainda. Comece pelo WhatsApp da empresa.</td></tr>}
                </tbody>
              </table>
              <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">Quem chega pelo link de um canal manda no WhatsApp a mensagem com <b>(ref: CÓDIGO)</b> no fim — o atendente sabe de onde o cliente veio.</p>
            </section>}

            {aba === "pagina" && <div className="grid items-start gap-4 xl:grid-cols-[1fr_340px]">
            <section className="space-y-3 rounded-xl border border-border bg-card p-4">
              <div className="flex items-center gap-2"><h2 className="font-semibold">Página de links</h2>
                <span className="text-xs text-muted-foreground">o que o cliente vê ao abrir qualquer link — os botões são os canais marcados “botão na página”</span>
                <span className="flex-1" /><a href={`/l/${d.pagina.slug}`} target="_blank" rel="noopener" data-sem-popup className="inline-flex items-center gap-1 text-sm font-medium text-primary"><ExternalLink className="h-3.5 w-3.5" />Ver página</a></div>
              <div className="grid gap-3 lg:grid-cols-2">
                <div><label className={labelCls}>Endereço</label>
                  <div className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">{origin.replace(/^https?:\/\//, "")}/l/<Input value={pag.slug} onChange={(e) => setPag({ ...pag, slug: slugify(e.target.value) })} /></div>
                  {pag.slug !== d.pagina.slug && <p className="mt-1 text-xs text-warning">Mudar o endereço quebra todos os links já publicados.</p>}</div>
                <div><label className={labelCls}>Domínio próprio <span className="font-normal normal-case text-muted-foreground">(opcional)</span></label>
                  <Input className="mt-1" value={pag.dominio ?? ""} onChange={(e) => setPag({ ...pag, dominio: e.target.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") || null })} placeholder="link.suaempresa.com.br" />
                  <p className="mt-1 text-xs text-muted-foreground">Precisa estar apontado para o ERP (CNAME). Os links /l/{d.pagina.slug} continuam valendo.</p></div>
                <div><label className={labelCls}>Título</label><Input className="mt-1" value={pag.titulo} onChange={(e) => setPag({ ...pag, titulo: e.target.value })} /></div>
                <div><label className={labelCls}>Descrição</label><Textarea className="mt-1" rows={2} value={pag.descricao ?? ""} onChange={(e) => setPag({ ...pag, descricao: e.target.value })} placeholder="Tijolos e blocos cerâmicos · Santana/AP" /></div>
                <div><label className={labelCls}>Mensagem que já vem escrita no WhatsApp</label><Textarea className="mt-1" rows={2} value={pag.mensagem ?? ""} onChange={(e) => setPag({ ...pag, mensagem: e.target.value })} /></div>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-sm">Cor <input type="color" className="h-8 w-12 cursor-pointer rounded border border-border" value={pag.cor || "#ea580c"} onChange={(e) => setPag({ ...pag, cor: e.target.value })} /></label>
                <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={pag.ativo} onChange={(e) => setPag({ ...pag, ativo: e.target.checked })} />Página no ar</label>
                <span className="flex-1" />
                {msg && <span className={cn("text-sm", msg.ok ? "text-success" : "text-danger")}>{msg.txt}</span>}
                {pagSuja && <Button variant="outline" size="sm" onClick={() => { setPag(d.pagina); setMsg(null); }}>Descartar</Button>}
                <Button size="sm" disabled={!pagSuja || salvando} onClick={salvarPagina}>{salvando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}Salvar página</Button>
              </div>
            </section>
            {/* Prévia como o cliente vê (sem contar visita; atualiza ao salvar). */}
            <div className="mx-auto w-[340px] xl:sticky xl:top-4">
              <p className="mb-2 text-center text-[11px] font-semibold uppercase text-muted-foreground">Prévia no celular{pagSuja && " — salve para atualizar"}</p>
              <div className="h-[640px] overflow-hidden rounded-[2.2rem] border-[10px] border-foreground/85 bg-background shadow-lg">
                <iframe key={previaVer} src={`/l/${d.pagina.slug}?previa=1`} title="Prévia da página de links" className="h-full w-full" />
              </div>
            </div>
            </div>}
          </>
        )}
      </div>

      {canalForm && <CanalDialog inicial={canalForm} dias={dias} onClose={() => setCanalForm(null)} onSalvo={() => { setCanalForm(null); carregar().then(() => setPreviaVer((v) => v + 1)); }} />}
      {qr && <QrDialog url={qr.url} nome={qr.nome} onClose={() => setQr(null)} />}
    </div>
  );
}
