"use client";

// Expedição › Minutas liberadas: entregas que esperam um caminhão e retiradas que
// esperam o cliente. Marque as entregas que vão juntas e use o painel ao lado para
// criar a carga (ou pôr numa já montada, ou fazer um romaneio para cada minuta). Depois de montada, a carga vai para Cargas.
import { useState } from "react";
import { Printer, Truck } from "lucide-react";
import { usePersistedState } from "@/lib/use-persisted-state";
import HistoricoMinutas from "./HistoricoMinutas";
import type { MinutaPdv } from "@/lib/pdv/tipos-expedicao";
import { cn } from "@/lib/utils";
import { EVENTO_MUDOU } from "../DetalhePedidoErp";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, hojeIso, num, quando, TH, type Painel, type PropsAba } from "./comum";
import { formatoSalvo, guardarFormato, imprimirMinutas, imprimirRomaneioEm, type Formato } from "./impressao";
import { EscolherFormato, emPaletes, Tipo } from "./SaldoPendente";

type Filtro = "TODAS" | "ENTREGA" | "RETIRADA";
const totalUn = (ms: MinutaPdv[]) => ms.reduce((s, m) => s + m.itens.reduce((a, i) => a + i.quantidade, 0), 0);
const itensTxt = (m: MinutaPdv) => m.itens.map((i) => `${num(i.quantidade)} ${i.un} ${i.descricao}`).join(" · ");

export default function Minutas({ p, recarregar, avisar, busca, abrirPedido }: PropsAba & { abrirPedido?: (id: string) => void }) {
  const [visao, setVisao] = usePersistedState<"liberadas" | "historico">("pdv.expedicao.minutas.visao", "liberadas");
  const alternar = (
    <div role="tablist" aria-label="Minutas" className="flex w-fit rounded-lg border border-border bg-card p-0.5">
      {([["liberadas", `Liberadas ${p.liberadas.length}`], ["historico", "Histórico"]] as const).map(([v, r]) => <button key={v} type="button" role="tab" aria-selected={visao === v} onClick={() => setVisao(v)} className={cn("min-h-9 rounded-md px-4 text-sm font-semibold", visao === v ? "bg-blue-100 text-blue-900 dark:bg-blue-500/20 dark:text-blue-100" : "text-muted-foreground hover:bg-muted")}>{r}</button>)}
    </div>
  );
  if (visao === "historico") return <div className="space-y-3">{alternar}<HistoricoMinutas busca={busca} avisar={avisar} abrirPedido={abrirPedido} /></div>;
  return <MinutasLiberadas p={p} recarregar={recarregar} avisar={avisar} busca={busca} topo={alternar} />;
}

