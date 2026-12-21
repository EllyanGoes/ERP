"use client";

// Expedição › Retiradas: o que o cliente vem buscar. O estoquista confirma no
// celular; aqui a loja acompanha e também pode confirmar (tudo ou parte).
import { useState } from "react";
import type { FotoPronta } from "@/lib/pdv/foto";
import type { PendentePdv } from "@/lib/pdv/tipos-expedicao";
import { cn, parseDecimal } from "@/lib/utils";
import Popup from "../Popup";
import { pedir } from "../Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "../estilos";
import { acha, Anexos, Doc, imprimirGuia, mandarFotos, num, quando, TH, type PropsAba } from "./comum";
import MudarSaida from "./MudarSaida";

export default function Retiradas({ p, recarregar, avisar, busca }: PropsAba) {
  const [sel, setSel] = useState<PendentePdv | null>(null);
  const [mudar, setMudar] = useState<{ p: PendentePdv; item: PendentePdv["itens"][number] } | null>(null);
  const lista = p.pendentes.filter((x) => x.tipo === "RETIRADA" && acha(busca, x.numero, x.codigo, x.cliente.nome, ...x.vales, ...x.itens.map((i) => i.descricao)));
  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="bg-muted text-xs text-muted-foreground"><tr><th className={TH}>Pedido</th><th className={TH}>Cliente</th><th className={TH}>Documento</th><th className={TH}>Vendido em</th><th className={TH}>Item</th><th className={cn(TH, "text-right")}>Vendido</th><th className={cn(TH, "text-right")}>Falta sair</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
          {lista.length === 0 && <tbody><tr><td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">{busca ? "Nada encontrado." : "Nenhuma retirada esperando."}</td></tr></tbody>}
          {lista.map((x) => (
            <tbody key={x.pedidoId} className="border-t border-border">
              {x.itens.map((i, k) => (
                <tr key={i.id}>
                  {k === 0 && <><th scope="rowgroup" rowSpan={x.itens.length} className="whitespace-nowrap px-3 py-2 align-top font-bold">{x.numero}<span className="block text-xs font-normal text-muted-foreground">{[x.codigo, ...x.vales].filter(Boolean).join(" · ")}</span></th>
                    <td rowSpan={x.itens.length} className="px-3 py-2 align-top">{x.cliente.nome}</td><td rowSpan={x.itens.length} className="px-3 py-2 align-top"><Doc d={x.documento} /></td><td rowSpan={x.itens.length} className="whitespace-nowrap px-3 py-2 align-top text-muted-foreground">{quando(x.vendidoEm)}</td></>}
                  <td className="px-3 py-2">{i.descricao}{p.pode.expedir && i.saiu === 0 && <button type="button" onClick={() => setMudar({ p: x, item: i })} className="ml-2 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Mudar saída</button>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{num(i.quantidade)} {i.un}</td><td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{num(i.saldo)} {i.un}</td>
                  {k === 0 && <td rowSpan={x.itens.length} className="px-3 py-1.5 text-right align-top">{p.pode.expedir && <button type="button" disabled={!x.documento.liberado} title={x.documento.liberado ? undefined : "Emita a NF-e antes"} className={cn(PRIMARIO, "min-h-10")} onClick={() => setSel(x)}>Entregar</button>}</td>}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {sel && <Entregar x={sel} fechar={() => setSel(null)} feito={async (m) => { setSel(null); avisar(m); await recarregar(); }} />}
      {mudar && <MudarSaida {...mudar} fechar={() => setMudar(null)} feito={async (m) => { setMudar(null); avisar(m); await recarregar(); }} />}
    </>
  );
}

function Entregar({ x, fechar, feito }: { x: PendentePdv; fechar: () => void; feito: (m: string) => Promise<void> }) {
  const [chave] = useState(() => crypto.randomUUID());
  const [qtd, setQtd] = useState<Record<string, string>>(() => Object.fromEntries(x.itens.map((i) => [i.id, num(i.saldo).replace(/\./g, "")])));
  const [pessoa, setPessoa] = useState("");
  const [placa, setPlaca] = useState("");
  const [fotos, setFotos] = useState<FotoPronta[]>([]);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  const linhas = x.itens.map((i) => ({ ...i, q: parseDecimal(qtd[i.id] ?? "") || 0 }));
  const demais = linhas.find((l) => l.q > l.saldo + 1e-6), nada = linhas.every((l) => l.q <= 0);
  const guia = () => imprimirGuia(x, linhas.filter((l) => l.q > 0).map((l) => ({ ...l, quantidade: l.q, resta: Math.round((l.saldo - l.q) * 1000) / 1000 })), pessoa, placa);
  async function confirmar() {
    setIndo(true); setErro("");
    const r = await pedir("/api/pdv/retiradas", { chave, feitoEm: new Date().toISOString(), fotos: fotos.length, pedidoId: x.pedidoId, pessoa, placa: placa || null, itens: linhas.filter((l) => l.q > 0).map((l) => ({ id: l.id, quantidade: l.q })) });
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    const aviso = await mandarFotos(fotos, chave);
    await feito(`${x.numero}: retirada registrada, estoque baixado.${linhas.some((l) => l.q < l.saldo) ? " O resto continua esperando." : ""}${aviso}`);
  }
  return (
    <Popup titulo={`Entregar ${x.numero}`} descricao={`${x.cliente.nome} · ${x.documento.rotulo}`} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        <ul className="divide-y divide-border rounded-xl border border-border">{linhas.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm"><span className="min-w-0 flex-1 font-semibold">{l.descricao}<span className="block text-xs font-normal text-muted-foreground">Faltam sair {num(l.saldo)} {l.un}</span></span>
            <input inputMode="decimal" aria-label={`Leva agora de ${l.descricao}`} value={qtd[l.id]} onFocus={(e) => e.target.select()} onChange={(e) => setQtd((q) => ({ ...q, [l.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-11 w-32 text-right text-base font-semibold", l.q > l.saldo + 1e-6 && "border-red-600")} /><span className="w-8">{l.un}</span></li>))}</ul>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <label className="block space-y-1 text-sm font-semibold">Quem está retirando <span aria-hidden>*</span><input value={pessoa} maxLength={120} onChange={(e) => setPessoa(e.target.value)} className={cn(CAMPO, "h-11 font-normal")} /></label>
          <label className="block space-y-1 text-sm font-semibold">Placa<input value={placa} maxLength={10} onChange={(e) => setPlaca(e.target.value.toUpperCase())} className={cn(CAMPO, "h-11 font-normal uppercase")} /></label>
        </div>
        <Anexos fotos={fotos} mudar={setFotos} rotulo="Guia assinada" />
        {(erro || demais) && <p role="alert" className="text-sm text-danger">{erro || `${demais!.descricao}: só faltam sair ${num(demais!.saldo)}.`}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={nada} className={SECUNDARIO} onClick={guia}>Imprimir guia</button><div className="flex-1" /><button type="button" className={SECUNDARIO} onClick={fechar}>Cancelar</button>
          <button type="button" disabled={indo || nada || !!demais || pessoa.trim().length < 2} className={PRIMARIO} onClick={() => void confirmar()}>{indo ? "Registrando…" : "Entregar e dar baixa"}</button></div>
      </div>
    </Popup>
  );
}
