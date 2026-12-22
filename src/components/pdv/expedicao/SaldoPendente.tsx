"use client";

// Expedição › Saldo pendente: tudo o que foi vendido e ainda não saiu nem foi
// liberado — o que vamos entregar e o que o cliente vem retirar. Liberar diz quanto
// sai agora e cria as minutas; o estoquista não vê esta lista.
import { useState } from "react";
import type { PendentePdv, UnidadePdv } from "@/lib/pdv/tipos-expedicao";
import { cn, parseDecimal } from "@/lib/utils";
import { EVENTO_MUDOU } from "../DetalhePedidoErp";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, num, quando, TH, type PropsAba } from "./comum";
import { FORMATOS, formatoSalvo, guardarFormato, imprimirMinutas, type Formato } from "./impressao";
import MudarSaida from "./MudarSaida";

type Filtro = "TODOS" | "ENTREGA" | "RETIRADA";
type Item = PendentePdv["itens"][number];
type Linha = { p: PendentePdv; i: Item; primeira: boolean };

export const Tipo = ({ entrega }: { entrega: boolean }) => <span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold", entrega ? "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200" : "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200")}>{entrega ? "Entrega" : "Retira"}</span>;

/** "12 PLT + 37 UN" quando o produto tem palete. */
export function emPaletes(q: number, us: UnidadePdv[] | undefined) {
  const plt = us?.find((u) => /^PLT$/i.test(u.sigla));
  if (!plt || q < plt.fator) return null;
  const n = Math.floor(q / plt.fator + 1e-9), resto = Math.round((q - n * plt.fator) * 1000) / 1000;
  return `${num(n)} PLT${resto > 0 ? ` + ${num(resto)} ${us![0].sigla}` : ""}`;
}

