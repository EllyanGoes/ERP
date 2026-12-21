"use client";

// ── E-mail ───────────────────────────────────────────────────────────────────
// Caixas de e-mail (IMAP/SMTP) dentro do ERP: pastas, lista, leitura e
// responder/encaminhar/novo. Cada caixa é vista só pelos usuários marcados na
// configuração (ADMIN configura em "Configurar caixas").
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import ArquivoViewer, { type ArquivoVisualizavel } from "@/components/shared/ArquivoViewer";
import ConfigurarCaixas from "@/components/email/ConfigurarCaixas";
import Composer, { type Rascunho } from "@/components/email/Composer";
import Descadastrados from "@/components/email/Descadastrados";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePersistedState } from "@/lib/use-persisted-state";
import { useTabTitle } from "@/lib/tabs-context";
import { cn, formatDateTime } from "@/lib/utils";
import {
  Inbox, Send, FileText, Trash2, ShieldAlert, Archive, Folder, Search, RefreshCw, Settings, PenSquare,
  Reply, ReplyAll, Forward, Paperclip, Star, MailOpen, Mail, Image as ImageIcon, Download, Eye, Loader2, Check, CheckCheck, Inbox as InboxAll, BellOff, MailX,
} from "lucide-react";

type Caixa = { id: string; nome: string; email: string; temSenha: boolean; acesso: boolean; ativo: boolean };
type Pasta = { path: string; nome: string; especial: string | null; naoLidas?: number; total?: number };
type Pessoa = { nome: string; email: string };
type Item = { caixaId?: string; uid: number; assunto: string; de: Pessoa[]; para: Pessoa[]; data: string | null; lida: boolean; estrela: boolean; respondida: boolean; temAnexo: boolean };
type Anexo = { idx: number; nome: string; tipo: string; tamanho: number };
type Mensagem = {
  caixaId?: string; uid: number; pasta: string; assunto: string; de: Pessoa[]; para: Pessoa[]; cc: Pessoa[]; responderPara: Pessoa[];
  data: string | null; messageId: string | null; references: string[]; html: string | null; texto: string; estrela: boolean; anexos: Anexo[];
  descadastro: { metodo: "UM_CLIQUE" | "EMAIL" | "LINK" } | null;
};

const TODAS = "__todas__";
const CORES = ["bg-info/15 text-info", "bg-success/15 text-success", "bg-warning/15 text-warning", "bg-primary/15 text-primary", "bg-danger/15 text-danger"];
const ICONE: Record<string, typeof Inbox> = { "\\Inbox": Inbox, "\\Sent": Send, "\\Drafts": FileText, "\\Trash": Trash2, "\\Junk": ShieldAlert, "\\Archive": Archive };
const pessoa = (p?: Pessoa) => (p ? p.nome || p.email : "");
const fmtTam = (b: number) => (b > 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1000))} KB`);
function quando(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso), hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", ...(d.getFullYear() !== hoje.getFullYear() ? { year: "2-digit" } : {}) });
}
const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** HTML do e-mail num iframe isolado (sem scripts); imagens externas só se liberadas. */
function CorpoEmail({ msg, imagens }: { msg: Mensagem; imagens: boolean }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [altura, setAltura] = useState(300);
  const doc = useMemo(() => {
    const csp = `default-src 'none'; style-src 'unsafe-inline' data:; font-src data:; img-src data: ${imagens ? "https: http:" : ""};`;
    const corpo = msg.html ?? `<pre style="white-space:pre-wrap;font-family:inherit">${escHtml(msg.texto)}</pre>`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{margin:0;padding:16px;font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:14px;color:#111;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${corpo}</body></html>`;
  }, [msg, imagens]);
  return (
    <iframe
      ref={ref} title="Conteúdo do e-mail" srcDoc={doc}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className="w-full rounded-md border border-border bg-white"
      style={{ height: altura }}
      onLoad={() => { const h = ref.current?.contentDocument?.documentElement.scrollHeight; if (h) setAltura(Math.min(h + 20, 20000)); }}
    />
  );
}

