"use client";

// Peças das telas de campo: botões grandes, uma ação por vez, letra de ler no sol.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Camera, ChevronLeft, Minus, Plus, Trash2 } from "lucide-react";
import { comprimirFoto, type FotoPronta } from "@/lib/pdv/foto";
import { buscarLocal, localAgora } from "@/lib/pdv/local-foto";
import { cn, parseDecimal } from "@/lib/utils";
import { buscar, chaveDe, daMemoria, doAparelho, mostravel, RECENTE_MS, situar, type Lido } from "./dados";
import { apagar, guardar, ler, MUDOU, registrar, type Efeito, type Registro, type Resultado } from "./fila";

export type Eu = { id: string; nome: string; empresaId: string; empresa: string; gerente: boolean; estoquista: boolean; motorista: boolean; semVinculo: boolean; fotoObrigatoria: boolean; financeiroNoErp?: boolean };
export type Ctx = { eu: Eu; efeitos: { efeito: Efeito; em: number }[]; enviar: (r: Omit<Registro, "em" | "usuario">) => Promise<Resultado>; avisar: (m: string) => void };
export const CampoCtx = createContext<Ctx | null>(null);
export const useCampo = () => useContext(CampoCtx)!;
export const registrarDe = (usuario: string) => (r: Omit<Registro, "em" | "usuario">) => registrar({ ...r, usuario });

export const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
export const diaMes = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
export const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const B = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-[15px] font-semibold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground disabled:border-border";
export const AZUL = cn(B, "bg-blue-700 text-white active:bg-blue-800"), VERDE = cn(B, "bg-green-700 text-white active:bg-green-800"), BRANCO = cn(B, "border border-border bg-card active:bg-muted");
export const CAIXA = "h-11 w-full rounded-lg border border-slate-400 bg-card px-3 text-base focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/30 dark:border-slate-600";
export const CARTAO = "rounded-xl border border-border bg-card p-3";
export const Nota = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">{children}</p>;
export const Erro = ({ children }: { children: React.ReactNode }) => (children ? <p role="alert" className="rounded-lg bg-red-100 px-3 py-2 text-sm font-semibold text-red-900 dark:bg-red-500/20 dark:text-red-100">{children}</p> : null);
export const Vazio = ({ children }: { children: React.ReactNode }) => <p className="px-4 py-10 text-center text-muted-foreground">{children}</p>;
export const Barra = ({ feitos, total }: { feitos: number; total: number }) => <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full bg-green-700 transition-[width]" style={{ width: `${total ? (feitos / total) * 100 : 0}%` }} /></div>;

/** Uma tela: cabeçalho fixo, conteúdo que rola e o botão principal no polegar. */
export function Tela({ titulo, sub, voltar, acao, rodape, children }: { titulo: string; sub?: string; voltar?: () => void; acao?: React.ReactNode; rodape?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 items-center gap-1 border-b border-border bg-card px-3 py-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
        {voltar && <button type="button" aria-label="Voltar" onClick={voltar} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl active:bg-muted"><ChevronLeft className="h-6 w-6" /></button>}
        <div className="min-w-0 flex-1"><h1 className="truncate text-lg font-bold leading-tight">{titulo}</h1>{sub && <p className="truncate text-sm text-muted-foreground">{sub}</p>}</div>{acao}
      </header>
      <main className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">{children}</main>
      {rodape && <div className="flex gap-2 border-t border-border bg-card px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] [&>button]:flex-1">{rodape}</div>}
    </div>
  );
}

export function Quantidade({ valor, mudar, un, maximo, rotulo }: { valor: number; mudar: (v: number) => void; un: string; maximo?: number; rotulo: string }) {
  const [t, setT] = useState(() => String(valor).replace(".", ","));
  const ult = useRef(valor);
  useEffect(() => { if (valor !== ult.current) { ult.current = valor; setT(String(valor).replace(".", ",")); } }, [valor]);
  const por = (v: number) => { const x = r3(Math.max(0, maximo === undefined ? v : Math.min(maximo, v))); ult.current = x; setT(String(x).replace(".", ",")); mudar(x); };
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label={`Menos, ${rotulo}`} onClick={() => por(valor - 1)} className={cn(BRANCO, "w-11 px-0")}><Minus className="h-5 w-5" /></button>
      <input inputMode="decimal" aria-label={rotulo} value={t} onFocus={(e) => e.target.select()} onBlur={() => por(valor)} onChange={(e) => { const s = e.target.value.replace(/[^0-9.,]/g, ""); setT(s); const v = parseDecimal(s) || 0; const x = maximo === undefined ? v : Math.min(maximo, v); ult.current = x; mudar(x); }}
        className="h-11 w-24 rounded-lg border-2 border-blue-700 bg-card text-center text-xl font-bold tabular-nums focus:outline-none focus:ring-4 focus:ring-blue-700/30" />
      <button type="button" aria-label={`Mais, ${rotulo}`} onClick={() => por(valor + 1)} className={cn(BRANCO, "w-11 px-0")}><Plus className="h-5 w-5" /></button>
      <span className="font-semibold">{maximo === undefined ? un : `de ${num(maximo)} ${un}`}</span>
    </div>
  );
}

