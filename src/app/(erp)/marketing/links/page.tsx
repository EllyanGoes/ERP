"use client";

// Marketing › Página de links (estilo Linktree) com rastreio por canal.
// Uma página pública por empresa (/l/<slug>); cada canal tem o seu link
// (/l/<slug>/<codigo>) e o botão de WhatsApp leva o código na mensagem.
import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useTabTitle } from "@/lib/tabs-context";
import { cn } from "@/lib/utils";
import { ArrowDown, ArrowUp, Check, Copy, ExternalLink, Link2, Loader2, Plus, QrCode, Save, Trash2 } from "lucide-react";

type Resumo = { id: string; slug: string; titulo: string; ativo: boolean; empresa: string; canais: number; visitas30: number; cliques30: number };
type Botao = { id?: string; tipo: string; rotulo: string; url: string | null; mensagem: string | null; ativo: boolean };
type Canal = { id?: string; codigo: string; nome: string; campanhaId: string | null; ativo: boolean };
type MetCanal = { canalId: string | null; visitas: number; pessoas: number; cliques: number; whatsapp: number };
type Detalhe = {
  id: string; empresaId: string; slug: string; titulo: string; descricao: string | null; whatsapp: string | null; mensagem: string | null; cor: string | null; ativo: boolean;
  botoes: Botao[]; canais: Canal[]; empresaNome: string;
  metricas: { dias: number; canais: MetCanal[]; botoes: { botaoId: string; cliques: number }[]; origens: { origem: string; visitas: number }[]; serie: { dia: string; tipo: string; n: number }[] };
};
type Empresa = { id: string; razaoSocial: string; nomeFantasia: string | null };

const TIPOS = [
  { value: "WHATSAPP", label: "WhatsApp" }, { value: "URL", label: "Site / link" }, { value: "INSTAGRAM", label: "Instagram" },
  { value: "MAPA", label: "Como chegar (mapa)" }, { value: "TELEFONE", label: "Ligar" },
];
const DICA_URL: Record<string, string> = {
  WHATSAPP: "Número (vazio = o da página)", URL: "https://…", INSTAGRAM: "@perfil", MAPA: "Endereço ou link do Google Maps", TELEFONE: "(96) 99999-9999",
};
const labelCls = "text-xs font-semibold uppercase tracking-wide text-foreground";
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const slugify = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" title="Copiar link" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      onClick={async () => { await navigator.clipboard.writeText(texto).catch(() => null); setOk(true); setTimeout(() => setOk(false), 1500); }}>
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