export default function EmailPage() {
  useTabTitle("E-mail");
  const [caixas, setCaixas] = useState<Caixa[]>([]);
  const [admin, setAdmin] = useState(false);
  const [carregandoCaixas, setCarregandoCaixas] = useState(true);
  const [caixaId, setCaixaId] = usePersistedState<string | null>("email:caixa", null);
  const [pasta, setPasta] = usePersistedState<string>("email:pasta", "INBOX");
  const [pastas, setPastas] = useState<Pasta[]>([]);
  const [itens, setItens] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [soNaoLidas, setSoNaoLidas] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<Mensagem | null>(null);
  const [abrindo, setAbrindo] = useState<number | null>(null);
  const [imagens, setImagens] = useState(false);
  const [viewer, setViewer] = useState<ArquivoVisualizavel | null>(null);
  const [config, setConfig] = useState(false);
  const [verDescadastros, setVerDescadastros] = useState(false);
  const [descadastrando, setDescadastrando] = useState(false);
  const [avisoDesc, setAvisoDesc] = useState<{ ok: boolean; txt: string } | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const sp = useSearchParams();
  const pedidoUid = useRef<number | null>(null);
  const avisarTopo = () => window.dispatchEvent(new Event("erp:email-mudou"));
  const [naoLidasUnif, setNaoLidasUnif] = useState<Record<string, number>>({});

  const carregarCaixas = useCallback(async () => {
    setCarregandoCaixas(true);
    const r = await fetch("/api/email/caixas").then((x) => x.json()).catch(() => ({ data: [] }));
    const lista: Caixa[] = r.data ?? [];
    setCaixas(lista); setAdmin(!!r.admin); setCarregandoCaixas(false);
    const minhas = lista.filter((c) => c.acesso);
    // Mais de uma caixa: abre na Caixa de entrada unificada.
    setCaixaId((atual) => (atual === TODAS && minhas.length > 1) || (atual && minhas.some((c) => c.id === atual)) ? atual : minhas.length > 1 ? TODAS : minhas[0]?.id ?? null);
  }, [setCaixaId]);
  useEffect(() => { carregarCaixas(); }, [carregarCaixas]);

  const unificada = caixaId === TODAS;
  const caixa = unificada ? null : caixas.find((c) => c.id === caixaId) ?? null;
  const caixaDe = (id?: string | null) => caixas.find((c) => c.id === (id ?? caixaId)) ?? null;
  const pastaAtual = unificada ? "INBOX" : pasta;
  const idxCaixa = (id?: string) => Math.max(0, caixas.filter((c) => c.acesso).findIndex((c) => c.id === id));

  // Vindo do envelope do topo: ?caixa=…&uid=… abre a caixa (e a mensagem).
  useEffect(() => {
    const cx = sp.get("caixa"); const uid = Number(sp.get("uid"));
    if (!cx) return;
    setCaixaId(cx); setPasta("INBOX");
    pedidoUid.current = uid || null;
  }, [sp, setCaixaId, setPasta]);

  const carregarPastas = useCallback(async () => {
    if (unificada || !caixa?.temSenha) { setPastas([]); return; }
    const r = await fetch(`/api/email/caixas/${caixa.id}/pastas`).then((x) => x.json()).catch(() => ({}));
    if (r.data) setPastas(r.data);
  }, [caixa?.id, caixa?.temSenha, unificada]);

  const carregarLista = useCallback(async () => {
    if (!unificada && !caixa?.temSenha) { setItens([]); setTotal(0); return; }
    setCarregando(true); setErro(null);
    const q = new URLSearchParams({ pasta, pagina: String(pagina) });
    if (buscaAplicada) q.set("busca", buscaAplicada);
    if (soNaoLidas) q.set("filtro", "naoLidas");
    const url = unificada ? `/api/email/unificada?${q}` : `/api/email/caixas/${caixa!.id}/mensagens?${q}`;
    const r = await fetch(url).then((x) => x.json()).catch(() => ({ error: "Falha de rede" }));
    setCarregando(false);
    if (r.error) { setErro(r.error); setItens([]); return; }
    setItens(r.data); setTotal(r.total);
    if (unificada) { setNaoLidasUnif(r.naoLidas ?? {}); if (r.erro) setErro(r.erro); }
  }, [caixa?.id, caixa?.temSenha, unificada, pasta, pagina, buscaAplicada, soNaoLidas]);

  useEffect(() => { carregarPastas(); }, [carregarPastas]);
  useEffect(() => { carregarLista(); }, [carregarLista]);
  useEffect(() => { setAberta(null); setPagina(1); }, [caixaId, pasta, buscaAplicada, soNaoLidas]);

  // Atualiza sozinho a cada 2 minutos (aba visível).
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") { carregarLista(); carregarPastas(); } }, 120_000);
    return () => clearInterval(t);
  }, [carregarLista, carregarPastas]);

  useEffect(() => {
    const uid = pedidoUid.current;
    if (!uid || !caixa || pasta !== "INBOX" || carregando) return;
    pedidoUid.current = null;
    abrir(itens.find((i) => i.uid === uid) ?? { uid, lida: false } as Item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itens, caixa?.id, pasta, carregando]);

  type Ref = { uid: number; caixaId?: string };
  const cxId = (r: Ref) => r.caixaId ?? caixa?.id ?? null;
  const mesma = (a: Ref | null, b: Ref) => !!a && a.uid === b.uid && cxId(a) === cxId(b);
  const urlMsg = (r: Ref) => `/api/email/caixas/${cxId(r)}/mensagens/${r.uid}?pasta=${encodeURIComponent(pastaAtual)}`;
  function contarLida(r: Ref, delta: number) {
    if (unificada) { const id = cxId(r)!; setNaoLidasUnif((m) => ({ ...m, [id]: Math.max(0, (m[id] ?? 0) + delta) })); }
    else setPastas((ps) => ps.map((p) => (p.path === pasta ? { ...p, naoLidas: Math.max(0, (p.naoLidas ?? 0) + delta) } : p)));
  }

  async function abrir(it: Item) {
    setAvisoDesc(null);
    const id = cxId(it);
    if (!id) return;
    setAbrindo(it.uid); setImagens(false);
    const r = await fetch(urlMsg(it)).then((x) => x.json()).catch(() => ({ error: "Falha de rede" }));
    setAbrindo(null);
    if (r.error) { setErro(r.error); return; }
    setAberta({ ...r.data, caixaId: id });
    if (!it.lida) {
      setItens((l) => l.map((x) => (mesma(x, it) ? { ...x, lida: true } : x)));
      contarLida(it, -1);
      avisarTopo();
    }
  }

  async function marcar(ref: Ref, mud: { lida?: boolean; estrela?: boolean }) {
    if (!cxId(ref)) return;
    const antes = itens.find((x) => mesma(x, ref));
    setItens((l) => l.map((x) => (mesma(x, ref) ? { ...x, ...mud } : x)));
    if (mesma(aberta, ref) && mud.estrela !== undefined) setAberta((a) => (a ? { ...a, estrela: mud.estrela! } : a));
    if (mud.lida !== undefined && antes && antes.lida !== mud.lida) contarLida(ref, mud.lida ? -1 : 1);
    await fetch(urlMsg(ref), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mud) });
    avisarTopo();
  }

  async function excluir(ref: Ref) {
    if (!cxId(ref)) return;
    const r = await fetch(urlMsg(ref), { method: "DELETE" }).then((x) => x.json());
    if (r.error) { setErro(r.error); return; }
    setItens((l) => l.filter((x) => !mesma(x, ref)));
    if (mesma(aberta, ref)) setAberta(null);
    carregarPastas(); avisarTopo();
  }

  async function marcarTodasLidas() {
    const alvos = unificada ? caixas.filter((c) => c.acesso && c.temSenha).map((c) => c.id) : caixa ? [caixa.id] : [];
    const onde = unificada ? "de todas as caixas" : `de "${pastas.find((p) => p.path === pasta)?.nome ?? pasta}" (${caixa?.email})`;
    if (!alvos.length || !window.confirm(`Marcar todas as mensagens ${onde} como lidas?`)) return;
    setItens((l) => l.map((x) => ({ ...x, lida: true })));
    await Promise.all(alvos.map((id) => fetch(`/api/email/caixas/${id}/marcar-lidas?pasta=${encodeURIComponent(pastaAtual)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ todas: true }),
    })));
    carregarLista(); carregarPastas(); avisarTopo();
  }

  // Cancelar inscrição pelo List-Unsubscribe (o servidor relê o cabeçalho).
  async function descadastrar(m: Mensagem) {
    const quem = m.de[0]?.email || "este remetente";
    const msg = m.descadastro?.metodo === "LINK"
      ? `Abrir a página de descadastro de ${quem}? Lá o remetente pede para você confirmar.`
      : `Cancelar a inscrição de ${quem}? Você deixa de receber os e-mails dessa lista nesta caixa.`;
    if (!confirm(msg)) return;
    setDescadastrando(true); setAvisoDesc(null);
    try {
      const r = await fetch(`${urlMsg(m).replace("?", "/descadastrar?")}`, { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Não foi possível cancelar a inscrição.");
      if (j.abrir) { window.open(j.abrir, "_blank", "noopener,noreferrer"); setAvisoDesc({ ok: true, txt: "Página do remetente aberta em outra aba — confirme o descadastro lá." }); }
      else setAvisoDesc({ ok: true, txt: j.metodo === "EMAIL" ? `Pedido de descadastro enviado a ${quem}. Pode levar alguns dias.` : `Inscrição cancelada. ${quem} pode levar alguns dias para parar de enviar.` });
    } catch (e) {
      setAvisoDesc({ ok: false, txt: e instanceof Error ? e.message : "Erro de conexão." });
    } finally { setDescadastrando(false); }
  }

  function citacao(m: Mensagem) {
    const cab = `Em ${m.data ? formatDateTime(m.data) : ""}, ${escHtml(pessoa(m.de[0]))} &lt;${escHtml(m.de[0]?.email ?? "")}&gt; escreveu:`;
    return `${cab}<br>${m.html ?? escHtml(m.texto).replace(/\n/g, "<br>")}`;
  }
  function responder(m: Mensagem, todos: boolean) {
    const eu = caixaDe(m.caixaId)?.email.toLowerCase();
    const remet = (m.responderPara.length ? m.responderPara : m.de).map((p) => p.email);
    const outros = todos ? [...m.para, ...m.cc].map((p) => p.email).filter((e) => e.toLowerCase() !== eu && !remet.includes(e)) : [];
    setRascunho({
      modo: todos ? "responderTodos" : "responder",
      para: remet.join(", "), cc: outros.join(", "),
      assunto: /^re:/i.test(m.assunto) ? m.assunto : `Re: ${m.assunto}`,
      citacaoHtml: citacao(m), inReplyTo: m.messageId ?? undefined,
      references: [...m.references, ...(m.messageId ? [m.messageId] : [])].join(" "),
      respondendo: { pasta: m.pasta, uid: m.uid }, caixaId: m.caixaId,
    });
  }
  function encaminhar(m: Mensagem) {
    setRascunho({
      modo: "encaminhar", para: "", cc: "",
      assunto: /^(enc|fwd?):/i.test(m.assunto) ? m.assunto : `Enc: ${m.assunto}`,
      citacaoHtml: `---------- Mensagem encaminhada ----------<br>De: ${escHtml(pessoa(m.de[0]))} &lt;${escHtml(m.de[0]?.email ?? "")}&gt;<br>Assunto: ${escHtml(m.assunto)}<br><br>${m.html ?? escHtml(m.texto).replace(/\n/g, "<br>")}`,
      encaminhar: { pasta: m.pasta, uid: m.uid, anexos: m.anexos.map((a) => a.nome) }, caixaId: m.caixaId,
    });
  }

  const urlAnexo = (a: Anexo, download = false) =>
    `/api/email/caixas/${aberta?.caixaId}/mensagens/${aberta?.uid}/anexos/${a.idx}?pasta=${encodeURIComponent(aberta?.pasta ?? pastaAtual)}${download ? "&download=1" : ""}`;
  const visualizavel = (a: Anexo) => /^(application\/pdf|image\/(png|jpe?g|gif|webp)|text\/plain)$/i.test(a.tipo);
  const temImagemExterna = !!aberta?.html && /<img[^>]+src=["']?https?:/i.test(aberta.html);
  const minhas = caixas.filter((c) => c.acesso);
  const paginas = Math.max(1, Math.ceil(total / 50));

  // ── Estados vazios ──
  if (!carregandoCaixas && !minhas.length) {
    return (
      <div className="p-6">
        <div className="mx-auto max-w-lg rounded-xl border border-border p-8 text-center">
          <Mail className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <h1 className="text-lg font-semibold">Nenhuma caixa de e-mail para você</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {admin ? "Cadastre as caixas (ex.: financeiro@dyflow.com.br) e escolha quem pode ver cada uma." : "Peça ao administrador para liberar uma caixa de e-mail para o seu usuário."}
          </p>
          {admin && <Button className="mt-4" onClick={() => setConfig(true)}><Settings className="mr-1.5 h-4 w-4" />Configurar caixas</Button>}
        </div>
        {verDescadastros && <Descadastrados onClose={() => setVerDescadastros(false)} />}
      {config && <ConfigurarCaixas onClose={() => { setConfig(false); carregarCaixas(); }} />}
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-6.5rem)] min-h-[520px] overflow-hidden">
      {/* ── Caixas e pastas ── */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-border">
        <div className="p-3">
          <Button className="w-full" size="sm" disabled={!minhas.some((c) => c.temSenha)}
            onClick={() => setRascunho({ modo: "novo", para: "", cc: "", assunto: "", caixaId: caixa?.temSenha ? caixa.id : minhas.find((c) => c.temSenha)?.id })}>
            <PenSquare className="mr-1.5 h-4 w-4" />Escrever
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {minhas.length > 1 && (
            <div className="mb-2">
              <p className="px-2 py-1.5 text-xs font-semibold text-foreground">Todas as caixas</p>
              <button onClick={() => { setCaixaId(TODAS); setPasta("INBOX"); }}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1 text-sm", unificada ? "bg-primary/10 font-medium text-primary" : "text-foreground hover:bg-muted")}>
                <InboxAll className="h-4 w-4 shrink-0" /><span className="flex-1 truncate text-left">Caixa de entrada</span>
                {Object.values(naoLidasUnif).reduce((a, b) => a + b, 0) > 0 && <span className="text-xs font-semibold">{Object.values(naoLidasUnif).reduce((a, b) => a + b, 0)}</span>}
              </button>
              <div className="mt-1 space-y-0.5 pl-8">
                {minhas.map((c, i) => (
                  <span key={c.id} className="flex items-center gap-1.5 text-[11px] text-muted-foreground" title={c.email}>
                    <span className={cn("h-2 w-2 rounded-full", CORES[i % CORES.length].split(" ")[0])} />{c.nome}
                    {!!naoLidasUnif[c.id] && <span className="ml-auto">{naoLidasUnif[c.id]}</span>}
                  </span>
                ))}
              </div>
            </div>
          )}
          {minhas.map((c) => (
            <div key={c.id} className="mb-2">
              <button
                onClick={() => { setCaixaId(c.id); setPasta("INBOX"); }}
                className={cn("w-full truncate rounded-md px-2 py-1.5 text-left text-xs font-semibold", c.id === caixaId ? "text-foreground" : "text-muted-foreground hover:bg-muted")}
                title={c.email}
              >
                {c.nome}<span className="block truncate text-[11px] font-normal text-muted-foreground">{c.email}</span>
              </button>
              {c.id === caixaId && !c.temSenha && (
                <p className="px-2 py-1 text-[11px] text-warning">Senha não informada{admin ? " — em Configurar caixas" : ""}.</p>
              )}
              {c.id === caixaId && pastas.map((p) => {
                const Ic = (p.especial && ICONE[p.especial]) || Folder;
                return (
                  <button key={p.path} onClick={() => setPasta(p.path)}
                    className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1 text-sm", p.path === pasta ? "bg-primary/10 font-medium text-primary" : "text-foreground hover:bg-muted")}>
                    <Ic className="h-4 w-4 shrink-0" /><span className="flex-1 truncate text-left">{p.nome}</span>
                    {!!p.naoLidas && p.especial !== "\\Trash" && p.especial !== "\\Sent" && <span className="text-xs font-semibold">{p.naoLidas}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <button onClick={() => setVerDescadastros(true)} className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground">
          <MailX className="h-3.5 w-3.5" />Descadastrados
        </button>
        {admin && (
          <button onClick={() => setConfig(true)} className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground">
            <Settings className="h-3.5 w-3.5" />Configurar caixas
          </button>
        )}
      </aside>

      {/* ── Lista ── */}
      <section className="flex w-[380px] shrink-0 flex-col border-r border-border">
        <div className="flex items-center gap-1.5 border-b border-border p-2">
          <form className="relative flex-1" onSubmit={(e) => { e.preventDefault(); setBuscaAplicada(busca.trim()); }}>
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => { setBusca(e.target.value); if (!e.target.value) setBuscaAplicada(""); }} placeholder="Buscar (Enter)" className="h-8 pl-7 text-sm" />
          </form>
          <Button variant={soNaoLidas ? "secondary" : "ghost"} size="sm" className="h-8 px-2" title="Só não lidas" onClick={() => setSoNaoLidas((v) => !v)}><Mail className="h-4 w-4" /></Button>
          <Button variant="ghost" size="sm" className="h-8 px-2" title="Marcar todas como lidas" onClick={marcarTodasLidas}><CheckCheck className="h-4 w-4" /></Button>
          <Button variant="ghost" size="sm" className="h-8 px-2" title="Atualizar" onClick={() => { carregarLista(); carregarPastas(); }}>
            <RefreshCw className={cn("h-4 w-4", carregando && "animate-spin")} />
          </Button>
        </div>
        {erro && <p className="border-b border-border bg-danger/10 px-3 py-2 text-xs text-danger">{erro}</p>}
        <div className="flex-1 overflow-y-auto">
          {carregando && !itens.length && <p className="p-4 text-center text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />Carregando…</p>}
          {!carregando && !itens.length && !erro && <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma mensagem.</p>}
          {itens.map((it) => {
            const enviados = !unificada && pastas.find((p) => p.path === pasta)?.especial === "\\Sent";
            const quem = enviados ? `Para: ${it.para.map(pessoa).join(", ")}` : it.de.map(pessoa).join(", ");
            const cxItem = unificada ? caixaDe(it.caixaId) : null;
            return (
              <div key={`${it.caixaId ?? ""}-${it.uid}`} className={cn("group relative border-b border-border hover:bg-muted/60", mesma(aberta, it) && "bg-primary/5")}>
              <button onClick={() => abrir(it)} className="block w-full px-3 py-2 pr-9 text-left">
                <div className="flex items-center gap-1.5">
                  {!it.lida && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                  <span className={cn("flex-1 truncate text-sm", !it.lida ? "font-semibold" : "text-foreground/90")}>{quem || "(sem remetente)"}</span>
                  {it.temAnexo && <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />}
                  {abrindo === it.uid ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className="shrink-0 text-xs text-muted-foreground">{quando(it.data)}</span>}
                </div>
                <div className="flex items-center gap-1">
                  {it.respondida && <Reply className="h-3 w-3 shrink-0 text-muted-foreground" />}
                  <span className={cn("flex-1 truncate text-xs", !it.lida ? "font-medium text-foreground" : "text-muted-foreground")}>{it.assunto}</span>
                  {it.estrela && <Star className="h-3 w-3 shrink-0 fill-warning text-warning" />}
                </div>
                {cxItem && (
                  <span className={cn("mt-1 inline-block max-w-full truncate rounded px-1.5 py-px text-[10px] font-medium", CORES[idxCaixa(cxItem.id) % CORES.length])} title={`Recebido em ${cxItem.email}`}>
                    {cxItem.email}
                  </span>
                )}
              </button>
              <button onClick={() => marcar(it, { lida: !it.lida })}
                title={it.lida ? "Marcar como não lida" : "Marcar como lida"} aria-label={it.lida ? "Marcar como não lida" : "Marcar como lida"}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-background hover:text-foreground group-hover:opacity-100 focus:opacity-100">
                {it.lida ? <Mail className="h-4 w-4" /> : <Check className="h-4 w-4" />}
              </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          <span>{total} mensage{total === 1 ? "m" : "ns"}</span>
          <span className="flex items-center gap-2">
            <button disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)} className="disabled:opacity-40">‹</button>
            {pagina}/{paginas}
            <button disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)} className="disabled:opacity-40">›</button>
          </span>
        </div>
      </section>

      {/* ── Leitura ── */}
      <section className="min-w-0 flex-1 overflow-y-auto">
        {!aberta ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><MailOpen className="mr-2 h-5 w-5" />Selecione uma mensagem</div>
        ) : (
          <div className="p-5">
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={() => responder(aberta, false)}><Reply className="mr-1 h-4 w-4" />Responder</Button>
              <Button size="sm" variant="outline" onClick={() => responder(aberta, true)}><ReplyAll className="mr-1 h-4 w-4" />Responder a todos</Button>
              <Button size="sm" variant="outline" onClick={() => encaminhar(aberta)}><Forward className="mr-1 h-4 w-4" />Encaminhar</Button>
              {aberta.descadastro && (
                <Button size="sm" variant="outline" disabled={descadastrando} onClick={() => descadastrar(aberta)}
                  title={aberta.descadastro.metodo === "LINK" ? "Abre a página de descadastro do remetente" : "Cancela a inscrição nesta lista de e-mails"}>
                  {descadastrando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <BellOff className="mr-1 h-4 w-4" />}Cancelar inscrição
                </Button>
              )}
              <span className="flex-1" />
              <Button size="sm" variant="ghost" title="Estrela" onClick={() => marcar(aberta, { estrela: !aberta.estrela })}>
                <Star className={cn("h-4 w-4", aberta.estrela && "fill-warning text-warning")} />
              </Button>
              <Button size="sm" variant="ghost" title="Marcar como não lida" onClick={() => { marcar(aberta, { lida: false }); setAberta(null); }}><Mail className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" title="Mover para a Lixeira" onClick={() => excluir(aberta)}><Trash2 className="h-4 w-4" /></Button>
            </div>
            {avisoDesc && (
              <div className={cn("mb-3 rounded-md px-3 py-2 text-xs", avisoDesc.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger")}>{avisoDesc.txt}</div>
            )}
            {minhas.length > 1 && caixaDe(aberta.caixaId) && (
              <span className={cn("mb-1.5 inline-block rounded px-1.5 py-px text-[11px] font-medium", CORES[idxCaixa(aberta.caixaId) % CORES.length])}>
                Recebido em {caixaDe(aberta.caixaId)!.email}
              </span>
            )}
            <h2 className="text-lg font-semibold leading-snug">{aberta.assunto}</h2>
            <div className="mt-2 text-sm">
              <span className="font-medium">{pessoa(aberta.de[0])}</span>{" "}
              <span className="text-muted-foreground">&lt;{aberta.de[0]?.email}&gt;</span>
              <span className="float-right text-xs text-muted-foreground">{aberta.data ? formatDateTime(aberta.data) : ""}</span>
            </div>
            <div className="text-xs text-muted-foreground">
              Para: {aberta.para.map((p) => p.email).join(", ")}{aberta.cc.length ? ` · Cc: ${aberta.cc.map((p) => p.email).join(", ")}` : ""}
            </div>

            {!!aberta.anexos.length && (
              <div className="mt-3 flex flex-wrap gap-2">
                {aberta.anexos.map((a) => (
                  <div key={a.idx} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs">
                    <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="max-w-[220px] truncate" title={a.nome}>{a.nome}</span>
                    <span className="text-muted-foreground">{fmtTam(a.tamanho)}</span>
                    {visualizavel(a) && <button title="Visualizar" onClick={() => setViewer({ url: urlAnexo(a), nome: a.nome, tipo: a.tipo })}><Eye className="h-3.5 w-3.5" /></button>}
                    <a title="Baixar" href={urlAnexo(a, true)} data-sem-popup><Download className="h-3.5 w-3.5" /></a>
                  </div>
                ))}
              </div>
            )}

            {temImagemExterna && !imagens && (
              <div className="mt-3 flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-xs text-muted-foreground">
                <ImageIcon className="h-3.5 w-3.5" />Imagens externas bloqueadas para proteger sua privacidade.
                <button className="font-medium text-primary" onClick={() => setImagens(true)}>Mostrar imagens</button>
              </div>
            )}
            <div className="mt-3"><CorpoEmail msg={aberta} imagens={imagens} /></div>
          </div>
        )}
      </section>

      {viewer && <ArquivoViewer arquivo={viewer} onClose={() => setViewer(null)} />}
      {config && <ConfigurarCaixas onClose={() => { setConfig(false); carregarCaixas(); }} />}
      {rascunho && caixaDe(rascunho.caixaId) && (
        <Composer caixas={minhas.filter((c) => c.temSenha)} rascunho={rascunho} onClose={() => setRascunho(null)}
          onEnviado={() => { setRascunho(null); carregarLista(); carregarPastas(); }} />
      )}
    </div>
  );
}