export default function SaldoPendente({ p, recarregar, avisar, busca }: PropsAba) {
  const [filtro, setFiltro] = useState<Filtro>("TODOS");
  const [liberar, setLiberar] = useState<string | null>(null);
  const [mudar, setMudar] = useState<{ p: PendentePdv; item: Item } | null>(null);
  const [dividir, setDividir] = useState<{ p: PendentePdv; item: Item } | null>(null);
  // Um pedido com entrega e retirada aparece junto: uma linha por item.
  const porPedido = new Map<string, PendentePdv[]>();
  for (const x of p.pendentes) porPedido.set(x.pedidoId, [...(porPedido.get(x.pedidoId) ?? []), x]);
  const linhas: Linha[] = [];
  const contagem = { ENTREGA: 0, RETIRADA: 0 };
  for (const grupo of Array.from(porPedido.values())) {
    const lista = grupo.flatMap((x) => x.itens.map((i) => ({ p: x, i }))).filter(({ p: x, i }) => (filtro === "TODOS" || x.tipo === filtro) && acha(busca, x.numero, x.codigo, x.cliente.nome, x.vendedor, i.descricao));
    for (const x of grupo) contagem[x.tipo] += x.itens.length;
    lista.forEach((l, k) => linhas.push({ ...l, primeira: k === 0 }));
  }
  const pode = p.pode.organizar ?? (p.pode.liberar || p.pode.expedir);
  const pronto = async (m: string) => { setLiberar(null); setMudar(null); setDividir(null); avisar(m); await recarregar(); window.dispatchEvent(new Event(EVENTO_MUDOU)); };
  const chip = (f: Filtro, r: string, n: number, cor?: string) => (
    <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)} className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm", filtro === f ? "bg-blue-700 font-semibold text-white" : "border border-border bg-card hover:bg-muted")}>{cor && <span aria-hidden className={cn("h-2 w-2 rounded-full", cor)} />}{r} {n}</button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[280px] flex-1"><h2 className="text-base font-bold">Saldo pendente dos pedidos</h2><p className="text-sm text-muted-foreground">O que foi vendido e ainda não saiu nem foi liberado: o que vamos entregar e o que o cliente vem retirar. O estoquista não vê esta lista.</p></div>
        <div role="group" aria-label="Filtrar por saída" className="flex flex-wrap gap-2">{chip("TODOS", "Todos", contagem.ENTREGA + contagem.RETIRADA)}{chip("ENTREGA", "Entregar", contagem.ENTREGA, "bg-violet-600")}{chip("RETIRADA", "Retirar", contagem.RETIRADA, "bg-teal-600")}</div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[980px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Pedido</th><th className={TH}>Cliente</th><th className={TH}>Vendido em</th><th className={TH}>Item</th><th className={cn(TH, "text-right")}>Vendido</th><th className={cn(TH, "text-right")}>Falta liberar</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
        <tbody className="divide-y divide-border">
          {linhas.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">{busca ? "Nada encontrado." : "Nenhum saldo pendente: tudo o que foi vendido já foi liberado."}</td></tr>}
          {linhas.map(({ p: x, i, primeira }) => {
            const plt = emPaletes(i.saldo, i.unidades);
            const intocado = i.saiu === 0 && i.saldo >= i.quantidade - 1e-6;
            return (
              <tr key={i.id} className={cn("align-middle", !primeira && "bg-muted/30")}>
                <th scope="row" className={cn("whitespace-nowrap px-3 py-2.5", primeira ? "font-bold" : "font-normal text-muted-foreground")}>{x.numero}<span className="block text-xs font-normal text-muted-foreground">{primeira ? x.codigo : "mesmo pedido"}</span></th>
                <td className="px-3 py-2.5">{primeira ? <>{x.cliente.nome}<span className="block text-xs text-muted-foreground">{x.vendedor}</span></> : <span className="text-xs text-muted-foreground">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{primeira ? quando(x.vendidoEm) : ""}</td>
                <td className="px-3 py-2.5"><div className="flex flex-wrap items-center gap-2"><Tipo entrega={x.tipo === "ENTREGA"} /><span>{i.descricao}</span>
                  {pode && <>{intocado && <button type="button" onClick={() => setMudar({ p: x, item: i })} className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Mudar saída</button>}
                    {i.saldo > 0 && i.quantidade > i.saldo - 1e-6 && <button type="button" onClick={() => setDividir({ p: x, item: i })} className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Dividir saída</button>}</>}</div></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-muted-foreground">{num(i.quantidade)} {i.un}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums">{num(i.saldo)} {i.un}{plt && <span className="block text-xs font-normal text-muted-foreground">{plt}</span>}</td>
                <td className="px-3 py-1.5 text-right">{primeira ? (pode ? <button type="button" className={PRIMARIO} onClick={() => setLiberar(x.pedidoId)}>Liberar</button> : <span className="text-xs text-muted-foreground">Sem permissão</span>) : <span className="text-xs text-muted-foreground">no mesmo Liberar</span>}</td>
              </tr>
            );
          })}
        </tbody></table></div>
      <p className="text-sm text-muted-foreground"><b className="font-semibold">Liberar</b> cria uma minuta para cada saída com o que sai agora. A de entrega vai para Minutas liberadas, onde entra numa carga; a de retirada já aparece no app do estoquista.</p>
      {liberar && <LiberarSaida grupo={porPedido.get(liberar) ?? []} fechar={() => setLiberar(null)} feito={(m) => void pronto(m)} />}
      {mudar && <MudarSaida {...mudar} fechar={() => setMudar(null)} feito={(m) => void pronto(m)} />}
      {dividir && <DividirSaida {...dividir} fechar={() => setDividir(null)} feito={(m) => void pronto(m)} />}
    </div>
  );
}

/** Escolha da unidade (UN, PLT, MI…) usada para dizer quanto sai. */
function Unidades({ us, valor, mudar, rotulo }: { us: UnidadePdv[]; valor: string; mudar: (s: string) => void; rotulo: string }) {
  if (us.length < 2) return <span className="font-semibold">{us[0]?.sigla}</span>;
  return <div role="group" aria-label={`Unidade de ${rotulo}`} className="flex gap-1">{us.map((u) => <button key={u.sigla} type="button" aria-pressed={valor === u.sigla} onClick={() => mudar(u.sigla)} className={cn("min-h-10 min-w-12 rounded-lg px-2 text-sm font-semibold", valor === u.sigla ? "border-2 border-blue-700 bg-blue-50 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "border border-border bg-card hover:bg-muted")}>{u.sigla}</button>)}</div>;
}

export function EscolherFormato({ valor, mudar }: { valor: Formato; mudar: (f: Formato) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">Imprimir em</span>
      <div role="group" aria-label="Formato de impressão" className="flex overflow-hidden rounded-lg border border-border">{FORMATOS.map((f) => <button key={f.v} type="button" aria-pressed={valor === f.v} onClick={() => { mudar(f.v); guardarFormato(f.v); }} className={cn("min-h-10 border-l border-border px-3 first:border-l-0", valor === f.v ? "bg-blue-700 font-semibold text-white" : "bg-card hover:bg-muted")}>{f.r}</button>)}</div>
      <span className="text-xs text-muted-foreground">o computador lembra a última escolha</span>
    </div>
  );
}

function LiberarSaida({ grupo, fechar, feito }: { grupo: PendentePdv[]; fechar: () => void; feito: (m: string) => void }) {
  const base = grupo[0];
  const itens = grupo.flatMap((x) => x.itens.map((i) => ({ ...i, tipo: x.tipo })));
  const unidade0 = (i: (typeof itens)[number]) => (i.unidades?.find((u) => /^PLT$/i.test(u.sigla)) && i.saldo >= (i.unidades.find((u) => /^PLT$/i.test(u.sigla))!.fator) ? "PLT" : i.unidades?.[0]?.sigla ?? i.un);
  const [un, setUn] = useState<Record<string, string>>(() => Object.fromEntries(itens.map((i) => [i.id, unidade0(i)])));
  const [txt, setTxt] = useState<Record<string, string>>({});
  const [formato, setFormato] = useState<Formato>(formatoSalvo);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  if (!base) return null;
  const fator = (i: (typeof itens)[number]) => i.unidades?.find((u) => u.sigla === un[i.id])?.fator ?? 1;
  const ls = itens.map((i) => { const f = fator(i), q = Math.round((parseDecimal(txt[i.id] ?? "") || 0) * f * 1000) / 1000; return { ...i, f, q }; });
  const demais = ls.find((l) => l.q > l.saldo + 1e-6), nada = ls.every((l) => l.q <= 0);
  const tudo = (i: (typeof ls)[number]) => setTxt((t) => ({ ...t, [i.id]: String(Math.round((i.saldo / i.f) * 1000) / 1000).replace(".", ",") }));
  const sai = (t: "ENTREGA" | "RETIRADA") => ls.filter((l) => l.tipo === t && l.q > 0);
  async function confirmar() {
    setIndo(true); setErro("");
    const r = await pedir<{ minutas: { id: string; numero: string; tipo: "ENTREGA" | "RETIRADA" }[] }>("/api/pdv/expedicao/liberar", { pedidoId: base.pedidoId, itens: ls.filter((l) => l.q > 0).map((l) => ({ id: l.id, quantidade: l.q })) });
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    const falhou = await imprimirMinutas(r.data.minutas.map((m) => ({
      numero: m.numero, tipo: m.tipo, pedidoId: base.pedidoId, pedido: base.numero, codigo: base.codigo, cliente: base.cliente.nome, endereco: m.tipo === "ENTREGA" ? base.endereco.texto : null,
      itens: sai(m.tipo).map((l) => ({ pviId: l.id, descricao: l.descricao, un: l.un, quantidade: l.q, extra: emPaletes(l.q, l.unidades) })),
    })), formato);
    feito(`${r.data.minutas.map((m) => `${m.numero} (${m.tipo === "ENTREGA" ? "entrega" : "retirada"})`).join(" e ")} liberada${r.data.minutas.length > 1 ? "s" : ""}.${falhou ? ` Não imprimiu: ${falhou}` : ""}`);
  }
  const nE = sai("ENTREGA").length, nR = sai("RETIRADA").length;
  return (
    <Popup titulo={`Liberar ${base.numero}`} descricao={`${base.cliente.nome}${base.vendedor ? ` · vendido por ${base.vendedor}` : ""} · ${itens.length} ${itens.length === 1 ? "item" : "itens"}`} fechar={fechar} largura="max-w-3xl">
      <div className="space-y-4">
        {ls.map((l) => (
          <div key={l.id} className="space-y-2 rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center gap-2"><Tipo entrega={l.tipo === "ENTREGA"} /><b className="flex-1 font-semibold">{l.descricao}</b><span className="text-sm text-muted-foreground">Vendido {num(l.quantidade)} · já saiu ou liberado {num(Math.round((l.quantidade - l.saldo) * 1000) / 1000)} · <b className="font-bold text-foreground">falta {num(l.saldo)} {l.un}</b></span></div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Sai agora</span>
              <Unidades us={l.unidades?.length ? l.unidades : [{ sigla: l.un, fator: 1 }]} valor={un[l.id]} mudar={(s) => setUn((u) => ({ ...u, [l.id]: s }))} rotulo={l.descricao} />
              <input inputMode="decimal" aria-label={`Sai agora de ${l.descricao}, em ${un[l.id]}`} value={txt[l.id] ?? ""} placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => setTxt((t) => ({ ...t, [l.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-11 w-28 text-right text-base font-bold", l.q > l.saldo + 1e-6 && "border-red-600")} />
              {l.f !== 1 && l.q > 0 && <span className="text-sm text-muted-foreground">= <b className="text-foreground">{num(l.q)} {l.un}</b></span>}
              <button type="button" className={cn(SECUNDARIO, "ml-auto")} onClick={() => tudo(l)}>Tudo</button>
            </div>
            {l.q > 0 && l.q < l.saldo - 1e-6 && <p className="text-xs text-muted-foreground">Os {num(Math.round((l.saldo - l.q) * 1000) / 1000)} {l.un} que ficam continuam no Saldo pendente.</p>}
          </div>
        ))}
        {(nE > 0 || nR > 0) && <div className="space-y-1 rounded-xl bg-muted/50 px-4 py-3 text-sm">
          <b className="font-semibold">Vão sair {(nE ? 1 : 0) + (nR ? 1 : 0)} {(nE ? 1 : 0) + (nR ? 1 : 0) === 1 ? "minuta" : "minutas"}</b>
          {nE > 0 && <p className="flex items-center gap-2"><Tipo entrega /> vai para Minutas liberadas, para entrar numa carga</p>}
          {nR > 0 && <p className="flex items-center gap-2"><Tipo entrega={false} /> já aparece no app do estoquista; o cliente busca</p>}
        </div>}
        <EscolherFormato valor={formato} mudar={setFormato} />
        {(erro || demais) && <p role="alert" className="text-sm text-danger">{erro || `${demais!.descricao}: falta liberar ${num(demais!.saldo)} ${demais!.un}.`}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button>
          <button type="button" disabled={indo || nada || !!demais} className={PRIMARIO} onClick={() => void confirmar()}>{indo ? "Liberando…" : formato === "NAO" ? "Liberar" : "Liberar e imprimir"}</button></div>
      </div>
    </Popup>
  );
}

function DividirSaida({ p, item, fechar, feito }: { p: PendentePdv; item: Item; fechar: () => void; feito: (m: string) => void }) {
  const [txt, setTxt] = useState("");
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const q = parseDecimal(txt) || 0, entrega = p.tipo === "ENTREGA";
  const ruim = q <= 0 || q >= item.saldo - 1e-6;
  async function dividir() {
    setIndo(true); setErro("");
    const r = await pedir("/api/pdv/expedicao/dividir", { itemId: item.id, quantidade: q });
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    feito(`${item.descricao} (${p.numero}): ${num(q)} ${item.un} passaram para ${entrega ? "retirada" : "entrega"}.`);
  }
  return (
    <Popup titulo="Dividir saída" descricao={`${p.numero} · ${p.cliente.nome} · ${item.descricao}`} fechar={fechar}>
      <div className="space-y-4">
        <p className="text-sm">Hoje o saldo de <b>{num(item.saldo)} {item.un}</b> está todo como <Tipo entrega={entrega} />. Quanto passa para <Tipo entrega={!entrega} />?</p>
        <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Passa para {entrega ? "retirada" : "entrega"}
          <input inputMode="decimal" autoFocus value={txt} onChange={(e) => setTxt(e.target.value.replace(/[^0-9.,]/g, ""))} className={cn(CAMPO, "h-11 w-32 text-right text-base font-bold")} />{item.un}</label>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-violet-200 bg-violet-50 p-3 dark:border-violet-500/30 dark:bg-violet-500/10"><Tipo entrega /><p className="mt-1 text-xl font-bold tabular-nums">{num(entrega ? Math.max(0, item.saldo - q) : q)} {item.un}</p><p className="text-xs text-muted-foreground">vai para uma carga</p></div>
          <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 dark:border-teal-500/30 dark:bg-teal-500/10"><Tipo entrega={false} /><p className="mt-1 text-xl font-bold tabular-nums">{num(entrega ? q : Math.max(0, item.saldo - q))} {item.un}</p><p className="text-xs text-muted-foreground">o cliente busca</p></div>
        </div>
        <p className="text-sm text-muted-foreground">O pedido e o preço não mudam: o item passa a aparecer em duas linhas, uma para cada saída.</p>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        {q >= item.saldo - 1e-6 && q > 0 && <p className="text-sm text-danger">Para passar tudo, use Mudar saída.</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button><button type="button" disabled={indo || ruim} className={PRIMARIO} onClick={() => void dividir()}>{indo ? "Dividindo…" : "Dividir"}</button></div>
      </div>
    </Popup>
  );
}
