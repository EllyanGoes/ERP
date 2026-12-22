"use client";

// App de campo: entrada com CPF, abas do papel de quem entrou e a fila de envio.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Banknote, CloudOff, History, Package, Truck, Undo2, Warehouse } from "lucide-react";
import { cn } from "@/lib/utils";
import { aceitos, apagar, enviarFila, FILA, guardar, ler, listarFila, LOGIN, MUDOU, tentarDeNovo, tirarDaFila, type Registro } from "./fila";
import { adiantar, esquecerMemoria, useSituacao } from "./dados";
import { Carregar, ParaCarregar, Retirar, Voltou } from "./Estoquista";
import { Historico } from "./Historico";
import { DarEntrada, EntradasDeHoje, Estoque, Inventario } from "./EstoqueApp";
import { Carga, Dinheiro, Entregar, MinhasCargas, NaoEntregue } from "./Motorista";
import { AZUL, BRANCO, CAIXA, CampoCtx, CARTAO, Erro, hora, registrarDe, Tela, Vazio, type Eu } from "./ui";

type Passo = { t: string; id: string };
const ABAS = {
  cargas: { r: "Carregar", I: Truck }, estoque: { r: "Estoque", I: Package }, voltou: { r: "Voltou", I: Undo2 }, historico: { r: "Histórico", I: History },
  minhas: { r: "Minhas cargas", I: Truck }, dinheiro: { r: "Dinheiro", I: Banknote },
} as const;
type Aba = keyof typeof ABAS;
/** O que cada aba lê: fica pronto antes de a pessoa tocar nela. */
const LISTAS: Record<Aba, string[]> = {
  cargas: ["/api/pdv/cargas", "/api/pdv/retiradas"], estoque: ["/api/pdv/app/estoque", "/api/pdv/app/entradas"], voltou: ["/api/pdv/retornos"], historico: ["/api/pdv/app/historico"],
  minhas: ["/api/pdv/cargas?minhas=1"], dinheiro: ["/api/pdv/cargas?minhas=1"],
};

export default function Campo() {
  const [eu, setEu] = useState<Eu | null | undefined>(undefined); // undefined = abrindo
  const [vencida, setVencida] = useState(false);
  const entrar = useCallback(async () => {
    // Abre com quem já estava neste celular; o ERP confere logo em seguida.
    void ler<Eu>("eu").then((g) => { if (g) setEu((x) => (x === undefined ? g : x)); });
    try {
      const r = await fetch("/api/pdv/app/eu", { cache: "no-store" });
      if (r.status === 401) { setEu(null); return; }
      const j = await r.json();
      if (r.ok) { setEu(j.data); setVencida(false); void guardar("eu", j.data).catch(() => {}); void fetch("/api/auth/refresh", { method: "POST" }).catch(() => {}); return; }
    } catch { /* sem sinal: segue quem já estava */ }
    setEu((await ler<Eu>("eu")) ?? null);
  }, []);
  useEffect(() => {
    void entrar();
    void navigator.storage?.persist?.().catch(() => false);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw-campo.js", { scope: "/campo" }).catch(() => {});
    const login = () => setVencida(true);
    window.addEventListener(LOGIN, login);
    return () => window.removeEventListener(LOGIN, login);
  }, [entrar]);
  // Sessão de 24 h: renova enquanto o app é usado.
  useEffect(() => { if (!eu) return; const t = setInterval(() => { if (navigator.onLine) void fetch("/api/auth/refresh", { method: "POST" }).catch(() => {}); }, 30 * 60_000); return () => clearInterval(t); }, [eu]);
  if (eu === undefined) return <div className="flex h-[100dvh] items-center justify-center bg-slate-100 text-muted-foreground dark:bg-background">Abrindo…</div>;
  if (!eu || vencida) return <Entrar aviso={vencida ? "Sua entrada venceu. Entre de novo; o que está guardado no celular não se perde." : ""} pronto={entrar} />;
  return <Programa key={`${eu.id}:${eu.empresaId}:${eu.estoquista}:${eu.motorista}`} eu={eu} sair={async () => { await fetch("/api/auth/logout", { method: "POST" }).catch(() => {}); await apagar("eu"); esquecerMemoria(); try { sessionStorage.removeItem("campo-nav"); } catch { /* nada */ } setEu(null); }} />;
}

