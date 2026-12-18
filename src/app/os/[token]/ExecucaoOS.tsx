"use client";
// Preenchimento da OS pelo link do WhatsApp (sem login): o mecânico diz quem é
// (responsável/executantes/equipe da OS ou nome livre — guardado no aparelho),
// muda o ESTADO (Em progresso liga o cronômetro dele, Em espera para, Feito
// encerra — pedindo as horas se a OS não tiver nenhuma) e preenche em abas que
// trocam deslizando: Detalhes, Atividades (checklist + defeito), Itens (informar o
// que usou), Horas, Relato e Arquivos (fotos/documentos). O PCM confere e conclui
// no ERP. Regras e validações nas rotas /api/publico/os/[token]; aqui só a tela.
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, Camera, Check, CheckCircle2, Clock, ExternalLink, FileText, Loader2, LockOpen, Package, Pause, Play, Plus, RotateCw, Search, Square,
  Timer, Trash2, UserRound, X,
} from "lucide-react";
import { cn, normalizarDecimal } from "@/lib/utils";
import DatePicker from "@/components/shared/DatePicker";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import type { DadosOSPublica } from "@/lib/manutencao/os-publica";
import AbasOS from "./AbasOS";
import ListaAnexos from "./ListaAnexos";

type Execucao = NonNullable<DadosOSPublica["execucao"]>;
type Eu = { id: string | null; nome: string };

