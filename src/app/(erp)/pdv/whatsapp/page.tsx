"use client";

// PDV › WhatsApp — espelho SOMENTE LEITURA do WhatsApp de vendas da
// empresa ativa (Cloud API + coexistência). O atendente responde pelo app no
// celular; aqui o ERP mostra as conversas, o lead criado sozinho (com o canal
// do "(ref: …)") e leva ao WhatsApp para responder. docs/whatsapp-inbox-prd.md
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IconeCanal } from "@/components/marketing/ConcorrenteCanais";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTabTitle } from "@/lib/tabs-context";
import { formatarTelefone } from "@/lib/marketing/mensagem-whatsapp";
import { cn, formatBRL } from "@/lib/utils";
import { CheckCircle2, Copy, Download, ExternalLink, Puzzle, FileText, Image as ImageIcon, Loader2, MapPin, MessageCircle, Mic, Search, Send, Settings, ShoppingCart, ShieldCheck, Video } from "lucide-react";

type Ultima = { texto: string | null; tipo: string; direcao: string } | null;
type ItemConversa = {
  id: string; telefone: string; nome: string | null; nomePerfil: string | null;
  lead: { id: string; nome: string; status: string } | null; clienteId: string | null;
  canal: { nome: string; tipo: string } | null; naoLidas: number; ultimaMensagemEm: string | null; ultima: Ultima;
};
type Mensagem = { id: string; direcao: string; tipo: string; texto: string | null; midiaId: string | null; midiaMime: string | null; midiaNome: string | null; enviadaEm: string; historico: boolean };
type Detalhe = {
  id: string; primeiraRespostaEm: string | null; createdAt: string;
  contato: { telefone: string; nomePerfil: string | null; lead: { id: string; nome: string; status: string; etapa: { nome: string } | null; linkCanal: { nome: string; tipo: string } | null } | null };
  canalOrigem: { nome: string; tipo: string; codigo: string } | null;
  mensagens: Mensagem[];
  cliente: { id: string; razaoSocial: string; nomeFantasia: string | null } | null;
  pedidos: { id: string; numero: string | null; status: string; valorTotal: string | number; createdAt: string }[];
};
type Conexao = {
  data: { phoneNumberId: string; wabaId: string | null; numeroExibicao: string | null; temToken: boolean; ativo: boolean; ultimoEventoEm: string | null } | null;
  webhook: { url: string; verifyTokenConfigurado: boolean; appSecretConfigurado: boolean; campos: string[] };
  meta: { appId: string | null; configId: string | null };
};

const hora = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); const hoje = new Date();
  return d.toDateString() === hoje.toDateString() ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};
const ICONE_TIPO: Record<string, typeof FileText> = { image: ImageIcon, video: Video, audio: Mic, voice: Mic, document: FileText, location: MapPin };
const resumo = (u: Ultima) => (!u ? "" : u.texto || ({ image: "Foto", video: "Vídeo", audio: "Áudio", voice: "Áudio", document: "Documento", sticker: "Figurinha", location: "Localização" } as Record<string, string>)[u.tipo] || "Mensagem");
const waLink = (tel: string) => `https://wa.me/${tel.replace(/\D/g, "")}`;

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="rounded p-1 text-muted-foreground hover:bg-muted" onClick={async () => { await navigator.clipboard.writeText(texto).catch(() => null); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}</button>;
}

function Midia({ m }: { m: Mensagem }) {
  const url = `/api/whatsapp/midia/${m.id}`;
  if (m.tipo === "image" || m.tipo === "sticker") return <a href={url} target="_blank" rel="noopener" data-sem-popup><img src={url} alt="" className="max-h-64 rounded-md" loading="lazy" /></a>;
  if (m.tipo === "audio" || m.tipo === "voice") return <audio controls src={url} className="max-w-[260px]" preload="none" />;
  if (m.tipo === "video") return <video controls src={url} className="max-h-64 rounded-md" preload="none" />;
  const Ic = ICONE_TIPO[m.tipo] ?? FileText;
  return <a href={url} target="_blank" rel="noopener" data-sem-popup className="inline-flex items-center gap-2 rounded-md bg-background/60 px-2 py-1.5 text-sm underline-offset-2 hover:underline"><Ic className="h-4 w-4" />{m.midiaNome || "Abrir arquivo"}</a>;
}