function Entrar({ aviso, pronto }: { aviso: string; pronto: () => Promise<void> }) {
  const [cpf, setCpf] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const d = cpf.replace(/\D/g, "").slice(0, 11), mascara = d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
  async function entrar(e: React.FormEvent) {
    e.preventDefault(); setErro(""); setIndo(true);
    try { const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: d, senha }) }); const j = await r.json().catch(() => ({})); if (r.ok) await pronto(); else setErro(r.status === 401 ? "CPF ou senha não conferem." : j.error ?? "Não consegui entrar."); } catch { setErro("Sem internet. Para entrar é preciso ter sinal."); }
    setIndo(false);
  }
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-slate-100 p-4 dark:bg-background">
      <div className="text-center"><div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-green-700 text-white"><Truck className="h-8 w-8" /></div><h1 className="mt-4 text-2xl font-bold">Pátio e entregas</h1><p className="text-muted-foreground">Estoquista e motorista</p></div>
      <form onSubmit={entrar} className={cn(CARTAO, "w-full max-w-sm space-y-4")}>
        {aviso && <p className="text-sm">{aviso}</p>}
        <label className="block space-y-1 font-semibold">CPF<input inputMode="numeric" autoComplete="username" value={mascara} onChange={(e) => setCpf(e.target.value)} placeholder="000.000.000-00" className={cn(CAIXA, "text-lg font-normal")} /></label>
        <label className="block space-y-1 font-semibold">Senha<input type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} className={cn(CAIXA, "text-lg font-normal")} /></label>
        <Erro>{erro}</Erro>
        <button type="submit" disabled={indo || d.length !== 11 || !senha} className={cn(AZUL, "w-full")}>{indo ? "Entrando…" : "Entrar"}</button>
      </form>
      <p className="text-sm text-muted-foreground">Esqueceu a senha? Peça uma nova na loja.</p>
    </main>
  );
}