const TZ = "America/Sao_Paulo";
const CHAVE_EU = "os-link-executante";
const campo = "w-full rounded-xl border border-border bg-card px-3.5 py-3 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-info/50";
const numAtv = (seq: number) => String(seq * 10).padStart(3, "0");
const fmtNum = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const fmtHora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const fmtDia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
/** Hoje em Brasília, "YYYY-MM-DD". */
const hojeISO = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const agoraHHMM = () => new Date().toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
/** Data + hora de Brasília → ISO (Brasília é UTC−3 o ano todo). */
const isoBrasilia = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00-03:00`).toISOString();
function duracao(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  return h ? `${h}h${String(min % 60).padStart(2, "0")}` : `${min} min`;
}

export default function ExecucaoOS({ token, dados: d, exec, detalhes }: { token: string; dados: DadosOSPublica; exec: Execucao; detalhes: React.ReactNode }) {
  const router = useRouter();
  const [eu, setEu] = useState<Eu | null>(null);
  const [trocando, setTrocando] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [agora, setAgora] = useState(() => Date.now());
  const [manualAberto, setManualAberto] = useState(false);
  const [encerrarAberto, setEncerrarAberto] = useState(false);
  const [esperaAberta, setEsperaAberta] = useState(false);

  // Quem sou eu: lembrado no aparelho; some se a pessoa saiu da equipe da OS.
  useEffect(() => {
    // Veio do link pessoal "Minhas OS" (?eu=<id>): já entra identificado.
    const doLink = new URLSearchParams(window.location.search).get("eu");
    const pessoa = doLink ? exec.executantes.find((x) => x.id === doLink) : null;
    if (pessoa) {
      setEu({ id: pessoa.id, nome: pessoa.nome });
      try { localStorage.setItem(CHAVE_EU, JSON.stringify({ id: pessoa.id, nome: pessoa.nome })); } catch { /* sem storage */ }
      return;
    }
    try {
      const s = JSON.parse(localStorage.getItem(CHAVE_EU) ?? "null") as Eu | null;
      if (s && typeof s.nome === "string" && s.nome) {
        if (!s.id) setEu({ id: null, nome: s.nome });
        else { const e = exec.executantes.find((x) => x.id === s.id); if (e) setEu({ id: e.id, nome: e.nome }); }
      }
    } catch { /* sem storage */ }
  }, [exec.executantes]);
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  function escolher(e: Eu) {
    setEu(e); setTrocando(false); setErro("");
    try { localStorage.setItem(CHAVE_EU, JSON.stringify(e)); } catch { /* sem storage */ }
  }

  function pedirIdentificacao() {
    setErro("Primeiro diga quem você é."); setTrocando(true); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const quem = () => (eu?.id ? { executanteId: eu.id } : { nome: eu?.nome ?? "" });

  async function enviar(chave: string, corpo: Record<string, unknown>): Promise<boolean> {
    if (!eu) { pedirIdentificacao(); return false; }
    setOcupado(chave); setErro("");
    try {
      const res = await fetch(`/api/publico/os/${token}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...corpo, ...quem() }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) { setErro(j?.error || "Não foi possível salvar. Tente de novo."); return false; }
      startTransition(() => router.refresh());
      return true;
    } catch {
      setErro("Sem conexão. Confira a internet e tente de novo.");
      return false;
    } finally {
      setOcupado(null);
    }
  }

  async function anexar(arquivos: FileList) {
    if (!eu) { pedirIdentificacao(); return; }
    setOcupado("anexo"); setErro("");
    try {
      for (const f of Array.from(arquivos)) {
        const pronto = await prepararArquivo(f);
        if (pronto.size > 4 * 1024 * 1024) { setErro(`"${f.name}" passa de 4 MB — envie um arquivo menor.`); continue; }
        const fd = new FormData();
        fd.append("file", pronto);
        if (eu.id) fd.append("executanteId", eu.id); else fd.append("nome", eu.nome);
        const res = await fetch(`/api/publico/os/${token}/anexos`, { method: "POST", body: fd });
        if (!res.ok) { const j = await res.json().catch(() => null); setErro(j?.error || `Não foi possível enviar "${f.name}".`); }
      }
      startTransition(() => router.refresh());
    } catch {
      setErro("Sem conexão. Confira a internet e tente de novo.");
    } finally {
      setOcupado(null);
    }
  }

  async function tirarAnexo(id: string) {
    if (!eu) { pedirIdentificacao(); return; }
    setOcupado(`anexo:${id}`); setErro("");
    try {
      const res = await fetch(`/api/publico/os/${token}/anexos/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(quem()) });
      if (!res.ok) { const j = await res.json().catch(() => null); setErro(j?.error || "Não foi possível tirar o arquivo."); return; }
      startTransition(() => router.refresh());
    } finally {
      setOcupado(null);
    }
  }

  const meu = (a: Execucao["apontamentos"][number]) => !!eu && (eu.id ? a.executanteId === eu.id : !a.executanteId && a.nome === eu.nome);
  const meuRodando = exec.apontamentos.find((a) => !a.fim && meu(a));
  const totalMs = exec.apontamentos.reduce((s, a) => s + ((a.fim ? new Date(a.fim).getTime() : agora) - new Date(a.inicio).getTime()), 0);
  const nItens = d.itensGerais.length + d.atividades.reduce((s, a) => s + a.itens.length, 0);
  const meuNomeCurto = eu ? (eu.id ? eu.nome : nomeCurtoCliente(eu.nome)) : null;
  const relatoMeu = d.relatos.some((r) => !!eu && (eu.id ? r.executanteId === eu.id : !r.executanteId && r.nome === meuNomeCurto));

  return (
    <>
      {/* Quem está preenchendo */}
      <section className="rounded-2xl border border-info/40 bg-info/5 p-4 space-y-3">
        {eu && !trocando ? (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-info/15 text-info flex items-center justify-center shrink-0"><UserRound className="w-5 h-5" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-muted-foreground leading-none">Preenchendo como</p>
              <p className="text-base font-semibold text-foreground truncate">{eu.nome}</p>
            </div>
            <button type="button" onClick={() => setTrocando(true)} className="text-sm font-medium text-info px-2 py-1">Trocar</button>
          </div>
        ) : (
          <EscolherExecutante executantes={exec.executantes} onEscolher={escolher} onCancelar={eu ? () => setTrocando(false) : undefined} />
        )}
      </section>

      {/* Estado */}
      <EstadoOS status={d.status} statusLabel={d.statusLabel} ocupado={ocupado}
        onProgresso={() => enviar("estado", { acao: "estado", para: "PROGRESSO" })}
        onEspera={() => (eu ? setEsperaAberta(true) : pedirIdentificacao())}
        onFeito={() => (eu ? setEncerrarAberto(true) : pedirIdentificacao())} />

      {erro && (
        <div className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 flex items-start gap-2 text-sm text-danger" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span className="flex-1">{erro}</span>
          <button type="button" onClick={() => setErro("")} aria-label="Fechar"><X className="w-4 h-4" /></button>
        </div>
      )}

      <AbasOS chave={token} abas={[
        { id: "detalhes", label: "Detalhes", conteudo: detalhes },
        { id: "atividades", label: "Atividades",
          badge: d.atividades.length ? `${d.atividades.filter((a) => a.feita).length}/${d.atividades.length}` : exec.exigeFalha && !exec.falhaRegistrada ? "!" : null,
          alerta: exec.exigeFalha && !exec.falhaRegistrada,
          conteudo: (
            <>
              {d.atividades.length > 0 ? (
                <ol className="rounded-2xl border border-border bg-card divide-y divide-border">
                  {d.atividades.map((a) => (
                    <Atividade key={a.id} a={a} ocupado={ocupado === a.id} onSalvar={(corpo) => enviar(a.id, { acao: "responder", linhaId: a.id, ...corpo })} />
                  ))}
                </ol>
              ) : !exec.exigeFalha && <Vazio t="Sem atividades cadastradas. Descreva o que fez na aba Relato." />}
              {/* Falha (OS corretiva) */}
              {exec.exigeFalha && (
                <RegistrarFalha exec={exec} ocupado={ocupado === "falha"} onRegistrar={(corpo) => enviar("falha", { acao: "falha", ...corpo })} />
              )}
            </>
          ) },
        { id: "itens", label: "Itens", badge: nItens || null, conteudo: (
          <ItensOS token={token} d={d} meuNome={meuNomeCurto} ocupado={ocupado}
            onAdicionar={(corpo) => enviar("material", { acao: "material", ...corpo })}
            onTirar={(id) => enviar(`material:${id}`, { acao: "material-remover", materialId: id })} />
        ) },
        { id: "horas", label: "Horas", badge: totalMs > 0 ? duracao(totalMs) : null, conteudo: (
          <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {meuRodando ? (
                <button type="button" disabled={!!ocupado} onClick={() => enviar("parar", { acao: "parar", apontamentoId: meuRodando.id })}
                  className="h-12 rounded-xl bg-danger text-danger-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                  {ocupado === "parar" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Square className="w-5 h-5" />} Parar
                </button>
              ) : (
                <button type="button" disabled={!!ocupado} onClick={() => enviar("iniciar", { acao: "iniciar" })}
                  className="h-12 rounded-xl bg-success text-success-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                  {ocupado === "iniciar" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />} Iniciar
                </button>
              )}
              <button type="button" disabled={!!ocupado} onClick={() => (eu ? setManualAberto(true) : pedirIdentificacao())}
                className="h-12 rounded-xl border border-border bg-card text-base font-medium text-foreground inline-flex items-center justify-center gap-2 disabled:opacity-60">
                <Clock className="w-5 h-5" /> Lançar horas
              </button>
            </div>
            {exec.apontamentos.length > 0 ? (
              <ul className="divide-y divide-border -mx-1">
                {exec.apontamentos.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 px-1 py-2 text-sm">
                    <span className={cn("w-2 h-2 rounded-full shrink-0", a.fim ? "bg-muted-foreground/40" : "bg-success animate-pulse")} />
                    <span className={cn("min-w-0 flex-1 truncate text-foreground", meu(a) && "font-semibold")}>{a.nome}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {fmtDia(a.inicio)} {fmtHora(a.inicio)}–{a.fim ? fmtHora(a.fim) : "agora"}
                    </span>
                    <span className="w-14 text-right text-xs font-semibold tabular-nums text-foreground">
                      {duracao((a.fim ? new Date(a.fim).getTime() : agora) - new Date(a.inicio).getTime())}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhuma hora lançada ainda. Tocar em <b>Em progresso</b> liga o seu cronômetro; <b>Em espera</b> ou <b>Feito</b> param.</p>
            )}
          </section>
        ) },
        { id: "relato", label: "Relato", badge: relatoMeu ? "✓" : null, conteudo: (
          <RelatoServico relatos={d.relatos} eu={eu} ocupado={ocupado === "relato"}
            onSalvar={(texto) => enviar("relato", { acao: "relato", texto })} onPedirIdentificacao={pedirIdentificacao} />
        ) },
        { id: "arquivos", label: "Arquivos", badge: d.anexos.length || null, conteudo: (
          <section className="space-y-3">
            <label className={cn("w-full h-14 rounded-2xl border-2 border-dashed border-info/50 bg-info/5 text-base font-semibold text-info inline-flex items-center justify-center gap-2 cursor-pointer active:bg-info/10",
              ocupado === "anexo" && "opacity-60 pointer-events-none")}
              onClick={(e) => { if (!eu) { e.preventDefault(); pedirIdentificacao(); } }}>
              {ocupado === "anexo" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
              {ocupado === "anexo" ? "Enviando…" : "Foto ou documento"}
              <input type="file" multiple className="sr-only" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                onChange={(e) => { if (e.target.files?.length) anexar(e.target.files); e.target.value = ""; }} />
            </label>
            <p className="text-[11px] text-muted-foreground text-center -mt-1">Foto da máquina, peça trocada, laudo, nota… (até 4 MB cada; fotos são reduzidas automaticamente)</p>
            {d.anexos.length > 0
              ? <ListaAnexos token={token} anexos={d.anexos} tirando={ocupado?.startsWith("anexo:") ? ocupado.slice(6) : null} onTirar={tirarAnexo}
                  podeTirar={(a) => !!eu && (eu.id ? a.colaboradorId === eu.id : !a.colaboradorId && a.autor === meuNomeCurto)} />
              : <Vazio t="Nenhum arquivo ainda." />}
          </section>
        ) },
      ]} />

      {/* Rodapé: cronômetro (o "Temporizador") */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur">
        <div className="max-w-lg mx-auto px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {meuRodando ? (
            <button type="button" disabled={!!ocupado} onClick={() => enviar("parar", { acao: "parar", apontamentoId: meuRodando.id })}
              className="w-full h-14 rounded-2xl bg-danger text-danger-foreground text-base font-semibold inline-flex items-center justify-center gap-2 shadow-lg disabled:opacity-60">
              {ocupado === "parar" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Square className="w-5 h-5" />}
              Parar cronômetro · {duracao(agora - new Date(meuRodando.inicio).getTime())}
            </button>
          ) : (
            <button type="button" disabled={!!ocupado} onClick={() => enviar("estado", { acao: "estado", para: "PROGRESSO" })}
              className="w-full h-14 rounded-2xl border border-border bg-card text-base font-semibold text-foreground inline-flex items-center justify-center gap-2 shadow-lg disabled:opacity-60">
              {ocupado === "estado" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Timer className="w-5 h-5" />} Iniciar cronômetro
            </button>
          )}
          <a href={`/pcm/os?os=${d.id}`} className="mt-1.5 flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
            <ExternalLink className="w-3 h-3" /> Tem login? Abrir no ERP
          </a>
        </div>
      </div>

      {manualAberto && eu && (
        <LancarHoras ocupado={ocupado === "manual"} onFechar={() => setManualAberto(false)}
          onSalvar={async (corpo) => { if (await enviar("manual", { acao: "manual", ...corpo })) setManualAberto(false); }} />
      )}
      {esperaAberta && eu && (
        <ColocarEmEspera status={d.status} ocupado={ocupado === "espera"} erro={erro} onFechar={() => { setEsperaAberta(false); setErro(""); }}
          onSalvar={async (corpo) => { if (await enviar("espera", { acao: "estado", para: "ESPERA", ...corpo })) setEsperaAberta(false); }} />
      )}
      {encerrarAberto && eu && (
        <Encerrar d={d} exec={exec} eu={eu} meuRodando={!!meuRodando} ocupado={ocupado === "encerrar"} erro={erro}
          onFechar={() => { setEncerrarAberto(false); setErro(""); }}
          onEncerrar={async (corpo) => { if (await enviar("encerrar", { acao: "encerrar", ...corpo })) setEncerrarAberto(false); }} />
      )}
    </>
  );
}

function Vazio({ t }: { t: string }) {
  return <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{t}</p>;
}

/** Foto grande do celular → JPEG de até 1600 px (cabe no limite de envio). Outros arquivos vão como estão. */
async function prepararArquivo(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.type === "image/gif" || f.size < 900 * 1024) return f;
  try {
    const bmp = await createImageBitmap(f);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.82));
    if (!blob) return f;
    return new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return f;
  }
}

// ── Estado (botões como no app de manutenção) ──────────────────────────────

const ESPERA = ["PAUSADA", "AGUARDANDO_MATERIAL", "AGUARDANDO_TERCEIRO"];

function EstadoOS({ status, statusLabel, ocupado, onProgresso, onEspera, onFeito }: {
  status: string; statusLabel: string; ocupado: string | null;
  onProgresso: () => void; onEspera: () => void; onFeito: () => void;
}) {
  const atual = ["ABERTA", "PLANEJADA"].includes(status) ? "aberta" : ESPERA.includes(status) ? "espera" : status === "EM_EXECUCAO" ? "progresso" : "feito";
  const botoes = [
    { id: "aberta", label: ["ABERTA", "PLANEJADA"].includes(status) ? statusLabel : "Aberta", Icone: LockOpen, onClick: undefined as (() => void) | undefined },
    { id: "espera", label: ESPERA.includes(status) ? statusLabel : "Em espera", Icone: Pause, onClick: onEspera },
    { id: "progresso", label: "Em progresso", Icone: RotateCw, onClick: onProgresso },
    { id: "feito", label: "Feito", Icone: Check, onClick: onFeito },
  ];
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground px-1">Estado</h2>
      <div className="grid grid-cols-4 gap-2">
        {botoes.map((b) => {
          const ativo = atual === b.id;
          const carregando = (b.id === "progresso" && ocupado === "estado");
          return (
            <button key={b.id} type="button" disabled={!b.onClick || !!ocupado || (ativo && b.id !== "espera")} onClick={b.onClick}
              className={cn("h-[72px] rounded-xl border flex flex-col items-center justify-center gap-1 px-1 text-[12px] font-medium leading-tight text-center transition-colors",
                ativo ? "border-info bg-info text-info-foreground shadow-sm" : "border-border bg-card text-info active:bg-muted",
                !ativo && !b.onClick && "text-muted-foreground opacity-60")}>
              {carregando ? <Loader2 className="w-6 h-6 animate-spin" /> : <b.Icone className="w-6 h-6" />}
              <span className="line-clamp-2">{b.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ColocarEmEspera({ status, ocupado, erro, onFechar, onSalvar }: {
  status: string; ocupado: boolean; erro: string; onFechar: () => void; onSalvar: (corpo: Record<string, unknown>) => void;
}) {
  const [tipo, setTipo] = useState(status === "AGUARDANDO_TERCEIRO" ? "TERCEIRO" : status === "AGUARDANDO_MATERIAL" ? "MATERIAL" : "PAUSA");
  const [motivo, setMotivo] = useState("");
  const opcoes = [
    { id: "PAUSA", label: "Pausa", dica: "intervalo, outra prioridade" },
    { id: "MATERIAL", label: "Aguardando material", dica: "peça, insumo" },
    { id: "TERCEIRO", label: "Aguardando terceiro", dica: "serviço externo" },
  ];
  return (
    <TelaCheia titulo="Colocar em espera" subtitulo="Os cronômetros desta OS param" onFechar={onFechar}>
      <div className="space-y-2">
        {opcoes.map((o) => (
          <button key={o.id} type="button" onClick={() => setTipo(o.id)}
            className={cn("w-full rounded-xl border px-4 py-3 text-left flex items-center gap-3", tipo === o.id ? "border-info bg-info/10" : "border-border bg-card")}>
            <span className={cn("w-5 h-5 rounded-full border-2 shrink-0", tipo === o.id ? "border-info bg-info" : "border-border")} />
            <span><span className="block text-base font-medium text-foreground">{o.label}</span><span className="block text-xs text-muted-foreground">{o.dica}</span></span>
          </button>
        ))}
      </div>
      <div>
        <label className="text-sm font-medium text-foreground">Motivo</label>
        <textarea rows={3} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: falta o rolamento 6205 — pedido ao almoxarifado" className={cn(campo, "mt-1.5")} />
      </div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <button type="button" disabled={ocupado || !motivo.trim()} onClick={() => onSalvar({ tipoEspera: tipo, motivo: motivo.trim() })}
        className="w-full h-14 rounded-2xl bg-info text-info-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
        {ocupado ? <Loader2 className="w-5 h-5 animate-spin" /> : <Pause className="w-5 h-5" />} Colocar em espera
      </button>
    </TelaCheia>
  );
}

// ── Itens (previstos + informados pelo mecânico) ───────────────────────────

type ProdutoBusca = { id: string; codigo: string; descricao: string; unidade: string | null; saldo: number };

/** Busca nos produtos cadastrados (rota pública do token) — só o que existe no almoxarifado. */
function BuscaProduto({ token, valor, onEscolher }: { token: string; valor: ProdutoBusca | null; onEscolher: (p: ProdutoBusca | null) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<ProdutoBusca[]>([]);
  const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 2) { setRes([]); return; }
    let cancel = false;
    setBuscando(true);
    const t = setTimeout(() => {
      fetch(`/api/publico/os/${token}/produtos?q=${encodeURIComponent(termo)}`)
        .then((r) => r.json()).then((j) => { if (!cancel) setRes(j?.data ?? []); })
        .catch(() => { if (!cancel) setRes([]); })
        .finally(() => { if (!cancel) setBuscando(false); });
    }, 300);
    return () => { cancel = true; clearTimeout(t); };
  }, [q, token]);

  if (valor) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-info/50 bg-info/5 px-3.5 py-2.5">
        <Package className="w-5 h-5 text-info shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground leading-snug">{valor.descricao}</p>
          <p className="text-[11px] text-muted-foreground"><span className="font-mono">{valor.codigo}</span>{valor.unidade ? ` · ${valor.unidade}` : ""} · saldo {fmtNum(valor.saldo)}</p>
        </div>
        <button type="button" onClick={() => onEscolher(null)} className="text-sm font-medium text-info px-2 py-1 shrink-0">Trocar</button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto (código ou nome)…" className={cn(campo, "pl-10")} autoComplete="off" />
        {buscando && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground absolute right-3.5 top-1/2 -translate-y-1/2" />}
      </div>
      {res.length > 0 && (
        <ul className="rounded-xl border border-border bg-card divide-y divide-border max-h-72 overflow-y-auto" data-sem-deslize>
          {res.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { onEscolher(p); setQ(""); setRes([]); }} className="w-full text-left px-3.5 py-2.5 active:bg-muted">
                <span className="block text-sm text-foreground leading-snug">{p.descricao}</span>
                <span className="block text-[11px] text-muted-foreground"><span className="font-mono">{p.codigo}</span>{p.unidade ? ` · ${p.unidade}` : ""} · saldo {fmtNum(p.saldo)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && !buscando && res.length === 0 && (
        <p className="text-xs text-muted-foreground px-1">Nenhum produto encontrado. Tente outra palavra ou o código — item que não está cadastrado, peça ao PCM para cadastrar.</p>
      )}
    </div>
  );
}

function ItensOS({ token, d, meuNome, ocupado, onAdicionar, onTirar }: {
  token: string; d: DadosOSPublica; meuNome: string | null; ocupado: string | null;
  onAdicionar: (corpo: Record<string, unknown>) => Promise<boolean>; onTirar: (id: string) => void;
}) {
  const [produto, setProduto] = useState<ProdutoBusca | null>(null);
  const [quantidade, setQuantidade] = useState("1");
  const [servicoId, setServicoId] = useState("");
  const grupos = [
    { titulo: d.atividades.some((a) => a.itens.length) ? "Da OS" : null, itens: d.itensGerais },
    ...d.atividades.filter((a) => a.itens.length).map((a) => ({ titulo: `${numAtv(a.seq)} · ${a.descricao}`, itens: a.itens })),
  ].filter((g) => g.itens.length);
  const atividades = useMemo(() => d.atividades.map((a) => ({ value: a.id, label: `${numAtv(a.seq)} ${a.descricao}` })), [d.atividades]);
  const qtdOk = Number(normalizarDecimal(quantidade)) > 0;
  return (
    <>
      {grupos.length > 0 ? grupos.map((g, i) => (
        <div key={i} className="rounded-2xl border border-border bg-card divide-y divide-border">
          {g.titulo && <p className="px-4 py-2 text-xs font-semibold text-muted-foreground">{g.titulo}</p>}
          {g.itens.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
              <Package className="w-4 h-4 text-muted-foreground shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground leading-snug">{m.codigo && <span className="font-mono text-xs text-muted-foreground">{m.codigo} · </span>}{m.descricao}</p>
                <p className="text-[11px] text-muted-foreground">{m.origem === "INFORMADO" ? `usado · informado por ${m.informadoPor}` : m.origem === "PREVISTO" ? "previsto" : "histórico"}</p>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{fmtNum(m.quantidade)}{m.unidade ? ` ${m.unidade}` : ""}</span>
              {m.origem === "INFORMADO" && meuNome && m.informadoPor === meuNome && (
                <button type="button" disabled={ocupado === `material:${m.id}`} onClick={() => onTirar(m.id)} aria-label="Tirar item"
                  className="shrink-0 p-2 -m-1 rounded-lg text-muted-foreground active:bg-muted disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
              )}
            </div>
          ))}
        </div>
      )) : <Vazio t="Nenhum item previsto para esta OS." />}

      <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <p className="text-sm font-semibold text-foreground inline-flex items-center gap-2"><Plus className="w-4 h-4" /> Informar item usado</p>
        <BuscaProduto token={token} valor={produto} onEscolher={setProduto} />
        {produto && (
          <>
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-foreground shrink-0">Quantidade</label>
              <input inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} aria-label="Quantidade" className={cn(campo, "w-28 h-11 py-0 text-center")} />
              {produto.unidade && <span className="text-sm text-muted-foreground">{produto.unidade}</span>}
            </div>
            {atividades.length > 0 && (
              <ComboboxWithCreate options={atividades} value={servicoId} onChange={setServicoId} allowNone noneLabel="Da OS (sem atividade)"
                placeholder="Em qual atividade? (opcional)" triggerClassName="h-12 text-base" />
            )}
            <button type="button" disabled={ocupado === "material" || !qtdOk}
              onClick={async () => { if (await onAdicionar({ itemId: produto.id, quantidade, servicoId: servicoId || null })) { setProduto(null); setQuantidade("1"); setServicoId(""); } }}
              className="w-full h-12 rounded-xl bg-foreground text-background text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40">
              {ocupado === "material" && <Loader2 className="w-4 h-4 animate-spin" />} Adicionar
            </button>
          </>
        )}
        <p className="text-[11px] text-muted-foreground">Só registra o que foi usado — o PCM requisita ao almoxarifado, que faz a baixa do estoque.</p>
      </section>
    </>
  );
}

// ── Quem é você ─────────────────────────────────────────────────────────────

function EscolherExecutante({ executantes, onEscolher, onCancelar }: {
  executantes: Execucao["executantes"]; onEscolher: (e: Eu) => void; onCancelar?: () => void;
}) {
  const [outro, setOutro] = useState(executantes.length === 0);
  const [nome, setNome] = useState("");
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <UserRound className="w-5 h-5 text-info" />
        <p className="text-base font-semibold text-foreground flex-1">Quem é você?</p>
        {onCancelar && <button type="button" onClick={onCancelar} className="text-sm text-muted-foreground px-2 py-1">Cancelar</button>}
      </div>
      {executantes.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {executantes.map((e) => (
            <button key={e.id} type="button" onClick={() => onEscolher({ id: e.id, nome: e.nome })}
              className="h-11 rounded-xl border border-border bg-card px-4 text-base font-medium text-foreground active:bg-muted">
              {e.nome}
            </button>
          ))}
          {!outro && (
            <button type="button" onClick={() => setOutro(true)} className="h-11 rounded-xl border border-dashed border-border px-4 text-sm text-muted-foreground">
              Outro nome
            </button>
          )}
        </div>
      )}
      {outro && (
        <div className="flex gap-2">
          <input maxLength={80} autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome completo" className={cn(campo, "flex-1 min-w-0")} />
          <button type="button" disabled={!nome.trim()} onClick={() => onEscolher({ id: null, nome: nome.trim().replace(/\s+/g, " ") })}
            className="shrink-0 rounded-xl bg-info text-info-foreground px-4 text-base font-semibold disabled:opacity-50">OK</button>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">Fica salvo neste celular. Seu nome vai junto de tudo o que você preencher.</p>
    </div>
  );
}

// ── Atividade do checklist ─────────────────────────────────────────────────

function Atividade({ a, ocupado, onSalvar }: {
  a: DadosOSPublica["atividades"][number]; ocupado: boolean; onSalvar: (corpo: Record<string, unknown>) => Promise<boolean>;
}) {
  const [texto, setTexto] = useState(a.resposta ?? "");
  useEffect(() => { setTexto(a.resposta ?? ""); }, [a.resposta]);
  const faixa = a.tipoResposta === "NUMERO" && (a.faixaMin != null || a.faixaMax != null)
    ? a.faixaMin != null && a.faixaMax != null ? `${fmtNum(a.faixaMin)} a ${fmtNum(a.faixaMax)}` : a.faixaMin != null ? `mín. ${fmtNum(a.faixaMin)}` : `máx. ${fmtNum(a.faixaMax!)}`
    : null;
  const salvarTexto = () => { if (texto.trim() !== (a.resposta ?? "")) onSalvar({ resposta: texto.trim() }); };

  return (
    <li className="px-4 py-3 space-y-2">
      <div className="flex items-start gap-2.5">
        {a.tipoResposta === "NENHUMA" ? (
          <button type="button" disabled={ocupado} onClick={() => onSalvar({ executado: !a.feita })} aria-label={a.feita ? "Desmarcar" : "Marcar como feita"}
            className={cn("mt-0.5 w-7 h-7 rounded-lg border-2 flex items-center justify-center shrink-0", a.feita ? "border-success bg-success text-success-foreground" : "border-border")}>
            {ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : a.feita && <CheckCircle2 className="w-4 h-4" />}
          </button>
        ) : (
          <span className={cn("mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0",
            a.feita ? (a.conforme === false ? "border-danger bg-danger text-danger-foreground" : "border-success bg-success text-success-foreground") : "border-border")}>
            {a.feita && <CheckCircle2 className="w-3.5 h-3.5" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm text-foreground leading-snug"><span className="font-mono text-xs text-muted-foreground mr-1.5">{numAtv(a.seq)}</span>{a.descricao}</p>
          {a.falha && <p className="text-[11px] text-muted-foreground mt-0.5">Falha: {a.falha}</p>}
          {faixa && <p className="text-[11px] text-muted-foreground mt-0.5">Faixa aceitável: {faixa}</p>}
          {a.itens.length > 0 && (
            <p className="text-[11px] text-muted-foreground mt-0.5">{a.itens.map((m) => `${m.descricao} (${fmtNum(m.quantidade)}${m.unidade ? ` ${m.unidade}` : ""})`).join(" · ")}</p>
          )}
        </div>
      </div>

      {a.tipoResposta === "OK_NOK" && (
        <div className="grid grid-cols-2 gap-2 pl-7">
          {(["OK", "NOK"] as const).map((v) => (
            <button key={v} type="button" disabled={ocupado} onClick={() => onSalvar({ resposta: a.resposta === v ? "" : v })}
              className={cn("h-11 rounded-xl border text-base font-semibold disabled:opacity-60",
                a.resposta === v ? (v === "OK" ? "border-success bg-success text-success-foreground" : "border-danger bg-danger text-danger-foreground") : "border-border bg-card text-foreground")}>
              {v === "OK" ? "OK" : "Não OK"}
            </button>
          ))}
        </div>
      )}
      {a.tipoResposta === "NUMERO" && (
        <div className="flex items-center gap-2 pl-7">
          <input inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={salvarTexto} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            placeholder="Valor medido" className={cn(campo, "py-2.5", a.conforme === false && a.resposta && "border-danger")} />
          {ocupado ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground shrink-0" />
            : a.resposta && <span className={cn("text-xs font-semibold shrink-0", a.conforme === false ? "text-danger" : "text-success")}>{a.conforme === false ? "fora" : "ok"}</span>}
        </div>
      )}
      {a.tipoResposta === "TEXTO" && (
        <div className="pl-7">
          <textarea rows={2} maxLength={500} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={salvarTexto} placeholder="Anote aqui" className={cn(campo, "py-2.5")} />
          {ocupado && <p className="text-[11px] text-muted-foreground mt-1 inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> salvando…</p>}
        </div>
      )}
    </li>
  );
}

// ── Serviço executado ──────────────────────────────────────────────────────

/** Mesmo formato do servidor (lib/manutencao/os-publica nomeCurto): "João S.". */
function nomeCurtoCliente(n: string): string {
  const p = n.trim().split(/\s+/).filter(Boolean);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  if (!p.length) return "";
  return p.length > 1 ? `${cap(p[0])} ${p[p.length - 1].charAt(0).toUpperCase()}.` : cap(p[0]);
}

function RelatoServico({ relatos, eu, ocupado, onSalvar, onPedirIdentificacao }: {
  relatos: DadosOSPublica["relatos"]; eu: Eu | null; ocupado: boolean;
  onSalvar: (texto: string) => Promise<boolean>; onPedirIdentificacao: () => void;
}) {
  const ehMeu = (r: DadosOSPublica["relatos"][number]) => !!eu && (eu.id ? r.executanteId === eu.id : !r.executanteId && r.nome === nomeCurtoCliente(eu.nome));
  const meu = relatos.find(ehMeu);
  const outros = relatos.filter((r) => !ehMeu(r));
  const [texto, setTexto] = useState(meu?.texto ?? "");
  const [salvo, setSalvo] = useState(false);
  useEffect(() => { setTexto(meu?.texto ?? ""); }, [meu?.texto]);
  const mudou = texto.trim() !== (meu?.texto ?? "");
  return (
    <section className="space-y-2.5">
      <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground px-1">
        <FileText className="w-4 h-4" /> Serviço executado
      </h2>
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div>
          <label htmlFor="relato" className="text-sm font-medium text-foreground">{eu ? `O que você fez, ${eu.nome.split(" ")[0]}?` : "O que você fez?"}</label>
          <textarea id="relato" rows={4} maxLength={4000} value={texto} onFocus={() => { if (!eu) onPedirIdentificacao(); }}
            onChange={(e) => { setTexto(e.target.value); setSalvo(false); }}
            placeholder="Ex.: troquei o rolamento do lado acionado, alinhei a correia e testei em vazio por 10 min. Ficou faltando a graxa — pedir ao almoxarifado."
            className={cn(campo, "mt-1.5")} />
          <div className="flex items-center gap-2 mt-2">
            <button type="button" disabled={ocupado || !mudou}
              onClick={async () => { if (await onSalvar(texto.trim())) setSalvo(true); }}
              className="h-11 rounded-xl bg-foreground text-background px-5 text-base font-semibold inline-flex items-center gap-2 disabled:opacity-40">
              {ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Salvar
            </button>
            {salvo && !mudou && <span className="text-sm text-success inline-flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> salvo</span>}
            {meu && !salvo && !mudou && <span className="text-xs text-muted-foreground">salvo em {fmtDia(meu.atualizadoEm)} {fmtHora(meu.atualizadoEm)}</span>}
          </div>
        </div>
        {outros.length > 0 && (
          <ul className="border-t border-border pt-3 space-y-3">
            {outros.map((r, i) => (
              <li key={i}>
                <p className="text-xs font-semibold text-foreground">{r.nome} <span className="font-normal text-muted-foreground">· {fmtDia(r.atualizadoEm)} {fmtHora(r.atualizadoEm)}</span></p>
                <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed mt-0.5">{r.texto}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// ── Falha ──────────────────────────────────────────────────────────────────

function RegistrarFalha({ exec, ocupado, onRegistrar }: {
  exec: Execucao; ocupado: boolean; onRegistrar: (corpo: Record<string, unknown>) => Promise<boolean>;
}) {
  const [aberto, setAberto] = useState(!exec.falhaRegistrada);
  const [f, setF] = useState({ sintomaId: "", causaId: "", descricao: "" });
  const sintomas = useMemo(() => exec.sintomas.map((s) => ({ value: s.id, label: s.descricao })), [exec.sintomas]);
  const causas = useMemo(() => exec.causas.map((s) => ({ value: s.id, label: s.descricao })), [exec.causas]);
  return (
    <section className="space-y-2.5">
      <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground px-1">
        <AlertTriangle className="w-4 h-4" /> Defeito encontrado
        {exec.falhaRegistrada && <span className="ml-auto rounded-full bg-success/15 text-success px-2 py-0.5 text-[11px] normal-case tracking-normal">registrado</span>}
      </h2>
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        {!aberto ? (
          <button type="button" onClick={() => setAberto(true)} className="w-full h-11 rounded-xl border border-dashed border-border text-sm font-medium text-foreground inline-flex items-center justify-center gap-1.5">
            <Plus className="w-4 h-4" /> Registrar outro defeito
          </button>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">OS corretiva: diga o que a máquina tinha e por quê. Os registros aparecem nas atividades.</p>
            <div>
              <label className="text-sm font-medium text-foreground">O que estava acontecendo (sintoma)</label>
              <ComboboxWithCreate options={sintomas} value={f.sintomaId} onChange={(v) => setF({ ...f, sintomaId: v })} placeholder="Escolha o sintoma" className="mt-1.5" triggerClassName="h-12 text-base" />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">Causa</label>
              <ComboboxWithCreate options={causas} value={f.causaId} onChange={(v) => setF({ ...f, causaId: v })} placeholder="Escolha a causa" className="mt-1.5" triggerClassName="h-12 text-base" />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">O que foi feito <span className="font-normal text-muted-foreground">(opcional)</span></label>
              <textarea rows={2} maxLength={500} value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} placeholder="Ex.: troquei o rolamento do lado acionado" className={cn(campo, "mt-1.5")} />
            </div>
            <button type="button" disabled={ocupado || !f.sintomaId || !f.causaId}
              onClick={async () => { if (await onRegistrar(f)) { setF({ sintomaId: "", causaId: "", descricao: "" }); setAberto(false); } }}
              className="w-full h-12 rounded-xl bg-foreground text-background text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
              {ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Registrar defeito
            </button>
          </>
        )}
      </div>
    </section>
  );
}

// ── Telas cheias (lançar horas / encerrar) ─────────────────────────────────

function TelaCheia({ titulo, subtitulo, onFechar, children }: { titulo: string; subtitulo?: string; onFechar: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onFechar]);
  return (
    <div className="fixed inset-0 !mt-0 z-50 bg-background overflow-y-auto" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="max-w-lg mx-auto px-4 pb-10">
        <div className="sticky top-0 z-10 bg-background/95 backdrop-blur py-3 flex items-center gap-2 border-b border-border -mx-4 px-4">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-foreground leading-tight">{titulo}</p>
            {subtitulo && <p className="text-xs text-muted-foreground truncate">{subtitulo}</p>}
          </div>
          <button type="button" onClick={onFechar} className="p-2 -mr-2 rounded-lg hover:bg-muted" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="pt-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

function LancarHoras({ ocupado, onFechar, onSalvar }: { ocupado: boolean; onFechar: () => void; onSalvar: (corpo: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ dia: hojeISO(), inicio: "", fim: "", observacao: "" });
  const [erro, setErro] = useState("");
  function salvar() {
    if (!f.dia || !/^\d{2}:\d{2}$/.test(f.inicio) || !/^\d{2}:\d{2}$/.test(f.fim)) { setErro("Informe o dia, a hora que começou e a que terminou."); return; }
    const inicio = isoBrasilia(f.dia, f.inicio);
    let fim = isoBrasilia(f.dia, f.fim);
    // terminou depois da meia-noite (turno da noite)
    if (new Date(fim) <= new Date(inicio)) fim = new Date(new Date(fim).getTime() + 86_400_000).toISOString();
    setErro("");
    onSalvar({ inicio, fim, observacao: f.observacao });
  }
  return (
    <TelaCheia titulo="Lançar horas" subtitulo="Para quando esqueceu de usar o cronômetro" onFechar={onFechar}>
      <div>
        <label className="text-sm font-medium text-foreground">Dia</label>
        <DatePicker value={f.dia} onChange={(v) => setF({ ...f, dia: v })} max={hojeISO()} allowClear={false} className="w-full mt-1.5" triggerClassName="h-12 text-base" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-sm font-medium text-foreground">Começou</label>
          <input type="time" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} className={cn(campo, "mt-1.5")} />
        </div>
        <div>
          <label className="text-sm font-medium text-foreground">Terminou</label>
          <input type="time" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value })} className={cn(campo, "mt-1.5")} />
        </div>
      </div>
      <div>
        <label className="text-sm font-medium text-foreground">Observação <span className="font-normal text-muted-foreground">(opcional)</span></label>
        <textarea rows={2} maxLength={1000} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} className={cn(campo, "mt-1.5")} />
      </div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <button type="button" disabled={ocupado} onClick={salvar}
        className="w-full h-14 rounded-2xl bg-info text-info-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
        {ocupado && <Loader2 className="w-5 h-5 animate-spin" />} Salvar horas
      </button>
    </TelaCheia>
  );
}

function Encerrar({ d, exec, eu, meuRodando, ocupado, erro, onFechar, onEncerrar }: {
  d: DadosOSPublica; exec: Execucao; eu: Eu; meuRodando: boolean; ocupado: boolean; erro: string;
  onFechar: () => void; onEncerrar: (corpo: Record<string, unknown>) => void;
}) {
  const [obs, setObs] = useState("");
  const [voltou, setVoltou] = useState({ dia: hojeISO(), hora: agoraHHMM() });
  // OS sem nenhuma hora (ninguém usou o Estado/cronômetro): pede o período aqui mesmo.
  const semHoras = !meuRodando && exec.apontamentos.length === 0 && exec.pendencias.some((p) => p.startsWith("Aponte as horas"));
  const [horas, setHoras] = useState({ dia: hojeISO(), inicio: "", fim: "" });
  const horasOk = /^\d{2}:\d{2}$/.test(horas.inicio) && /^\d{2}:\d{2}$/.test(horas.fim) && !!horas.dia;
  function periodo() {
    const inicio = isoBrasilia(horas.dia, horas.inicio);
    let fim = isoBrasilia(horas.dia, horas.fim);
    if (new Date(fim) <= new Date(inicio)) fim = new Date(new Date(fim).getTime() + 86_400_000).toISOString(); // passou da meia-noite
    return { inicio, fim };
  }
  // Pendências que o próprio encerramento resolve não aparecem: o cronômetro de quem encerra fecha sozinho.
  const outrosRodando = exec.apontamentos.some((a) => !a.fim && !(eu.id ? a.executanteId === eu.id : !a.executanteId && a.nome === eu.nome));
  const pend = exec.pendencias.filter((p) => {
    if (p.startsWith("Há apontamento de mão de obra em andamento")) return outrosRodando;
    if (p.startsWith("Informe quando o ativo voltou")) return false; // pedido logo abaixo
    if (p.startsWith("Aponte as horas") && (meuRodando || semHoras)) return false; // cronômetro fecha / pedido abaixo
    return true;
  });
  return (
    <TelaCheia titulo="Encerrar OS" subtitulo={`#${d.numero} · ${eu.nome}`} onFechar={onFechar}>
      {pend.length > 0 ? (
        <div className="rounded-2xl border border-warning/40 bg-warning/10 p-4 space-y-2">
          <p className="font-semibold text-foreground">Falta para encerrar:</p>
          <ul className="list-disc pl-5 space-y-1 text-sm text-foreground">
            {pend.map((p) => <li key={p}>{p.replace("finalize o cronômetro", "peça para quem está com o cronômetro rodando parar")}</li>)}
          </ul>
          <p className="text-xs text-muted-foreground">Volte, preencha o que falta e encerre de novo.</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Confira se está tudo preenchido. Depois de encerrar, a OS vai para o PCM conferir e concluir — pelo link não dá mais para alterar.
          {meuRodando && " Seu cronômetro será parado agora."}
        </p>
      )}
      {semHoras && (
        <div className="rounded-2xl border border-warning/40 bg-warning/10 p-4 space-y-3">
          <div>
            <p className="font-semibold text-foreground">Lance as horas trabalhadas</p>
            <p className="text-xs text-muted-foreground mt-0.5">Esta OS não tem horas — o cronômetro não foi usado. Diga quando você trabalhou nela.</p>
          </div>
          <div>
            <label className="text-sm font-medium text-foreground">Dia</label>
            <DatePicker value={horas.dia} onChange={(v) => setHoras({ ...horas, dia: v })} max={hojeISO()} allowClear={false} className="w-full mt-1.5" triggerClassName="h-12 text-base" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium text-foreground">Começou</label>
              <input type="time" value={horas.inicio} onChange={(e) => setHoras({ ...horas, inicio: e.target.value })} className={cn(campo, "mt-1.5")} />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">Terminou</label>
              <input type="time" value={horas.fim} onChange={(e) => setHoras({ ...horas, fim: e.target.value })} className={cn(campo, "mt-1.5")} />
            </div>
          </div>
        </div>
      )}
      {d.paradaDesde && (
        <div className="rounded-2xl border border-danger/40 bg-danger/5 p-4 space-y-2">
          <p className="font-semibold text-foreground">A máquina voltou a funcionar quando?</p>
          <div className="grid grid-cols-2 gap-3">
            <DatePicker value={voltou.dia} onChange={(v) => setVoltou({ ...voltou, dia: v })} max={hojeISO()} allowClear={false} className="w-full" triggerClassName="h-12 text-base" />
            <input type="time" value={voltou.hora} onChange={(e) => setVoltou({ ...voltou, hora: e.target.value })} className={campo} />
          </div>
        </div>
      )}
      <div>
        <label className="text-sm font-medium text-foreground">Observação para o PCM <span className="font-normal text-muted-foreground">(opcional)</span></label>
        <textarea rows={3} maxLength={1000} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="O que foi feito, o que ficou pendente, peça que precisa comprar…" className={cn(campo, "mt-1.5")} />
      </div>
      {erro && <p className="text-sm text-danger">{erro}</p>}
      <button type="button" disabled={ocupado || pend.length > 0 || (semHoras && !horasOk)}
        onClick={() => onEncerrar({
          observacao: obs,
          ...(semHoras ? { horas: periodo() } : {}),
          ...(d.paradaDesde && voltou.dia && /^\d{2}:\d{2}$/.test(voltou.hora) ? { fimParada: isoBrasilia(voltou.dia, voltou.hora) } : {}),
        })}
        className="w-full h-14 rounded-2xl bg-info text-info-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
        {ocupado ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} Encerrar OS
      </button>
    </TelaCheia>
  );
}