// SDK da Meta (cadastro incorporado). Carrega uma vez, só nesta aba.
type FBSdk = { init: (o: object) => void; login: (cb: (r: { authResponse?: { code?: string } }) => void, o: object) => void };
function carregarSdk(appId: string): Promise<FBSdk> {
  const w = window as unknown as { FB?: FBSdk; fbAsyncInit?: () => void };
  if (w.FB) return Promise.resolve(w.FB);
  return new Promise((ok, erro) => {
    w.fbAsyncInit = () => { w.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version: "v21.0" }); ok(w.FB!); };
    const sc = document.createElement("script");
    sc.src = "https://connect.facebook.net/pt_BR/sdk.js"; sc.async = true; sc.crossOrigin = "anonymous";
    sc.onerror = () => erro(new Error("Não carregou o SDK da Meta (bloqueador de anúncios?)."));
    document.body.appendChild(sc);
  });
}

// Botão "Conectar pelo app WhatsApp Business": abre o cadastro da Meta no modo
// coexistência (QR code no celular). O número continua no app do celular.
function ConectarPeloApp({ appId, configId, onConectado }: { appId: string; configId: string; onConectado: () => void }) {
  const [st, setSt] = useState<{ ok?: boolean; txt: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function conectar() {
    setOcupado(true); setSt({ txt: "Abrindo a janela da Meta…" });
    let ids: { waba_id?: string; phone_number_id?: string } = {};
    let fase = "";
    const ouvir = (ev: MessageEvent) => {
      if (!/facebook\.com$/.test(new URL(ev.origin).hostname)) return;
      try {
        const d = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
        fase = d.event ?? "";
        if (d.data?.waba_id) ids = d.data;
        if (fase === "CANCEL") setSt({ ok: false, txt: `Cancelado${d.data?.current_step ? ` na etapa ${d.data.current_step}` : ""}.` });
      } catch { /* mensagens de outros widgets do Facebook */ }
    };
    window.addEventListener("message", ouvir);
    try {
      const FB = await carregarSdk(appId);
      const code = await new Promise<string | null>((ok) => FB.login((r) => ok(r.authResponse?.code ?? null), {
        config_id: configId, response_type: "code", override_default_response_type: true,
        extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
      }));
      await new Promise((r) => setTimeout(r, 800)); // a mensagem com os ids chega logo após o login
      if (!code || !ids.waba_id || !ids.phone_number_id) {
        setSt((x) => x?.ok === false ? x : { ok: false, txt: "A conexão não terminou. Tente de novo e vá até o QR code." }); return;
      }
      setSt({ txt: "Guardando a conexão…" });
      const r = await fetch("/api/whatsapp/conexao/meta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, wabaId: ids.waba_id, phoneNumberId: ids.phone_number_id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setSt({ ok: false, txt: j.error || "Não foi possível salvar." }); return; }
      setSt({ ok: true, txt: `Conectado${j.numeroExibicao ? ` — ${j.numeroExibicao}` : ""}.${j.webhookAssinado ? "" : ` Atenção: webhook não assinado (${j.avisoWebhook ?? "?"}).`} Histórico: ${j.sincronizacao?.historico === "ok" ? "importando" : j.sincronizacao?.historico}.` });
      onConectado();
    } catch (e) {
      setSt({ ok: false, txt: e instanceof Error ? e.message : "Erro ao conectar." });
    } finally { window.removeEventListener("message", ouvir); setOcupado(false); }
  }
  return (
    <div className="space-y-2 rounded-lg border border-success/40 bg-success/5 p-3">
      <Button className="bg-success text-white hover:bg-success/90" disabled={ocupado} onClick={conectar}>{ocupado ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <MessageCircle className="mr-1 h-4 w-4" />}Conectar pelo app WhatsApp Business</Button>
      <p className="text-xs text-muted-foreground">Abre a janela da Meta: escolha o portfólio da empresa, aceite os termos e leia o QR code com o WhatsApp Business do celular de vendas. O número continua funcionando no celular.</p>
      {st && <p className={cn("text-sm", st.ok === true ? "text-success" : st.ok === false ? "text-danger" : "text-muted-foreground")}>{st.txt}</p>}
    </div>
  );
}

function ConexaoTab({ onMudou }: { onMudou: () => void }) {
  const [c, setC] = useState<Conexao | null>(null);
  const [f, setF] = useState({ phoneNumberId: "", wabaId: "", token: "" });
  const [msg, setMsg] = useState<{ ok: boolean; txt: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [desconectar, setDesconectar] = useState<null | "manter" | "apagar">(null);
  const carregar = useCallback(() => fetch("/api/whatsapp/conexao").then((r) => r.json()).then((j: Conexao) => { setC(j); setF((x) => ({ ...x, phoneNumberId: j.data?.phoneNumberId ?? "", wabaId: j.data?.wabaId ?? "" })); }), []);
  useEffect(() => { carregar(); }, [carregar]);
  async function salvar() {
    setOcupado(true); setMsg(null);
    const r = await fetch("/api/whatsapp/conexao", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setMsg({ ok: false, txt: j.error || "Não foi possível salvar." }); return; }
    setMsg({ ok: true, txt: `Conectado${j.numeroExibicao ? ` — ${j.numeroExibicao}` : ""}.` }); setF((x) => ({ ...x, token: "" })); carregar(); onMudou();
  }
  async function confirmarDesconexao() {
    if (!desconectar) return;
    setOcupado(true); setMsg(null);
    const r = await fetch(`/api/whatsapp/conexao${desconectar === "apagar" ? "?apagar=1" : ""}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    setOcupado(false); setDesconectar(null);
    if (!r.ok) { setMsg({ ok: false, txt: j.error || "Não foi possível desconectar." }); return; }
    setMsg({ ok: true, txt: (j.apagado ? `Desconectado e histórico apagado (${j.conversas} conversas).` : "Desconectado. O histórico ficou guardado.") + (j.avisoMeta ? ` ${j.avisoMeta}` : "") });
    carregar(); onMudou();
  }
  if (!c) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  const ok = (b: boolean) => (b ? <CheckCircle2 className="h-4 w-4 text-success" /> : <span className="h-4 w-4 rounded-full border-2 border-warning" />);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold">Número desta empresa</h2>
        {c.meta.appId && c.meta.configId
          ? <ConectarPeloApp appId={c.meta.appId} configId={c.meta.configId} onConectado={() => { carregar(); onMudou(); }} />
          : <p className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground">Botão de conexão pelo app: falta configurar META_APP_ID e META_WA_CONFIG_ID no servidor.</p>}
        <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ou manualmente</p>
        <p className="text-xs text-muted-foreground">Dados do app da Meta (developers.facebook.com › seu app › WhatsApp › Configuração da API). O token fica cifrado e serve só para baixar fotos/áudios/documentos — o ERP não envia mensagens.</p>
        <div><label className="text-xs font-semibold uppercase tracking-wide">ID do número de telefone</label><Input className="mt-1 font-mono" value={f.phoneNumberId} onChange={(e) => setF({ ...f, phoneNumberId: e.target.value.replace(/\D/g, "") })} placeholder="1234567890…" /></div>
        <div><label className="text-xs font-semibold uppercase tracking-wide">ID da conta do WhatsApp Business (WABA)</label><Input className="mt-1 font-mono" value={f.wabaId} onChange={(e) => setF({ ...f, wabaId: e.target.value.replace(/\D/g, "") })} /></div>
        <div><label className="text-xs font-semibold uppercase tracking-wide">Token permanente (usuário do sistema)</label><Input className="mt-1 font-mono" type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} placeholder={c.data?.temToken ? "•••••• guardado — cole outro para trocar" : "EAAG…"} /></div>
        <div className="flex items-center gap-3">
          <Button disabled={ocupado || !f.phoneNumberId} onClick={salvar}>{ocupado && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Salvar e testar</Button>
          {msg && <span className={cn("text-sm", msg.ok ? "text-success" : "text-danger")}>{msg.txt}</span>}
        </div>
        {c.data && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-xs text-muted-foreground">{c.data.ativo ? "Conectado" : "Desconectado"}{c.data.numeroExibicao ? ` · ${c.data.numeroExibicao}` : ""}</span>
            {c.data.ativo && <Button variant="outline" size="sm" disabled={ocupado} onClick={() => setDesconectar("manter")}>Desconectar</Button>}
            <Button variant="outline" size="sm" className="text-danger" disabled={ocupado} onClick={() => setDesconectar("apagar")}>Desconectar e apagar histórico</Button>
          </div>
        )}
        <ConfirmDialog
          open={!!desconectar}
          onOpenChange={(o) => !o && setDesconectar(null)}
          title={desconectar === "apagar" ? "Desconectar e apagar o histórico?" : "Desconectar o WhatsApp?"}
          description={desconectar === "apagar"
            ? "O ERP para de receber as conversas e apaga todas as conversas, mensagens, fotos, áudios e documentos deste número. Os leads do CRM continuam. Não dá para desfazer."
            : "O ERP para de receber novas conversas deste número. O histórico já recebido continua aqui. O WhatsApp no celular não muda."}
          confirmLabel={desconectar === "apagar" ? "Apagar tudo" : "Desconectar"}
          variant={desconectar === "apagar" ? "destructive" : "default"}
          loading={ocupado}
          onConfirm={confirmarDesconexao}
        />
        {c.data && <p className="text-xs text-muted-foreground">Último evento recebido: {c.data.ultimoEventoEm ? new Date(c.data.ultimoEventoEm).toLocaleString("pt-BR") : "nenhum ainda"}</p>}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold">Webhook (configurar no app da Meta)</h2>
        <div className="text-sm"><p className="text-xs font-semibold uppercase tracking-wide">URL de retorno</p><span className="inline-flex items-center gap-1"><code className="text-xs">{c.webhook.url}</code><Copiar texto={c.webhook.url} /></span></div>
        <p className="text-sm">Campos a assinar: {c.webhook.campos.map((x) => <code key={x} className="mr-1 rounded bg-muted px-1 text-xs">{x}</code>)}</p>
        <ul className="space-y-1.5 text-sm">
          <li className="flex items-center gap-2">{ok(c.webhook.verifyTokenConfigurado)}Token de verificação no servidor (WA_CLOUD_VERIFY_TOKEN)</li>
          <li className="flex items-center gap-2">{ok(c.webhook.appSecretConfigurado)}Chave secreta do app no servidor (META_APP_SECRET)</li>
          <li className="flex items-center gap-2">{ok(!!c.data)}Número cadastrado nesta empresa</li>
          <li className="flex items-center gap-2">{ok(!!c.data?.ultimoEventoEm)}Primeira mensagem recebida</li>
        </ul>
        <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />Somente leitura: o ERP não envia mensagens pela API, então não há cobrança por mensagem. O atendimento continua no app WhatsApp Business do celular.</p>
      </section>
    </div>
  );
}

/** Extensão do Chrome (extensao-whatsapp/): baixar e instalar à mão. O zip sai no build. */
function BaixarExtensao({ aberto, fechar }: { aberto: boolean; fechar: () => void }) {
  const [versao, setVersao] = useState<string | null>(null);
  useEffect(() => {
    if (!aberto) return;
    fetch("/extensao/versao.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => setVersao(j?.versao ?? null)).catch(() => {});
  }, [aberto]);
  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v) fechar(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Extensão do WhatsApp Web</DialogTitle>
          <DialogDescription>
            Painel ao lado do WhatsApp Web no Chrome: mostra quem é o cliente da conversa, os últimos pedidos e o que está em aberto, e abre o pedido no PDV.
          </DialogDescription>
        </DialogHeader>
        <a href="/extensao/pdv-whatsapp.zip" download data-sem-popup
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground hover:opacity-90">
          <Download className="h-4 w-4" />Baixar extensão{versao ? ` (versão ${versao})` : ""}
        </a>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>Descompacte o arquivo numa pasta fixa (ex.: Documentos). Ela se chama <b>pdv-whatsapp</b>. Não apague nem mova a pasta depois.</li>
          <li>No Chrome, abra <code className="rounded bg-muted px-1">chrome://extensions</code> e ligue <b>Modo do desenvolvedor</b>.</li>
          <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta que tem o arquivo <b>manifest.json</b> dentro (se aparecer uma pasta pdv-whatsapp dentro da outra, escolha a de dentro).</li>
          <li>Fixe a extensão na barra, entre no ERP neste Chrome e abra o WhatsApp Web.</li>
        </ol>
        <p className="rounded-lg bg-warning/15 p-3 text-sm">
          <b>Toda vez que o WhatsApp Web mudar</b>, a extensão precisa ser atualizada: baixe de novo aqui, copie os arquivos novos por cima dos da pasta que o Chrome usa (a que tem o manifest.json) e clique em recarregar na extensão em <code>chrome://extensions</code>. Se aparecer &quot;O arquivo de manifesto está faltando&quot;, a pasta escolhida não tem o manifest.json: remova a extensão e carregue de novo a pasta certa.
        </p>
      </DialogContent>
    </Dialog>
  );
}

export default function WhatsappPage() {
  useTabTitle("WhatsApp");
  const [config, setConfig] = useState(false);
  const [extensao, setExtensao] = useState(false);
  const [lista, setLista] = useState<ItemConversa[] | null>(null);
  const [numero, setNumero] = useState<{ numeroExibicao: string | null; ativo: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [det, setDet] = useState<Detalhe | null>(null);
  const fim = useRef<HTMLDivElement>(null);

  const carregarLista = useCallback(async () => {
    const j = await fetch(`/api/whatsapp/conversas${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => r.json()).catch(() => null);
    if (j) { setLista(j.data ?? []); setNumero(j.numero); }
  }, [q]);
  const carregarDet = useCallback(async (id: string) => {
    const j = await fetch(`/api/whatsapp/conversas/${id}`).then((r) => r.json()).catch(() => null);
    if (j?.data) setDet(j.data);
  }, []);
  useEffect(() => { const t = setTimeout(carregarLista, 250); return () => clearTimeout(t); }, [carregarLista]);
  // Atualiza sozinho (o webhook grava em segundo plano).
  useEffect(() => {
    const t = setInterval(() => { carregarLista(); if (sel) carregarDet(sel); }, 15000);
    return () => clearInterval(t);
  }, [sel, carregarLista, carregarDet]);
  useEffect(() => { if (sel) { setDet(null); carregarDet(sel); } }, [sel, carregarDet]);
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [det?.mensagens.length]);

  const tempoResposta = useMemo(() => {
    if (!det?.primeiraRespostaEm) return null;
    const primeiraIn = det.mensagens.find((m) => m.direcao === "IN" && !m.historico);
    if (!primeiraIn) return null;
    const min = Math.round((new Date(det.primeiraRespostaEm).getTime() - new Date(primeiraIn.enviadaEm).getTime()) / 60000);
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
  }, [det]);

  return (
    <div>
      <PageHeader title={`WhatsApp${numero?.numeroExibicao ? ` — ${numero.numeroExibicao}` : ""}`}
        subtitle="Espelho do WhatsApp de vendas: o cliente chega, o lead nasce sozinho com o canal de origem. Responda pelo app no celular."
        actions={<div className="flex gap-2">
          <Button variant="outline" onClick={() => setExtensao(true)}><Puzzle className="mr-1 h-4 w-4" />Extensão do WhatsApp Web</Button>
          <Button variant="outline" onClick={() => setConfig(true)}><Settings className="mr-1 h-4 w-4" />Configurar</Button>
        </div>} />
      <BaixarExtensao aberto={extensao} fechar={() => setExtensao(false)} />
      <div className="space-y-4 px-8 pb-8">
        {!numero && lista?.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            <MessageCircle className="mx-auto mb-2 h-8 w-8 text-success" />
            O WhatsApp desta empresa ainda não está conectado. <button className="font-medium text-primary" onClick={() => setConfig(true)}>Configurar a conexão</button>.
          </div>
        ) : (
          <div className="grid h-[calc(100vh-15rem)] min-h-[480px] grid-cols-[320px_1fr] overflow-hidden rounded-xl border border-border bg-card xl:grid-cols-[320px_1fr_300px]">
            {/* Lista */}
            <div className="flex min-h-0 flex-col border-r border-border">
              <div className="border-b border-border p-2"><div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="h-9 pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nome ou número" /></div></div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {!lista ? <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
                  : lista.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma conversa ainda.</p>
                  : lista.map((c) => (
                    <button key={c.id} type="button" onClick={() => setSel(c.id)}
                      className={cn("flex w-full items-start gap-3 border-b border-border/60 px-3 py-2.5 text-left hover:bg-muted/50", sel === c.id && "bg-muted")}>
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success/15 text-sm font-semibold text-success">{(c.nome || "?").slice(0, 1).toUpperCase()}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2"><p className="truncate font-medium">{c.nome || formatarTelefone(c.telefone)}</p><span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{hora(c.ultimaMensagemEm)}</span></div>
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs text-muted-foreground">{c.ultima?.direcao === "OUT" && "Você: "}{resumo(c.ultima)}</p>
                          {c.naoLidas > 0 && <span className="ml-auto rounded-full bg-success px-1.5 text-[11px] font-semibold text-white">{c.naoLidas}</span>}
                        </div>
                        {c.canal && <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground"><IconeCanal tipo={c.canal.tipo} className="h-3 w-3" />{c.canal.nome}</p>}
                      </div>
                    </button>
                  ))}
              </div>
            </div>

            {/* Conversa */}
            <div className="flex min-h-0 flex-col bg-muted/30">
              {!sel ? <div className="m-auto text-center text-sm text-muted-foreground"><MessageCircle className="mx-auto mb-2 h-8 w-8" />Escolha uma conversa</div> : !det ? <Loader2 className="m-auto h-5 w-5 animate-spin text-muted-foreground" /> : (
                <>
                  <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-2.5">
                    <div className="min-w-0"><p className="truncate font-semibold">{det.contato.lead?.nome || det.contato.nomePerfil || formatarTelefone(det.contato.telefone)}</p><p className="text-xs text-muted-foreground">{formatarTelefone(det.contato.telefone)}</p></div>
                    <a href={`/balcao?wa=${det.id}`} target="_blank" rel="noopener" data-sem-popup
                      onClick={(e) => { if (window.parent !== window) { e.preventDefault(); window.parent.postMessage({ tipo: "pdv-wa-pedido", conversaId: det.id }, window.location.origin); } }}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted"><ShoppingCart className="h-4 w-4" />Fazer pedido no Balcão</a>
                    <a href={waLink(det.contato.telefone)} target="_blank" rel="noopener" data-sem-popup className="inline-flex items-center gap-1.5 rounded-lg bg-success px-3 py-1.5 text-sm font-medium text-white hover:bg-success/90"><Send className="h-4 w-4" />Responder no WhatsApp</a>
                  </div>
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-3">
                    {det.mensagens.map((m, i) => {
                      const dia = new Date(m.enviadaEm).toLocaleDateString("pt-BR");
                      const novoDia = i === 0 || new Date(det.mensagens[i - 1].enviadaEm).toLocaleDateString("pt-BR") !== dia;
                      return (
                        <div key={m.id}>
                          {novoDia && <p className="my-2 text-center"><span className="rounded bg-card px-2 py-0.5 text-[11px] text-muted-foreground shadow-sm">{dia}</span></p>}
                          <div className={cn("flex", m.direcao === "OUT" ? "justify-end" : "justify-start")}>
                            <div className={cn("max-w-[75%] rounded-lg px-2.5 py-1.5 text-sm shadow-sm", m.direcao === "OUT" ? "bg-success/15" : "bg-card")}>
                              {m.midiaId && <div className="mb-1"><Midia m={m} /></div>}
                              {m.texto && <p className="whitespace-pre-wrap break-words">{m.texto}</p>}
                              {!m.texto && !m.midiaId && <p className="italic text-muted-foreground">({m.tipo})</p>}
                              <p className="mt-0.5 text-right text-[10px] text-muted-foreground">{new Date(m.enviadaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={fim} />
                  </div>
                  <div className="border-t border-border bg-card px-4 py-2 text-center text-xs text-muted-foreground">Somente leitura — responda pelo app WhatsApp Business (o que for respondido lá aparece aqui).</div>
                </>
              )}
            </div>

            {/* Ficha */}
            <div className="hidden min-h-0 overflow-y-auto border-l border-border p-4 text-sm xl:block">
              {det && (
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Veio por</p>
                    {det.canalOrigem || det.contato.lead?.linkCanal
                      ? <p className="mt-1 inline-flex items-center gap-1.5 font-medium"><IconeCanal tipo={(det.canalOrigem ?? det.contato.lead!.linkCanal!).tipo} />{(det.canalOrigem ?? det.contato.lead!.linkCanal!).nome}</p>
                      : <p className="mt-1 text-muted-foreground">Sem canal (chamou direto)</p>}
                  </div>
                  {tempoResposta && <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">1ª resposta em</p><p className="mt-1 font-medium">{tempoResposta}</p></div>}
                  {det.cliente ? (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cliente</p>
                      <a href={`/clientes/${det.cliente.id}`} className="mt-1 block font-medium text-primary hover:underline">{det.cliente.nomeFantasia || det.cliente.razaoSocial}</a>
                      {det.pedidos.length > 0 && <ul className="mt-2 space-y-1">{det.pedidos.map((p) => <li key={p.id}><a href={`/pedidos-venda/${p.id}`} className="flex justify-between gap-2 text-xs hover:underline"><span>{p.numero ?? "Pedido"} · {p.status}</span><span>{formatBRL(Number(p.valorTotal))}</span></a></li>)}</ul>}
                    </div>
                  ) : det.contato.lead ? (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lead</p>
                      <p className="mt-1 font-medium">{det.contato.lead.nome}</p>
                      <p className="text-xs text-muted-foreground">{det.contato.lead.etapa?.nome ?? det.contato.lead.status}</p>
                      <a href={`/marketing/leads?lead=${det.contato.lead.id}`} data-sem-popup className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><ExternalLink className="h-3 w-3" />Abrir lead / converter em cliente</a>
                    </div>
                  ) : <p className="text-muted-foreground">Sem lead (conversa do histórico).</p>}
                  {!det.cliente && det.pedidos.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pedidos desta conversa</p>
                      <ul className="mt-2 space-y-1">{det.pedidos.map((p) => <li key={p.id}><a href={`/pedidos-venda/${p.id}`} className="flex justify-between gap-2 text-xs hover:underline"><span>{p.numero ?? "Pedido"} · {p.status}</span><span>{formatBRL(Number(p.valorTotal))}</span></a></li>)}</ul>
                    </div>
                  )}
                  <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                    <b>Fazer pedido no Balcão</b> abre o PDV já com este contato: o pedido fica ligado à conversa e vai para a fila do Caixa. Para orçamento com PDF, use <a href="/pedidos-venda/novo" className="font-medium text-primary hover:underline">Pedidos de venda</a> › <b>Enviar pelo WhatsApp</b>.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <Dialog open={config} onOpenChange={setConfig}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Configurar WhatsApp</DialogTitle>
            <DialogDescription>Número desta empresa e webhook da Meta.</DialogDescription>
          </DialogHeader>
          <ConexaoTab onMudou={carregarLista} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
