"use client";

// Expedição › Retiradas. Em cima, as minutas que o vendedor liberou e esperam o
// cliente (é o que o estoquista vê no celular; aqui também dá para entregar).
// Embaixo, o saldo a retirar dos pedidos, que só a loja vê.
import { useState } from "react";
import type { FotoPronta } from "@/lib/pdv/foto";
import type { MinutaRetiradaPdv, PendentePdv } from "@/lib/pdv/tipos-expedicao";
import { cn, parseDecimal } from "@/lib/utils";
import LiberarRetirada, { imprimirMinuta } from "../LiberarRetirada";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, Anexos, Doc, mandarFotos, num, quando, TH, type PropsAba } from "./comum";
import MudarSaida from "./MudarSaida";

export default function Retiradas({ p, recarregar, avisar, busca }: PropsAba) {
  const [entregar, setEntregar] = useState<MinutaRetiradaPdv | null>(null);
  const [cancelar, setCancelar] = useState<MinutaRetiradaPdv | null>(null);
  const [liberar, setLiberar] = useState<string | null>(null);
  const [mudar, setMudar] = useState<{ p: PendentePdv; item: PendentePdv["itens"][number] } | null>(null);
  const minutas = p.minutas.filter((m) => acha(busca, m.numero, m.pedido.numero, m.pedido.codigo, m.cliente.nome, ...m.itens.map((i) => i.descricao)));
  const saldo = p.pendentes.filter((x) => x.tipo === "RETIRADA" && acha(busca, x.numero, x.codigo, x.cliente.nome, ...x.itens.map((i) => i.descricao)));
  const dele = (vendedor: string | null) => p.pode.gerente || (p.pode.liberar && vendedor === p.eu);
  const pronto = async (m: string) => { setEntregar(null); setCancelar(null); setLiberar(null); setMudar(null); avisar(m); await recarregar(); };
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="font-bold">Minutas liberadas <span className="font-normal text-muted-foreground">esperando o cliente{p.config.appEstoquista ? "; o estoquista confirma no celular, ou confirme aqui" : ""}</span></h3>
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Minuta</th><th className={TH}>Pedido</th><th className={TH}>Cliente</th><th className={TH}>Documento</th><th className={TH}>Liberada</th><th className={TH}>Sai</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
          <tbody className="divide-y divide-border">
            {minutas.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">{busca ? "Nada encontrado." : "Nenhuma minuta esperando o cliente."}</td></tr>}
            {minutas.map((m) => <tr key={m.id} className="align-top">
              <td className="px-3 py-2 font-bold">{m.numero}</td><td className="whitespace-nowrap px-3 py-2">{m.pedido.numero}<span className="block text-xs text-muted-foreground">{m.pedido.codigo}</span></td><td className="px-3 py-2">{m.cliente.nome}</td><td className="px-3 py-2"><Doc d={m.documento} /></td>
              <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{quando(m.liberadaEm)}<span className="block text-xs">{m.liberadaPor}</span></td>
              <td className="px-3 py-2">{m.itens.map((i) => <span key={i.id} className="block whitespace-nowrap"><b className="font-semibold">{num(i.quantidade)} {i.un}</b> {i.descricao}</span>)}</td>
              <td className="px-3 py-1.5 text-right"><span className="inline-flex flex-wrap justify-end gap-2">
                <button type="button" className={cn(SECUNDARIO, "min-h-10 px-3")} onClick={async () => { const e = await imprimirMinuta({ numero: m.numero, pedidoId: m.pedido.id, itens: m.itens }); if (e) avisar(e); }}>Reimprimir</button>
                {p.pode.liberar && <button type="button" className={cn(SECUNDARIO, "min-h-10 px-3")} onClick={() => setCancelar(m)}>Cancelar</button>}
                {p.pode.expedir && <button type="button" disabled={!m.documento.liberado} title={m.documento.liberado ? undefined : "Emita a NF-e antes"} className={cn(PRIMARIO, "min-h-10")} onClick={() => setEntregar(m)}>Entregar</button>}</span></td></tr>)}
          </tbody></table></div>
      </section>
      <section className="space-y-2">
        <h3 className="font-bold">Saldo a retirar <span className="font-normal text-muted-foreground">o que foi vendido e ainda não foi liberado; o estoquista não vê</span></h3>
        <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Pedido</th><th className={TH}>Cliente</th><th className={TH}>Vendido em</th><th className={TH}>Item</th><th className={cn(TH, "text-right")}>Vendido</th><th className={cn(TH, "text-right")}>Falta liberar</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
          {saldo.length === 0 && <tbody><tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">{busca ? "Nada encontrado." : "Nenhum saldo a retirar."}</td></tr></tbody>}
          {saldo.map((x) => (
            <tbody key={x.pedidoId} className="border-t border-border">{x.itens.map((i, k) => (
              <tr key={i.id}>
                {k === 0 && <><th scope="rowgroup" rowSpan={x.itens.length} className="whitespace-nowrap px-3 py-2 align-top font-bold">{x.numero}<span className="block text-xs font-normal text-muted-foreground">{x.codigo}</span></th>
                  <td rowSpan={x.itens.length} className="px-3 py-2 align-top">{x.cliente.nome}<span className="block text-xs text-muted-foreground">{x.vendedor}</span></td><td rowSpan={x.itens.length} className="whitespace-nowrap px-3 py-2 align-top text-muted-foreground">{quando(x.vendidoEm)}</td></>}
                <td className="px-3 py-2">{i.descricao}{p.pode.expedir && i.saiu === 0 && i.saldo >= i.quantidade - 1e-6 && <button type="button" onClick={() => setMudar({ p: x, item: i })} className="ml-2 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Mudar saída</button>}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{num(i.quantidade)} {i.un}</td><td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{num(i.saldo)} {i.un}</td>
                {k === 0 && <td rowSpan={x.itens.length} className="px-3 py-1.5 text-right align-top">{dele(x.vendedor) ? <button type="button" className={cn(PRIMARIO, "min-h-10")} onClick={() => setLiberar(x.pedidoId)}>Liberar retirada</button> : <span className="text-xs text-muted-foreground">Quem vendeu libera</span>}</td>}
              </tr>))}</tbody>))}
        </table></div>
      </section>
      {entregar && <Entregar m={entregar} fechar={() => setEntregar(null)} feito={pronto} />}
      {liberar && <LiberarRetirada pedidoId={liberar} fechar={() => setLiberar(null)} feito={(m) => void pronto(m)} />}
      {mudar && <MudarSaida {...mudar} fechar={() => setMudar(null)} feito={(m) => void pronto(m)} />}
      {cancelar && <Popup titulo={`Cancelar a ${cancelar.numero}?`} descricao={`${cancelar.cliente.nome}, ${cancelar.pedido.numero}`} fechar={() => setCancelar(null)}>
        <p>O que ela libera volta para o saldo a retirar do pedido e some do celular do estoquista.</p>
        <div className="mt-4 flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={() => setCancelar(null)}>Voltar</button><button type="button" className={cn(PRIMARIO, "bg-red-700 hover:bg-red-800")} onClick={async () => { const r = await pedir<{ numero: string }>("/api/pdv/retiradas/cancelar", { minutaId: cancelar.id }); await pronto(r.ok ? `${r.data.numero} cancelada: voltou para o saldo.` : r.erro); }}>Cancelar minuta</button></div>
      </Popup>}
    </div>
  );
}

function Entregar({ m, fechar, feito }: { m: MinutaRetiradaPdv; fechar: () => void; feito: (msg: string) => Promise<void> }) {
  const [chave] = useState(() => crypto.randomUUID());
  const [qtd, setQtd] = useState<Record<string, string>>(() => Object.fromEntries(m.itens.map((i) => [i.id, num(i.quantidade).replace(/\./g, "")])));
  const [pessoa, setPessoa] = useState("");
  const [placa, setPlaca] = useState("");
  const [fotos, setFotos] = useState<FotoPronta[]>([]);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const ls = m.itens.map((i) => ({ ...i, q: parseDecimal(qtd[i.id] ?? "") || 0 }));
  const demais = ls.find((l) => l.q > l.quantidade + 1e-6), nada = ls.every((l) => l.q <= 0);
  async function confirmar() {
    setIndo(true); setErro("");
    const r = await pedir("/api/pdv/retiradas", { chave, feitoEm: new Date().toISOString(), fotos: fotos.length, minutaId: m.id, pessoa, placa: placa || null, itens: ls.map((l) => ({ id: l.id, quantidade: l.q })) });
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    await feito(`${m.numero}: retirada entregue, estoque baixado.${ls.some((l) => l.q < l.quantidade) ? " O que não saiu voltou para o saldo do pedido." : ""}${await mandarFotos(fotos, chave)}`);
  }
  return (
    <Popup titulo={`Entregar ${m.numero}`} descricao={`${m.cliente.nome} · ${m.pedido.numero} · ${m.documento.rotulo}`} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        <ul className="divide-y divide-border rounded-xl border border-border">{ls.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm"><span className="min-w-0 flex-1 font-semibold">{l.descricao}<span className="block text-xs font-normal text-muted-foreground">Liberado {num(l.quantidade)} {l.un}</span></span>
            <input inputMode="decimal" aria-label={`Saiu de ${l.descricao}`} value={qtd[l.id]} onFocus={(e) => e.target.select()} onChange={(e) => setQtd((q) => ({ ...q, [l.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-11 w-32 text-right text-base font-semibold", l.q > l.quantidade + 1e-6 && "border-red-600")} /><span className="w-8">{l.un}</span></li>))}</ul>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <label className="block space-y-1 text-sm font-semibold">Quem está retirando <span aria-hidden>*</span><input value={pessoa} maxLength={120} onChange={(e) => setPessoa(e.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
          <label className="block space-y-1 text-sm font-semibold">Placa<input value={placa} maxLength={10} onChange={(e) => setPlaca(e.target.value.toUpperCase())} className={cn(CAMPO, "h-11 font-normal uppercase")} /></label>
        </div>
        <Anexos fotos={fotos} mudar={setFotos} rotulo="Minuta assinada" />
        {(erro || demais) && <p role="alert" className="text-sm text-danger">{erro || `${demais!.descricao}: a minuta libera ${num(demais!.quantidade)}.`}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button>
          <button type="button" disabled={indo || nada || !!demais || pessoa.trim().length < 2} className={PRIMARIO} onClick={() => void confirmar()}>{indo ? "Registrando…" : "Entregar e dar baixa"}</button></div>
      </div>
    </Popup>
  );
}