function NovaPagina({ empresas, onClose, onCriada }: { empresas: Empresa[]; onClose: () => void; onCriada: (id: string) => void }) {
  const [empresaId, setEmpresaId] = useState(empresas[0]?.id ?? "");
  const emp = empresas.find((e) => e.id === empresaId);
  const [titulo, setTitulo] = useState(emp?.nomeFantasia || emp?.razaoSocial || "");
  const [slug, setSlug] = useState(slugify(titulo));
  const [whatsapp, setWhatsapp] = useState("");
  const [erro, setErro] = useState(""); const [salvando, setSalvando] = useState(false);
  async function criar() {
    setSalvando(true); setErro("");
    const r = await fetch("/api/marketing/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empresaId, titulo, slug, whatsapp }) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setErro(j.error || "Não foi possível criar."); return; }
    onCriada(j.data.id);
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Nova página de links</DialogTitle><DialogDescription>Uma por empresa. Já nasce com o botão de WhatsApp e os canais mais comuns.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div><label className={labelCls}>Empresa</label>
            <SelectMenu className="mt-1" value={empresaId} options={empresas.map((e) => ({ value: e.id, label: e.nomeFantasia || e.razaoSocial }))}
              onChange={(v) => { setEmpresaId(v); const e = empresas.find((x) => x.id === v); const t = e?.nomeFantasia || e?.razaoSocial || ""; setTitulo(t); setSlug(slugify(t)); }} />
          </div>
          <div><label className={labelCls}>Título</label><Input className="mt-1" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></div>
          <div><label className={labelCls}>Endereço</label>
            <div className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">/l/<Input value={slug} onChange={(e) => setSlug(slugify(e.target.value))} /></div>
          </div>
          <div><label className={labelCls}>WhatsApp da empresa</label><Input className="mt-1" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="55 96 99999-9999" /></div>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button disabled={salvando || !empresaId || titulo.trim().length < 2 || slug.length < 2} onClick={criar}>{salvando && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Criar</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function LinksPage() {
  useTabTitle("Página de links");
  const [lista, setLista] = useState<Resumo[] | null>(null);
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [selId, setSelId] = usePersistedState<string>("mkt-links:sel", "");
  const [dias, setDias] = usePersistedState<string>("mkt-links:dias", "30");
  const [d, setD] = useState<Detalhe | null>(null);
  const [form, setForm] = useState<Detalhe | null>(null);
  const [nova, setNova] = useState(false);
  const [qr, setQr] = useState<{ url: string; nome: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; txt: string } | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const carregarLista = useCallback(async () => {
    const r = await fetch("/api/marketing/links").then((x) => x.json()).catch(() => ({ data: [] }));
    setLista(r.data ?? []);
    if (r.data?.length && !r.data.some((p: Resumo) => p.id === selId)) setSelId(r.data[0].id);
  }, [selId, setSelId]);
  useEffect(() => { carregarLista(); fetch("/api/empresas").then((x) => x.json()).then(setEmpresas).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const carregar = useCallback(async (trocarForm = false) => {
    if (!selId) { setD(null); setForm(null); return; }
    const r = await fetch(`/api/marketing/links/${selId}?dias=${dias}`).then((x) => x.json()).catch(() => null);
    if (r?.data) { setD(r.data); setForm((f) => (!trocarForm && f && f.id === r.data.id ? f : r.data)); }
  }, [selId, dias]);
  useEffect(() => { carregar(); }, [carregar]);

  const sujo = useMemo(() => !!form && !!d && JSON.stringify({ ...form, metricas: null }) !== JSON.stringify({ ...d, metricas: null }), [form, d]);
  const set = (p: Partial<Detalhe>) => setForm((f) => (f ? { ...f, ...p } : f));
  const setBotao = (i: number, p: Partial<Botao>) => setForm((f) => (f ? { ...f, botoes: f.botoes.map((b, j) => (j === i ? { ...b, ...p } : b)) } : f));
  const setCanal = (i: number, p: Partial<Canal>) => setForm((f) => (f ? { ...f, canais: f.canais.map((c, j) => (j === i ? { ...c, ...p } : c)) } : f));
  const mover = (i: number, dir: -1 | 1) => setForm((f) => {
    if (!f) return f; const b = [...f.botoes]; const j = i + dir; if (j < 0 || j >= b.length) return f; [b[i], b[j]] = [b[j], b[i]]; return { ...f, botoes: b };
  });

  async function salvar() {
    if (!form) return;
    setSalvando(true); setMsg(null);
    const r = await fetch(`/api/marketing/links/${form.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setMsg({ ok: false, txt: j.error || "Não foi possível salvar." }); return; }
    setMsg({ ok: true, txt: "Salvo." }); await carregar(true); carregarLista();
  }

  const m = d?.metricas;
  const tot = useMemo(() => (m ? m.canais.reduce((s, c) => ({ pessoas: s.pessoas + c.pessoas, visitas: s.visitas + c.visitas, whatsapp: s.whatsapp + c.whatsapp }), { pessoas: 0, visitas: 0, whatsapp: 0 }) : null), [m]);
  const serie = useMemo(() => {
    if (!m) return [];
    const map = new Map<string, { v: number; c: number }>();
    for (const s of m.serie) { const x = map.get(s.dia) ?? { v: 0, c: 0 }; if (s.tipo === "VISITA") x.v += s.n; else x.c += s.n; map.set(s.dia, x); }
    return Array.from(map.entries()).map(([dia, x]) => ({ dia, ...x }));
  }, [m]);
  const maxSerie = Math.max(1, ...serie.map((s) => s.v));
  const base = form ? `${origin}/l/${form.slug}` : "";

  return (
    <div>
      <PageHeader title="Página de links" subtitle="Link da bio do Instagram (estilo Linktree) que leva ao WhatsApp e mostra de qual canal cada cliente veio."
        actions={<Button size="sm" onClick={() => setNova(true)} disabled={!empresas.length}><Plus className="mr-1 h-4 w-4" />Nova página</Button>} />
      <div className="space-y-4 px-8 pb-8">

      {lista && lista.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {lista.map((p) => (
            <button key={p.id} onClick={() => { setSelId(p.id); setForm(null); setMsg(null); }}
              className={cn("rounded-lg border px-3 py-2 text-left text-sm", p.id === selId ? "border-primary bg-primary/5" : "border-border hover:bg-muted", !p.ativo && "opacity-60")}>
              <span className="font-medium">{p.titulo}</span>
              <span className="block text-xs text-muted-foreground">/l/{p.slug} · {p.visitas30} visitas · {p.cliques30} cliques (30d)</span>
            </button>
          ))}
        </div>
      )}

      {!lista ? <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        : lista.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-6 py-14 text-center">
            <Link2 className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 font-medium">Nenhuma página ainda</p>
            <p className="mt-1 text-sm text-muted-foreground">Crie a página da empresa e cole o link na bio do Instagram.</p>
            <Button className="mt-4" size="sm" onClick={() => setNova(true)}><Plus className="mr-1 h-4 w-4" />Nova página</Button>
          </div>
        ) : !form || !m || !tot ? <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div> : (
          <>
            {/* Resultado */}
            <section className="rounded-xl border border-border bg-card p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">Resultado</h2>
                <SelectMenu value={dias} onChange={setDias} triggerClassName="h-8" options={[{ value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }, { value: "365", label: "Últimos 12 meses" }]} />
                <span className="flex-1" />
                <a href={`/l/${d!.slug}`} target="_blank" rel="noopener" data-sem-popup className="inline-flex items-center gap-1 text-sm font-medium text-primary"><ExternalLink className="h-3.5 w-3.5" />Abrir página</a>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[["Pessoas", tot.pessoas], ["Visitas", tot.visitas], ["Foram ao WhatsApp", tot.whatsapp], ["Conversão", pct(tot.whatsapp, tot.pessoas)]].map(([k, v]) => (
                  <div key={k as string} className="rounded-lg bg-muted/50 px-3 py-2"><p className="text-xs text-muted-foreground">{k}</p><p className="text-xl font-semibold tabular-nums">{v}</p></div>
                ))}
              </div>
              {serie.length > 0 && (
                <div className="mt-4 flex h-24 items-end justify-end gap-0.5" title="Visitas por dia (verde = cliques)">
                  {serie.map((s) => (
                    <div key={s.dia} className="relative max-w-5 flex-1 rounded-t bg-primary/25" style={{ height: `${(s.v / maxSerie) * 100}%` }} title={`${s.dia.split("-").reverse().join("/")}: ${s.v} visitas · ${s.c} cliques`}>
                      <div className="absolute bottom-0 w-full rounded-t bg-success/70" style={{ height: `${s.v ? Math.min(100, (s.c / s.v) * 100) : 0}%` }} />
                    </div>
                  ))}
                </div>
              )}
              {m.origens.length > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">De onde abriram: {m.origens.map((o) => `${o.origem} (${o.visitas})`).join(" · ")}</p>
              )}
            </section>

            {/* Canais */}
            <section className="rounded-xl border border-border bg-card p-4">
              <div className="mb-1 flex items-center gap-2"><h2 className="font-semibold">Canais</h2>
                <span className="text-xs text-muted-foreground">use um link diferente em cada lugar — é assim que o ERP sabe de onde o cliente veio</span></div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground"><tr>
                    <th className="py-2 pr-2 font-medium">Canal</th><th className="py-2 pr-2 font-medium">Código</th><th className="py-2 pr-2 font-medium">Link</th>
                    <th className="py-2 pr-2 text-right font-medium">Pessoas</th><th className="py-2 pr-2 text-right font-medium">WhatsApp</th><th className="py-2 pr-2 text-right font-medium">Conv.</th><th />
                  </tr></thead>
                  <tbody className="divide-y divide-border">
                    {form.canais.map((c, i) => {
                      const mc = m.canais.find((x) => x.canalId === c.id);
                      const url = `${base}/${c.codigo}`;
                      return (
                        <tr key={c.id ?? `n${i}`} className={cn(!c.ativo && "opacity-50")}>
                          <td className="py-1.5 pr-2"><Input className="h-8" value={c.nome} onChange={(e) => setCanal(i, { nome: e.target.value })} /></td>
                          <td className="py-1.5 pr-2"><Input className="h-8 w-32 font-mono text-xs" value={c.codigo} onChange={(e) => setCanal(i, { codigo: slugify(e.target.value) })} /></td>
                          <td className="py-1.5 pr-2"><span className="inline-flex max-w-[260px] items-center gap-1"><code className="truncate text-xs">{url.replace(/^https?:\/\//, "")}</code>
                            {c.id && <><Copiar texto={url} /><button type="button" title="QR code" className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => setQr({ url, nome: c.nome })}><QrCode className="h-3.5 w-3.5" /></button></>}</span></td>
                          <td className="py-1.5 pr-2 text-right tabular-nums">{mc?.pessoas ?? 0}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums">{mc?.whatsapp ?? 0}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums">{pct(mc?.whatsapp ?? 0, mc?.pessoas ?? 0)}</td>
                          <td className="py-1.5 text-right">
                            <button type="button" title={c.ativo ? "Desativar" : "Reativar"} className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setCanal(i, { ativo: !c.ativo })}>{c.ativo ? "desativar" : "reativar"}</button>
                          </td>
                        </tr>
                      );
                    })}
                    {(() => { const sem = m.canais.find((x) => x.canalId === null); return sem && (
                      <tr className="text-muted-foreground"><td className="py-1.5 pr-2 italic" colSpan={2}>Sem canal (link puro)</td>
                        <td className="py-1.5 pr-2"><span className="inline-flex items-center gap-1"><code className="text-xs">{base.replace(/^https?:\/\//, "")}</code><Copiar texto={base} /></span></td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{sem.pessoas}</td><td className="py-1.5 pr-2 text-right tabular-nums">{sem.whatsapp}</td><td className="py-1.5 pr-2 text-right tabular-nums">{pct(sem.whatsapp, sem.pessoas)}</td><td /></tr>
                    ); })()}
                  </tbody>
                </table>
              </div>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => set({ canais: [...form.canais, { codigo: "", nome: "", campanhaId: null, ativo: true }] })}><Plus className="mr-1 h-3.5 w-3.5" />Canal</Button>
              <p className="mt-2 text-xs text-muted-foreground">Quem chega pelo link de um canal manda no WhatsApp a mensagem com <b>(ref: CÓDIGO)</b> no fim — o atendente vê de onde o cliente veio.</p>
            </section>

            {/* Página e botões */}
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                <h2 className="font-semibold">Página</h2>
                <div><label className={labelCls}>Empresa</label>
                  <SelectMenu className="mt-1" value={form.empresaId} onChange={(v) => set({ empresaId: v })} options={empresas.map((e) => ({ value: e.id, label: e.nomeFantasia || e.razaoSocial }))} /></div>
                <div><label className={labelCls}>Endereço</label>
                  <div className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">{origin.replace(/^https?:\/\//, "")}/l/<Input value={form.slug} onChange={(e) => set({ slug: slugify(e.target.value) })} /></div>
                  {d && form.slug !== d.slug && <p className="mt-1 text-xs text-warning">Mudar o endereço quebra os links já publicados (bio, QR impresso).</p>}</div>
                <div><label className={labelCls}>Título</label><Input className="mt-1" value={form.titulo} onChange={(e) => set({ titulo: e.target.value })} /></div>
                <div><label className={labelCls}>Descrição</label><Textarea className="mt-1" rows={2} value={form.descricao ?? ""} onChange={(e) => set({ descricao: e.target.value })} placeholder="Tijolos e blocos cerâmicos · Santana/AP" /></div>
                <div><label className={labelCls}>WhatsApp da empresa</label><Input className="mt-1" value={form.whatsapp ?? ""} onChange={(e) => set({ whatsapp: e.target.value })} placeholder="5596999999999" />
                  <p className="mt-1 text-xs text-muted-foreground">Com 55 e DDD, só números.</p></div>
                <div><label className={labelCls}>Mensagem que já vem escrita</label><Textarea className="mt-1" rows={2} value={form.mensagem ?? ""} onChange={(e) => set({ mensagem: e.target.value })} /></div>
                <div className="flex items-center gap-3">
                  <div><label className={labelCls}>Cor</label><input type="color" className="mt-1 block h-9 w-16 cursor-pointer rounded border border-border" value={form.cor || "#ea580c"} onChange={(e) => set({ cor: e.target.value })} /></div>
                  <label className="mt-5 inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={form.ativo} onChange={(e) => set({ ativo: e.target.checked })} />Página no ar</label>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-card p-4">
                <h2 className="font-semibold">Botões</h2>
                {form.botoes.map((b, i) => (
                  <div key={b.id ?? `n${i}`} className={cn("space-y-2 rounded-lg border border-border p-3", !b.ativo && "opacity-60")}>
                    <div className="flex items-center gap-2">
                      <SelectMenu className="w-40" value={b.tipo} onChange={(v) => setBotao(i, { tipo: v })} options={TIPOS} />
                      <Input className="h-9 flex-1" value={b.rotulo} onChange={(e) => setBotao(i, { rotulo: e.target.value })} placeholder="Texto do botão" />
                      <span className="text-xs tabular-nums text-muted-foreground" title="Cliques no período">{m.botoes.find((x) => x.botaoId === b.id)?.cliques ?? 0} cliques</span>
                    </div>
                    <Input className="h-9" value={b.url ?? ""} onChange={(e) => setBotao(i, { url: e.target.value })} placeholder={DICA_URL[b.tipo]} />
                    {b.tipo === "WHATSAPP" && <Input className="h-9" value={b.mensagem ?? ""} onChange={(e) => setBotao(i, { mensagem: e.target.value })} placeholder="Mensagem própria (vazio = a da página)" />}
                    <div className="flex items-center gap-1 text-xs">
                      <label className="mr-auto inline-flex items-center gap-1.5"><input type="checkbox" checked={b.ativo} onChange={(e) => setBotao(i, { ativo: e.target.checked })} />Aparece na página</label>
                      <button type="button" title="Subir" className="rounded p-1 hover:bg-muted" onClick={() => mover(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" title="Descer" className="rounded p-1 hover:bg-muted" onClick={() => mover(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" title="Remover" className="rounded p-1 text-danger hover:bg-muted" onClick={() => set({ botoes: form.botoes.filter((_, j) => j !== i) })}><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => set({ botoes: [...form.botoes, { tipo: "URL", rotulo: "", url: "", mensagem: null, ativo: true }] })}><Plus className="mr-1 h-3.5 w-3.5" />Botão</Button>
              </div>
            </section>

            <div className="sticky bottom-0 flex items-center justify-end gap-3 border-t border-border bg-background/95 py-3">
              {msg && <span className={cn("text-sm", msg.ok ? "text-success" : "text-danger")}>{msg.txt}</span>}
              {sujo && <Button variant="outline" onClick={() => { setForm(d); setMsg(null); }}>Descartar</Button>}
              <Button disabled={!sujo || salvando} onClick={salvar}>{salvando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}Salvar</Button>
            </div>
          </>
        )}
      </div>

      {nova && <NovaPagina empresas={empresas} onClose={() => setNova(false)} onCriada={(id) => { setNova(false); setSelId(id); setForm(null); carregarLista(); }} />}
      {qr && <QrDialog url={qr.url} nome={qr.nome} onClose={() => setQr(null)} />}
    </div>
  );
}