function MinutasLiberadas({ p, recarregar, avisar, busca, topo }: PropsAba & { topo: React.ReactNode }) {
  const [filtro, setFiltro] = useState<Filtro>("TODAS");
  const [sel, setSel] = useState<string[]>([]);
  const [criar, setCriar] = useState<"nova" | "separadas" | "montada" | null>(null);
  const [cancelar, setCancelar] = useState(false);
  const todas = p.liberadas;
  const vis = todas.filter((m) => (filtro === "TODAS" || m.tipo === filtro) && acha(busca, m.numero, m.pedido.numero, m.pedido.codigo, m.cliente.nome, m.endereco.bairro, ...m.itens.map((i) => i.descricao)));
  const ents = vis.filter((m) => m.tipo === "ENTREGA");
  const marcadas = todas.filter((m) => sel.includes(m.id));
  const todasMarcadas = ents.length > 0 && ents.every((m) => sel.includes(m.id));
  const pode = p.pode.organizar ?? p.pode.expedir;
  const pronto = async (m: string) => { setCriar(null); setCancelar(false); setSel([]); avisar(m); await recarregar(); window.dispatchEvent(new Event(EVENTO_MUDOU)); };
  const imprimir = async (f: Formato) => {
    guardarFormato(f);
    const falhou = await imprimirMinutas(marcadas.map((m) => ({ numero: m.numero, tipo: m.tipo, pedidoId: m.pedido.id, pedido: m.pedido.numero, codigo: m.pedido.codigo, cliente: m.cliente.nome, endereco: m.tipo === "ENTREGA" ? m.endereco.texto : null, por: m.liberadaPor, itens: m.itens.map((i) => ({ pviId: i.pviId, descricao: i.descricao, un: i.un, quantidade: i.quantidade, extra: emPaletes(i.quantidade, i.unidades) })) })), f);
    if (falhou) avisar(falhou);
  };
  const nE = todas.filter((m) => m.tipo === "ENTREGA").length, nR = todas.length - nE;
  const chip = (f: Filtro, r: string) => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)} className={cn("min-h-9 rounded-full px-3.5 text-sm", filtro === f ? "bg-blue-700 font-semibold text-white" : "border border-border bg-card hover:bg-muted")}>{r}</button>;
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-[999_1_560px] space-y-3">
        {topo}
        <div role="group" aria-label="Filtrar" className="flex flex-wrap gap-2">{chip("TODAS", `Todas ${todas.length}`)}{chip("ENTREGA", `Entregas ${nE}`)}{chip("RETIRADA", `Retiradas ${nR}`)}</div>
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr>
            <th className={cn(TH, "w-10")}>{pode && ents.length > 0 && <input type="checkbox" aria-label="Marcar todas as entregas" checked={todasMarcadas} onChange={() => setSel(todasMarcadas ? sel.filter((id) => !ents.some((m) => m.id === id)) : Array.from(new Set([...sel, ...ents.map((m) => m.id)])))} className="h-5 w-5 accent-blue-700" />}</th>
            <th className={TH}>Minuta</th><th className={TH}>Tipo</th><th className={TH}>Cliente · bairro</th><th className={TH}>Itens</th><th className={TH}>Liberada</th><th className={TH}>Situação</th></tr></thead>
          <tbody className="divide-y divide-border">
            {vis.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">{busca ? "Nada encontrado." : "Nenhuma minuta liberada esperando. Libere pelo Saldo pendente."}</td></tr>}
            {vis.map((m) => {
              const on = sel.includes(m.id), ent = m.tipo === "ENTREGA";
              return (
                <tr key={m.id} className={cn(on && "bg-blue-50 dark:bg-blue-500/10")}>
                  <td className="px-3 py-2">{pode && <input type="checkbox" aria-label={`Marcar ${m.numero}`} checked={on} onChange={() => setSel(on ? sel.filter((x) => x !== m.id) : [...sel, m.id])} className="h-5 w-5 accent-blue-700" />}</td>
                  <th scope="row" className="whitespace-nowrap px-3 py-2 font-semibold">{m.numero}<span className="block text-xs font-normal text-muted-foreground">{m.pedido.numero}</span></th>
                  <td className="px-3 py-2"><Tipo entrega={ent} /></td>
                  <td className="px-3 py-2">{m.cliente.nome}<span className="block text-xs text-muted-foreground">{ent ? [m.endereco.bairro, m.endereco.cidade].filter(Boolean).join(", ") || "sem endereço" : "o cliente busca"}</span></td>
                  <td className="px-3 py-2">{m.itens.map((i) => <span key={i.id} className="block whitespace-nowrap">{num(i.quantidade)} {i.un} {i.descricao}{emPaletes(i.quantidade, i.unidades) && <span className="text-xs text-muted-foreground"> ({emPaletes(i.quantidade, i.unidades)})</span>}</span>)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{quando(m.liberadaEm)}<span className="block text-xs">{m.liberadaPor}</span></td>
                  <td className="px-3 py-2"><span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold", ent ? "bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200" : "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200")}>{ent ? "Sem carga" : "Esperando o cliente"}</span></td>
                </tr>
              );
            })}
          </tbody></table></div>
        <p className="text-sm text-muted-foreground">Marque as minutas e use o painel ao lado. Retirada não entra em carga: o estoquista entrega ao cliente no pátio. Montada, a carga vai para a aba Cargas e para o app do estoquista.</p>
      </div>
      {marcadas.length > 0 && (
        <aside aria-label="Minutas marcadas" className="sticky top-4 flex w-full max-w-xs flex-[1_1_280px] flex-col gap-3 rounded-2xl border border-slate-300 bg-card p-4 shadow-xl dark:border-border">
          <div className="flex items-center justify-between"><b className="text-base font-bold">{marcadas.length === 1 ? "1 minuta marcada" : `${marcadas.length} minutas marcadas`}</b><button type="button" className="min-h-9 text-sm font-semibold text-blue-700 dark:text-blue-300" onClick={() => setSel([])}>Limpar</button></div>
          <ul className="space-y-1.5 text-sm">{marcadas.map((m) => <li key={m.id} className="flex justify-between gap-2 border-b border-border pb-1.5 last:border-0"><span><b className="font-semibold">{m.cliente.nome}</b><span className="block text-xs text-muted-foreground">{m.tipo === "ENTREGA" ? m.endereco.bairro ?? m.numero : "retirada"}</span></span><span className="whitespace-nowrap text-right">{m.itens.map((i) => `${num(i.quantidade)} ${i.un}`).join(" + ")}</span></li>)}</ul>
          <div className="flex justify-between text-sm"><span className="text-muted-foreground">Total</span><b className="font-semibold tabular-nums">{num(totalUn(marcadas))} UN</b></div>
          {marcadas.every((m) => m.tipo === "ENTREGA") ? <>
            <button type="button" className={cn(PRIMARIO, "min-h-12 text-base")} onClick={() => setCriar("nova")}><Truck aria-hidden className="mr-2 h-5 w-5" />Juntar em uma carga</button>
            {marcadas.length > 1 && <button type="button" className={SECUNDARIO} onClick={() => setCriar("separadas")}>Um romaneio para cada minuta</button>}
            <button type="button" className={SECUNDARIO} disabled={!p.cargas.some((c) => c.status === "MONTADA")} onClick={() => setCriar("montada")}>Pôr numa carga já montada</button>
          </> : <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-100">Retirada não entra em carga. Desmarque as retiradas para montar a carga.</p>}
          <button type="button" className="min-h-10 text-sm font-semibold text-red-700 dark:text-red-300" onClick={() => setCancelar(true)}>Cancelar minutas</button>
          <div className="space-y-1.5 border-t border-border pt-3"><p className="text-sm font-semibold">Imprimir {marcadas.length === 1 ? "a minuta" : "as minutas"}</p>
            <div className="grid grid-cols-2 gap-2">{(["A4", "BOBINA"] as const).map((f) => <button key={f} type="button" className={SECUNDARIO} onClick={() => void imprimir(f)}><Printer aria-hidden className="mr-1.5 h-4 w-4" />{f === "A4" ? "A4" : "Bobina 80 mm"}</button>)}</div></div>
        </aside>
      )}
      {criar && <CriarCarga p={p} minutas={marcadas} montada={criar === "montada"} separadas={criar === "separadas"} fechar={() => setCriar(null)} feito={(m) => void pronto(m)} />}
      {cancelar && <Popup titulo={marcadas.length === 1 ? `Cancelar a ${marcadas[0].numero}?` : `Cancelar ${marcadas.length} minutas?`} fechar={() => setCancelar(false)}>
        <p>O que elas liberam volta para o Saldo pendente dos pedidos e some do celular do estoquista.</p>
        <div className="mt-4 flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={() => setCancelar(false)}>Voltar</button>
          <button type="button" className={cn(PRIMARIO, "bg-red-700 hover:bg-red-800")} onClick={async () => { const r = await pedir<{ numeros: string[] }>("/api/pdv/minutas/cancelar", { minutaIds: marcadas.map((m) => m.id) }); await pronto(r.ok ? `${r.data.numeros.join(", ")} cancelada${r.data.numeros.length > 1 ? "s" : ""}: voltou para o saldo.` : r.erro); }}>Cancelar minutas</button></div>
      </Popup>}
    </div>
  );
}

function CriarCarga({ p, minutas, montada, separadas, fechar, feito }: { p: Painel; minutas: MinutaPdv[]; montada: boolean; separadas: boolean; fechar: () => void; feito: (m: string) => void }) {
  const abertas = p.cargas.filter((c) => c.status === "MONTADA");
  const [cargaId, setCargaId] = useState(abertas[0]?.id ?? "");
  const carga = abertas.find((c) => c.id === cargaId);
  const [caminhaoId, setCaminhaoId] = useState(p.caminhoes[0]?.id ?? "");
  const cam = p.caminhoes.find((c) => c.id === caminhaoId);
  const [motoristaId, setMotoristaId] = useState(cam?.motoristaId ?? p.motoristas[0]?.id ?? "");
  const [placa, setPlaca] = useState("");
  const [data, setData] = useState(hojeIso());
  const [ordem, setOrdem] = useState(minutas.map((m) => m.id));
  const [formato, setFormato] = useState<Formato>(formatoSalvo);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const lista = ordem.map((id) => minutas.find((m) => m.id === id)!).filter(Boolean);
  const jaNaCarga = montada && carga ? carga.entregas.reduce((s, e) => s + e.itens.reduce((a, i) => a + i.quantidade, 0), 0) : 0;
  // Separadas: cada minuta é uma viagem, então vale a maior delas.
  const total = separadas ? Math.max(0, ...minutas.map((m) => totalUn([m]))) : totalUn(minutas) + jaNaCarga;
  const capCam = montada ? p.caminhoes.find((c) => c.placa === carga?.placa) : cam;
  const cap = capCam?.capacidadeUn ?? null, pct = cap ? Math.round((total / cap) * 100) : null;
  const mover = (i: number, d: number) => { const n = [...ordem]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; setOrdem(n); };
  async function confirmar() {
    setIndo(true); setErro("");
    const corpo = montada && carga
      ? { cargaId: carga.id, motoristaId: carga.motorista.id, caminhaoId: p.caminhoes.find((c) => c.placa === carga.placa)?.id ?? null, placa: carga.placa, data: carga.data, minutaIds: ordem }
      : { motoristaId, caminhaoId: caminhaoId || null, placa: caminhaoId ? null : placa || null, data, minutaIds: ordem, separadas };
    const r = await pedir<{ cargas: { id: string; numero: string }[] }>("/api/pdv/cargas/minutas", corpo);
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    let falhou: string | null = null;
    if (formato !== "NAO") {
      const cs = await Promise.all(r.data.cargas.map((c) => pedir<import("@/lib/pdv/tipos-expedicao").CargaPdv>(`/api/pdv/cargas/${c.id}`)));
      const lidas = cs.flatMap((c) => (c.ok ? [c.data] : []));
      falhou = lidas.length < cs.length ? "abra a aba Cargas e use o botão Romaneio." : imprimirRomaneioEm(lidas, formato);
    }
    const nums = r.data.cargas.map((c) => c.numero).join(", "), varias = r.data.cargas.length > 1;
    feito(`${nums} ${montada ? "recebeu as entregas" : varias ? "criadas" : "criada"}: já ${varias ? "estão" : "está"} na aba Cargas e no app do estoquista.${falhou ? ` Não imprimiu: ${falhou}` : ""}`);
  }
  return (
    <Popup titulo={montada ? "Pôr numa carga já montada" : separadas ? "Um romaneio para cada minuta" : "Criar carga"} descricao={`${minutas.length} ${minutas.length === 1 ? "entrega" : "entregas"} · ${num(totalUn(minutas))} UN${separadas ? ` · ${minutas.length} romaneios` : ""}`} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        {montada ? (
          <label className="block space-y-1 text-sm font-semibold">Carga<select value={cargaId} onChange={(e) => setCargaId(e.target.value)} className={cn(CAMPO, "h-11 font-normal")}>{abertas.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.placa ?? "sem placa"} · {c.motorista.nome} · {c.entregas.length} paradas</option>)}</select></label>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1 text-sm font-semibold">Caminhão<select value={caminhaoId} onChange={(e) => { setCaminhaoId(e.target.value); const c = p.caminhoes.find((x) => x.id === e.target.value); if (c?.motoristaId) setMotoristaId(c.motoristaId); }} className={cn(CAMPO, "h-11 font-normal")}>
              {p.caminhoes.map((c) => <option key={c.id} value={c.id}>{c.placa}{c.tipo ? ` · ${c.tipo}` : ""}</option>)}<option value="">Outro (digitar placa)</option></select></label>
            {!caminhaoId && <label className="block space-y-1 text-sm font-semibold">Placa<input value={placa} maxLength={10} onChange={(e) => setPlaca(e.target.value.toUpperCase())} className={cn(CAMPO, "h-11 font-normal uppercase")} /></label>}
            <label className="block space-y-1 text-sm font-semibold">Motorista<select value={motoristaId} onChange={(e) => setMotoristaId(e.target.value)} className={cn(CAMPO, "h-11 font-normal")}>{p.motoristas.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>
            <label className="block space-y-1 text-sm font-semibold">Dia da saída<input type="date" value={data} onChange={(e) => setData(e.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
          </div>
        )}
        <div className="space-y-1"><div className="flex justify-between text-sm"><span className="font-semibold">Capacidade do caminhão{separadas ? " (maior minuta)" : ""}</span><span className={cn("text-muted-foreground", pct != null && pct > 100 && "font-semibold text-danger")}>{cap ? `${num(total)} de ${num(cap)} UN · ${pct}%${pct! > 100 ? " · passou do limite" : ""}` : "sem capacidade cadastrada"}</span></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className={cn("h-full", pct != null && pct > 100 ? "bg-red-600" : "bg-green-700")} style={{ width: `${Math.min(100, pct ?? 0)}%` }} /></div></div>
        <div className="space-y-2"><p className="text-sm font-semibold">{separadas ? "Ordem dos romaneios" : "Ordem das paradas"}{montada && carga ? ` (depois das ${carga.entregas.length} que já estão)` : ""}</p>
          <ol className="space-y-1.5">{lista.map((m, i) => <li key={m.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"><b className="w-6 font-bold">{(montada && carga ? carga.entregas.length : 0) + i + 1}</b><span className="flex-1">{m.cliente.nome} <span className="text-muted-foreground">· {separadas ? m.numero : m.endereco.bairro ?? m.numero}</span><span className="block text-xs text-muted-foreground">{itensTxt(m)}</span></span>
            <button type="button" aria-label={`Subir ${m.cliente.nome}`} disabled={i === 0} onClick={() => mover(i, -1)} className={cn(SECUNDARIO, "min-h-9 px-2")}>↑</button><button type="button" aria-label={`Descer ${m.cliente.nome}`} disabled={i === lista.length - 1} onClick={() => mover(i, 1)} className={cn(SECUNDARIO, "min-h-9 px-2")}>↓</button></li>)}</ol></div>
        <EscolherFormato valor={formato} mudar={setFormato} />
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Voltar</button>
          <button type="button" disabled={indo || (montada ? !carga : !motoristaId || (!caminhaoId && placa.trim().length < 5) || !data)} className={PRIMARIO} onClick={() => void confirmar()}>{indo ? "Salvando…" : montada ? "Pôr na carga" : separadas ? (formato === "NAO" ? `Criar ${minutas.length} romaneios` : `Criar e imprimir ${minutas.length} romaneios`) : formato === "NAO" ? "Criar carga" : "Criar carga e imprimir romaneio"}</button></div>
      </div>
    </Popup>
  );
}
