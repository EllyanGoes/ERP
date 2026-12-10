"use client";
// Preenchimento da OS pelo link do WhatsApp (sem login): o mecânico diz quem é
// (responsável/equipe da OS ou nome livre — guardado no aparelho), aponta horas
// (cronômetro ou lançamento), responde o checklist, registra a falha (OS
// corretiva) e ENCERRA. O PCM confere e conclui no ERP. Regras e validações na
// rota POST /api/publico/os/[token]; aqui só a tela, celular primeiro.
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, Clock, ExternalLink, FileText, Loader2, Play, Plus, Square, Timer, UserRound, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import DatePicker from "@/components/shared/DatePicker";
import ComboboxWithCreate from "@/components/shared/ComboboxWithCreate";
import type { DadosOSPublica } from "@/lib/manutencao/os-publica";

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

export default function ExecucaoOS({ token, dados: d, exec }: { token: string; dados: DadosOSPublica; exec: Execucao }) {
  const router = useRouter();
  const [eu, setEu] = useState<Eu | null>(null);
  const [trocando, setTrocando] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [agora, setAgora] = useState(() => Date.now());
  const [manualAberto, setManualAberto] = useState(false);
  const [encerrarAberto, setEncerrarAberto] = useState(false);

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

  async function enviar(chave: string, corpo: Record<string, unknown>): Promise<boolean> {
    if (!eu) { pedirIdentificacao(); return false; }
    setOcupado(chave); setErro("");
    try {
      const res = await fetch(`/api/publico/os/${token}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...corpo, ...(eu.id ? { executanteId: eu.id } : { nome: eu.nome }) }),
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

  const meu = (a: Execucao["apontamentos"][number]) => !!eu && (eu.id ? a.executanteId === eu.id : !a.executanteId && a.nome === eu.nome);
  const meuRodando = exec.apontamentos.find((a) => !a.fim && meu(a));
  const totalMs = exec.apontamentos.reduce((s, a) => s + ((a.fim ? new Date(a.fim).getTime() : agora) - new Date(a.inicio).getTime()), 0);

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

      {erro && (
        <div className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 flex items-start gap-2 text-sm text-danger" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span className="flex-1">{erro}</span>
          <button type="button" onClick={() => setErro("")} aria-label="Fechar"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Horas */}
      <section className="space-y-2.5">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground px-1">
          <Timer className="w-4 h-4" /> Horas trabalhadas
          {totalMs > 0 && <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground normal-case tracking-normal">{duracao(totalMs)}</span>}
        </h2>
        <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
          {meuRodando ? (
            <button type="button" disabled={!!ocupado} onClick={() => enviar("parar", { acao: "parar", apontamentoId: meuRodando.id })}
              className="w-full h-14 rounded-2xl bg-danger text-danger-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
              {ocupado === "parar" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Square className="w-5 h-5" />}
              Parar cronômetro · {duracao(agora - new Date(meuRodando.inicio).getTime())}
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!!ocupado} onClick={() => enviar("iniciar", { acao: "iniciar" })}
                className="h-14 rounded-2xl bg-success text-success-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                {ocupado === "iniciar" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />} Iniciar
              </button>
              <button type="button" disabled={!!ocupado} onClick={() => (eu ? setManualAberto(true) : pedirIdentificacao())}
                className="h-14 rounded-2xl border border-border bg-card text-base font-medium text-foreground inline-flex items-center justify-center gap-2 disabled:opacity-60">
                <Clock className="w-5 h-5" /> Lançar horas
              </button>
            </div>
          )}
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
            <p className="text-xs text-muted-foreground">Nenhuma hora lançada ainda. Ao chegar na máquina, toque em <b>Iniciar</b>; ao terminar, em <b>Parar</b>.</p>
          )}
        </div>
      </section>

      {/* Atividades / checklist */}
      {d.atividades.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground px-1">
            <ClipboardCheck className="w-4 h-4" /> Atividades · {d.atividades.filter((a) => a.feita).length}/{d.atividades.length} feitas
          </h2>
          <ol className="rounded-2xl border border-border bg-card divide-y divide-border">
            {d.atividades.map((a) => (
              <Atividade key={a.id} a={a} ocupado={ocupado === a.id} onSalvar={(corpo) => enviar(a.id, { acao: "responder", linhaId: a.id, ...corpo })} />
            ))}
          </ol>
        </section>
      )}

      {/* Serviço executado — cada executante descreve o que fez */}
      <RelatoServico relatos={d.relatos} eu={eu} ocupado={ocupado === "relato"}
        onSalvar={(texto) => enviar("relato", { acao: "relato", texto })} onPedirIdentificacao={pedirIdentificacao} />

      {/* Falha (OS corretiva) */}
      {exec.exigeFalha && (
        <RegistrarFalha exec={exec} ocupado={ocupado === "falha"} onRegistrar={(corpo) => enviar("falha", { acao: "falha", ...corpo })} />
      )}

      {/* Rodapé: encerrar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur">
        <div className="max-w-lg mx-auto px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => (eu ? setEncerrarAberto(true) : pedirIdentificacao())}
            className="w-full h-14 rounded-2xl bg-info text-info-foreground text-base font-semibold inline-flex items-center justify-center gap-2 shadow-lg active:scale-[0.99] transition-transform">
            <CheckCircle2 className="w-5 h-5" /> Terminei — encerrar OS
          </button>
          <a href={`/pcm/os?os=${d.id}`} className="mt-1.5 flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
            <ExternalLink className="w-3 h-3" /> Tem login? Abrir no ERP
          </a>
        </div>
      </div>

      {manualAberto && eu && (
        <LancarHoras ocupado={ocupado === "manual"} onFechar={() => setManualAberto(false)}
          onSalvar={async (corpo) => { if (await enviar("manual", { acao: "manual", ...corpo })) setManualAberto(false); }} />
      )}
      {encerrarAberto && eu && (
        <Encerrar d={d} exec={exec} eu={eu} meuRodando={!!meuRodando} ocupado={ocupado === "encerrar"} erro={erro}
          onFechar={() => { setEncerrarAberto(false); setErro(""); }}
          onEncerrar={async (corpo) => { if (await enviar("encerrar", { acao: "encerrar", ...corpo })) setEncerrarAberto(false); }} />
      )}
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
  // Pendências que o próprio encerramento resolve não aparecem: o cronômetro de quem encerra fecha sozinho.
  const outrosRodando = exec.apontamentos.some((a) => !a.fim && !(eu.id ? a.executanteId === eu.id : !a.executanteId && a.nome === eu.nome));
  const pend = exec.pendencias.filter((p) => {
    if (p.startsWith("Há apontamento de mão de obra em andamento")) return outrosRodando;
    if (p.startsWith("Informe quando o ativo voltou")) return false; // pedido logo abaixo
    if (p.startsWith("Aponte as horas") && meuRodando) return false;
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
      <button type="button" disabled={ocupado || pend.length > 0}
        onClick={() => onEncerrar({
          observacao: obs,
          ...(d.paradaDesde && voltou.dia && /^\d{2}:\d{2}$/.test(voltou.hora) ? { fimParada: isoBrasilia(voltou.dia, voltou.hora) } : {}),
        })}
        className="w-full h-14 rounded-2xl bg-info text-info-foreground text-base font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
        {ocupado ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} Encerrar OS
      </button>
    </TelaCheia>
  );
}