export function Escolha<T extends string>({ opcoes, valor, mudar, lado = false }: { opcoes: { v: T; t: string; d?: string }[]; valor: T | ""; mudar: (v: T) => void; lado?: boolean }) {
  return <div role="radiogroup" className={lado ? "grid auto-cols-fr grid-flow-col gap-2" : "space-y-2"}>{opcoes.map((o) => (
    <button key={o.v} type="button" role="radio" aria-checked={valor === o.v} onClick={() => mudar(o.v)} className={cn("flex min-h-11 w-full items-center gap-3 rounded-lg border-2 px-3 py-1.5 text-left focus:outline-none focus-visible:ring-4 focus-visible:ring-ring", lado && "justify-center text-center", valor === o.v ? "border-blue-700 bg-blue-50 dark:bg-blue-500/20" : "border-border bg-card")}>
      {!lado && <span aria-hidden className={cn("h-5 w-5 shrink-0 rounded-full border-2", valor === o.v ? "border-[6px] border-blue-700" : "border-slate-400")} />}<span className="font-semibold">{o.t}{o.d && <span className="block text-sm font-normal text-muted-foreground">{o.d}</span>}</span></button>))}</div>;
}

function Mini({ f }: { f: FotoPronta }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const u = URL.createObjectURL(f.blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [f.blob]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={f.tipo} className="h-20 w-full rounded-lg object-cover" /> : <div className="h-20 rounded-lg bg-muted" />;
}
const LOGOS: Record<string, string> = { emp_tramontin: "/logos/tramontin.png" };
/** Fotos só pela câmera, já diminuídas e carimbadas com hora, data, local e empresa. `referencia` = minuta ou romaneio. */
export function Fotografar({ titulo, tipos, fotos, mudar, obrigatoria, referencia }: { titulo: string; tipos: string[]; fotos: FotoPronta[]; mudar: (f: FotoPronta[]) => void; obrigatoria: boolean; referencia?: string }) {
  const { eu } = useCampo();
  useEffect(() => { void buscarLocal(); }, []);
  const ref = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const prox = tipos.find((t) => !fotos.some((f) => f.tipo === t)) ?? "Outra foto";
  const usar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const a = e.target.files?.[0]; e.target.value = ""; if (!a) return;
    setErro(""); setIndo(true);
    try {
      // Hora da foto: a do arquivo quando a câmera acabou de tirar; senão, agora.
      const agora = Date.now(), quando = new Date(a.lastModified && a.lastModified <= agora && agora - a.lastModified < 15 * 60_000 ? a.lastModified : agora);
      const l = await localAgora();
      const blob = await comprimirFoto(a, { quando, empresa: eu.empresa || "", logo: LOGOS[eu.empresaId] ?? null, endereco: l?.endereco, posicao: l, linha: [prox, referencia, eu.nome].filter(Boolean).join(" · ") });
      mudar([...fotos, { chave: crypto.randomUUID(), tipo: prox, tiradaEm: quando.toISOString(), blob }]);
    }
    catch { setErro("Não consegui usar esta foto. Feche outros aplicativos e tente de novo, ou tire a foto pela câmera do celular e use Escolher da galeria."); }
    setIndo(false);
  };
  return (
    <section className={cn(CARTAO, "space-y-2")}>
      <p className="font-semibold">{titulo}{obrigatoria && <span className="font-normal text-muted-foreground"> (ao menos uma)</span>}</p>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void usar(e)} />
      <input ref={galeria} type="file" accept="image/*" className="hidden" onChange={(e) => void usar(e)} />
      <div className="grid grid-cols-3 gap-2">
        {fotos.map((f) => <figure key={f.chave} className="relative"><Mini f={f} /><figcaption className="mt-1 text-xs text-muted-foreground">{f.tipo}, {hora(f.tiradaEm)}</figcaption><button type="button" aria-label={`Apagar foto: ${f.tipo}`} onClick={() => mudar(fotos.filter((x) => x !== f))} className="absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white"><Trash2 className="h-4 w-4" /></button></figure>)}
        {fotos.length < 6 && <button type="button" disabled={indo} onClick={() => ref.current?.click()} className="flex h-20 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-blue-700 bg-blue-50 px-2 text-center text-sm font-semibold text-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-ring dark:bg-blue-500/10 dark:text-blue-200"><Camera className="h-6 w-6" />{indo ? "Guardando…" : prox}</button>}
      </div>
      {fotos.length < 6 && <button type="button" disabled={indo} onClick={() => galeria.current?.click()} className="min-h-11 text-sm font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300">Escolher da galeria</button>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
    </section>
  );
}