function Programa({ eu, sair }: { eu: Eu; sair: () => Promise<void> }) {
  const abas = useMemo<Aba[]>(() => [...(eu.estoquista ? (["cargas", "estoque", "voltou", "historico"] as Aba[]) : []), ...(eu.motorista ? (eu.financeiroNoErp ? ["minhas", "dinheiro"] : ["minhas"]) as Aba[] : [])], [eu]);
  // A câmera pode derrubar o navegador: ao voltar, abre onde estava.
  const [nav, setNav] = useState<{ aba: Aba; pilha: Passo[] }>(() => { try { const n = JSON.parse(sessionStorage.getItem("campo-nav") ?? "null"); if (n && abas.includes(n.aba)) return n; } catch { /* começa do zero */ } return { aba: abas[0], pilha: [] }; });
  const [fila, setFila] = useState<Registro[]>([]);
  const [rede, setRede] = useState(true);
  const [aviso, setAviso] = useState("");
  const [saindo, setSaindo] = useState(false);
  useEffect(() => { try { sessionStorage.setItem("campo-nav", JSON.stringify(nav)); } catch { /* só conveniência */ } }, [nav]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(""), 5000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => {
    const ver = () => void listarFila().then((f) => setFila(f.filter((r) => r.usuario === eu.id))).catch(() => {});
    const on = () => { setRede(navigator.onLine); if (navigator.onLine) void enviarFila(eu.id); };
    ver(); on();
    const t = setInterval(() => { if (navigator.onLine) void listarFila().then((f) => { if (f.some((r) => r.usuario === eu.id && !r.erro)) void enviarFila(eu.id); }); }, 15_000);
    const voltar = () => setNav((n) => ({ ...n, pilha: n.pilha.slice(0, -1) })); // botão Voltar do Android
    window.addEventListener(FILA, ver); window.addEventListener("online", on); window.addEventListener("offline", on); window.addEventListener("popstate", voltar);
    return () => { clearInterval(t); window.removeEventListener(FILA, ver); window.removeEventListener("online", on); window.removeEventListener("offline", on); window.removeEventListener("popstate", voltar); };
  }, [eu.id]);
  // Outras abas: carrega logo depois da que está aberta, e de novo quando algo é registrado.
  useEffect(() => {
    let fim = false, t: ReturnType<typeof setTimeout>;
    const urls = Array.from(new Set(abas.flatMap((a) => LISTAS[a])));
    const ir = () => { clearTimeout(t); t = setTimeout(() => void adiantar(eu, urls, () => fim), 1500); };
    ir(); window.addEventListener(MUDOU, ir);
    return () => { fim = true; clearTimeout(t); window.removeEventListener(MUDOU, ir); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eu.id, eu.empresaId, abas]);
  const situacao = useSituacao();
  const abrir = useCallback((t: string, id: string) => { setAviso(""); history.pushState({ campo: true }, ""); setNav((n) => ({ ...n, pilha: [...n.pilha, { t, id }] })); }, []);
  const voltar = useCallback(() => { if (history.state?.campo) history.back(); else setNav((n) => ({ ...n, pilha: n.pilha.slice(0, -1) })); }, []);
  const esperando = fila.filter((r) => !r.erro), recusados = fila.filter((r) => r.erro);
  const ctx = useMemo(() => ({
    eu, enviar: registrarDe(eu.id), avisar: setAviso,
    // O que está na fila vale sempre; o que já foi aceito, até a lista nova chegar.
    efeitos: [...aceitos, ...fila.filter((r) => r.efeito && !r.erro && !r.feito).map((r) => ({ efeito: r.efeito!, em: Infinity }))],
  }), [eu, fila]);
  const passo = nav.pilha.at(-1);
  const propsNav = { abrir, voltar };
  const botaoSair = <button type="button" className={cn(BRANCO, "min-h-11")} onClick={() => setSaindo(true)}>Sair</button>;
  const tela = !passo ? null : passo.t === "carregar" ? <Carregar id={passo.id} voltar={voltar} /> : passo.t === "retirar" ? <Retirar id={passo.id} voltar={voltar} /> : passo.t === "entrada" ? <DarEntrada voltar={voltar} /> : passo.t === "entradas" ? <EntradasDeHoje {...propsNav} /> : passo.t === "inventario" ? <Inventario voltar={voltar} />
    : passo.t === "carga" ? <Carga id={passo.id} {...propsNav} /> : passo.t === "entregar" ? <Entregar id={passo.id} voltar={voltar} /> : passo.t === "nao" ? <NaoEntregue id={passo.id} voltar={voltar} /> : <Envios fila={fila} rede={rede} voltar={voltar} />;
  if (abas.length === 0) return <div className="flex h-[100dvh] flex-col bg-slate-100 dark:bg-background"><Tela titulo={eu.nome} acao={<button type="button" className={BRANCO} onClick={() => void sair()}>Sair</button>}><Vazio>{eu.semVinculo ? "Seu acesso ainda não está ligado a um motorista. Peça à loja para ligar em PDV, Configuração, Acesso aos aplicativos." : "Seu acesso não tem o app do estoquista nem o do motorista, ou a loja desligou o aplicativo."}</Vazio></Tela></div>;
  return (
    <CampoCtx.Provider value={ctx}>
      <div className="mx-auto flex h-[100dvh] max-w-xl flex-col bg-slate-100 dark:bg-background">
        {(!rede || fila.length > 0) && passo?.t !== "envios" && (
          <button type="button" onClick={() => abrir("envios", "")} className={cn("flex min-h-10 items-center gap-2 px-3 py-1.5 text-left text-sm font-semibold", recusados.length ? "bg-red-700 text-white" : "bg-amber-200 text-amber-950")}>
            {!rede && <CloudOff className="h-4 w-4 shrink-0" />}<span className="flex-1">{recusados.length ? `${recusados.length} ${recusados.length === 1 ? "registro precisa" : "registros precisam"} de você` : `${rede ? "" : "Sem internet. "}${esperando.length ? `${esperando.length} ${esperando.length === 1 ? "registro guardado" : "registros guardados"} no celular${rede ? ", enviando" : ""}` : "Pode continuar trabalhando"}`}</span><span className="underline">Ver</span>
          </button>)}
        {aviso && <p role="status" className="bg-green-800 px-3 py-2 text-sm font-semibold text-white">{aviso}</p>}
        <div key={passo ? `${passo.t}:${passo.id}` : nav.aba} className="relative flex min-h-0 flex-1 flex-col">
          {situacao && rede && <p role="status" className="pointer-events-none absolute inset-x-0 bottom-3 z-10 mx-auto w-fit rounded-full bg-slate-900/85 px-3 py-1 text-xs font-semibold text-white">{situacao}</p>}
          {tela ?? (nav.aba === "cargas" ? <ParaCarregar {...propsNav} acao={botaoSair} /> : nav.aba === "estoque" ? <Estoque {...propsNav} /> : nav.aba === "voltou" ? <Voltou /> : nav.aba === "historico" ? <Historico /> : nav.aba === "minhas" ? <MinhasCargas {...propsNav} acao={botaoSair} /> : <Dinheiro />)}
        </div>
        {!passo && <nav className="flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">{abas.map((a) => { const { r, I } = ABAS[a]; return <button key={a} type="button" aria-current={nav.aba === a ? "page" : undefined} onClick={() => setNav({ aba: a, pilha: [] })} className={cn("flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ring", nav.aba === a ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground")}><I className="h-5 w-5" />{r}</button>; })}</nav>}
        {saindo && <div role="dialog" aria-modal="true" aria-label="Sair" className="fixed inset-0 z-50 flex items-end bg-black/50 p-4"><div className="mx-auto w-full max-w-md space-y-3 rounded-2xl bg-card p-5"><h2 className="text-xl font-bold">Sair deste celular?</h2><p className="text-muted-foreground">{fila.length ? `${fila.length} ${fila.length === 1 ? "registro ainda não foi enviado" : "registros ainda não foram enviados"}. ${fila.length === 1 ? "Ele fica guardado" : "Eles ficam guardados"} aqui e só ${fila.length === 1 ? "vai" : "vão"} quando você entrar de novo neste celular.` : `${eu.nome}, para voltar você vai precisar do CPF e da senha.`}</p><button type="button" className={cn(AZUL, "w-full")} onClick={() => setSaindo(false)}>Continuar aqui</button><button type="button" className={cn(BRANCO, "w-full")} onClick={() => void sair()}>Sair</button></div></div>}
      </div>
    </CampoCtx.Provider>
  );
}

function Envios({ fila, rede, voltar }: { fila: Registro[]; rede: boolean; voltar: () => void }) {
  const [apagando, setApagando] = useState<string | null>(null);
  return (
    <Tela titulo="Guardado no celular" sub={rede ? "Com internet" : "Sem internet"} voltar={voltar}>
      {fila.length === 0 && <Vazio>Está tudo enviado.</Vazio>}
      {fila.map((r) => <article key={r.chave} className={cn(CARTAO, "space-y-3", r.erro && "border-2 border-red-600")}><div><h2 className="font-bold">{r.rotulo}</h2><p className="text-sm text-muted-foreground">{hora(r.em)}{r.feito ? `, falta enviar ${r.fotos.length} ${r.fotos.length === 1 ? "foto" : "fotos"}` : r.fotos.length ? `, com ${r.fotos.length} ${r.fotos.length === 1 ? "foto" : "fotos"}` : ""}</p></div>
        {r.erro ? <><Erro>{r.erro}</Erro>{apagando === r.chave ? <><p className="text-sm">Este registro e as fotos dele somem deste celular. Avise a loja para lançar pelo computador.</p><div className="grid grid-cols-2 gap-2"><button type="button" className={BRANCO} onClick={() => setApagando(null)}>Não apagar</button><button type="button" className={cn(AZUL, "bg-red-700")} onClick={() => void tirarDaFila(r.chave)}>Apagar</button></div></> : <div className="grid grid-cols-2 gap-2"><button type="button" className={BRANCO} onClick={() => setApagando(r.chave)}>Apagar</button><button type="button" className={AZUL} onClick={() => void tentarDeNovo(r, r.codigo === "ALERTA" ? { confirmouAlerta: true } : undefined)}>{r.codigo === "ALERTA" ? "Está certo, enviar" : "Tentar de novo"}</button></div>}</> : <p className="flex items-center gap-2 text-sm"><Warehouse className="h-4 w-4" />{rede ? "Enviando…" : "Envia sozinho quando a internet voltar."}</p>}</article>)}
    </Tela>
  );
}