/** Observação livre do estoquista: vai junto com o registro e aparece nas Ocorrências da expedição. */
export function Observacao({ valor, mudar }: { valor: string; mudar: (v: string) => void }) {
  return <label className="block space-y-1 font-semibold">Observação <span className="font-normal text-muted-foreground">(opcional)</span>
    <textarea value={valor} maxLength={300} rows={2} onChange={(e) => mudar(e.target.value)} className={cn(CAIXA, "h-auto min-h-[4.5rem] py-2 font-normal")} /></label>;
}

/** Rascunho guardado no celular: tirar foto pode fechar o navegador e nada se perde. */
export function useRascunho<T extends object>(chave: string, inicial: () => T) {
  const { eu } = useCampo();
  const k = `rasc:${eu.id}:${chave}`;
  const [v, setV] = useState<T>(inicial);
  const [pronto, setPronto] = useState(false);
  const vivo = useRef(true);
  useEffect(() => { void ler<T>(k).then((g) => { if (g) setV((x) => ({ ...x, ...g })); setPronto(true); }); }, [k]);
  useEffect(() => { if (pronto && vivo.current) void guardar(k, v).catch(() => {}); }, [k, v, pronto]);
  const mudar = useCallback((m: Partial<T>) => setV((x) => ({ ...x, ...m })), []);
  const limpar = useCallback(async () => { vivo.current = false; await apagar(k); }, [k]);
  return { v, mudar, limpar, pronto };
}

type Estado = { chave: string; lido: Lido | null; conferido: boolean; velho: boolean; erro: string };
const inicial = (k: string): Estado => { const m = daMemoria(k); return { chave: k, lido: mostravel(m) ? m : null, conferido: false, velho: false, erro: "" }; };
/** Mostra na hora a última leitura e confere no ERP por trás; sem sinal, fica com ela. */
export function useDados<T>(url: string) {
  const { eu } = useCampo();
  const chave = chaveDe(eu, url);
  const [guardado, setD] = useState<Estado>(() => inicial(chave));
  const d = guardado.chave === chave ? guardado : inicial(chave);
  const tela = useRef({}).current;
  const carregar = useCallback(async () => {
    const mudar = (f: (x: Estado) => Estado) => setD((x) => (x.chave === chave ? f(x) : x));
    const r = await buscar(chave, url);
    if (r.t === "ok") mudar((x) => (x.lido && x.lido.em > r.lido.em ? { ...x, conferido: true, velho: false, erro: "" } : { ...x, lido: r.lido, conferido: true, velho: false, erro: "" }));
    // Recusa de verdade (permissão): o que estava só guardado não vale mais.
    else if (r.t === "recusou") mudar((x) => ({ ...x, lido: x.conferido ? x.lido : null, erro: r.erro }));
    else if (r.t === "rede") {
      const g = await doAparelho(chave);
      mudar((x) => (x.lido || g ? { ...x, lido: x.lido ?? g, velho: true } : { ...x, erro: "Sem internet, e esta tela ainda não foi aberta neste celular." }));
    }
  }, [chave, url]);
  useEffect(() => {
    setD((x) => (x.chave === chave ? x : inicial(chave)));
    if (!daMemoria(chave)) void doAparelho(chave).then((g) => { if (mostravel(g)) setD((x) => (x.chave === chave && !x.lido && !x.erro ? { ...x, lido: g } : x)); });
    void carregar();
    const f = () => { if (!document.hidden) void carregar(); };
    const t = setInterval(f, 20_000);
    window.addEventListener(MUDOU, f); window.addEventListener("online", f); document.addEventListener("visibilitychange", f);
    return () => { clearInterval(t); window.removeEventListener(MUDOU, f); window.removeEventListener("online", f); document.removeEventListener("visibilitychange", f); };
  }, [carregar, chave]);
  useEffect(() => {
    const em = d.lido?.em ?? null, avisar = em === null ? !d.erro : (!d.conferido || d.velho) && Date.now() - em > RECENTE_MS;
    situar(tela, avisar ? { em, falhou: d.velho } : null);
    return () => situar(tela, null);
  }, [tela, d.lido, d.erro, d.conferido, d.velho]);
  return { dados: (d.lido?.data ?? null) as T | null, em: d.lido?.em ?? 0, velho: d.velho, erro: d.erro, carregar };
}
