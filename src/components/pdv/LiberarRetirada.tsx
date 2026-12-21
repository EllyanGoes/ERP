"use client";

// Liberar retirada: o vendedor diz quanto o cliente leva agora. Vira a minuta de
// retirada que o estoquista entrega; o resto continua no saldo do pedido.
import { useEffect, useState } from "react";
import { vale } from "@/lib/pdv/vale";
import type { MinutaRetiradaPdv, PendentePdv } from "@/lib/pdv/tipos-expedicao";
import { cn, parseDecimal } from "@/lib/utils";
import { buscarPedidoErp, EVENTO_MUDOU, imprimirTermica } from "./DetalhePedidoErp";
import Popup from "./Popup";
import { pedir } from "./Pecas";
import { CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/** Imprime a minuta (vale) com o QR que o estoquista lê. */
export async function imprimirMinuta(m: { numero: string; pedidoId: string; itens: { pviId: string; quantidade: number }[] }) {
  const r = await buscarPedidoErp(m.pedidoId);
  if (!r.ok) return r.erro;
  const ids = r.pedido.saidas?.map((s) => s.id) ?? [];
  const q = (i: number) => m.itens.filter((x) => x.pviId === ids[i]).reduce((s, x) => s + x.quantidade, 0);
  await imprimirTermica(vale(r.pedido.print, m.numero, (i) => q(i) > 0, q));
  return null;
}

export default function LiberarRetirada({ pedidoId, fechar, feito }: { pedidoId: string; fechar: () => void; feito: (m: string) => void }) {
  const [d, setD] = useState<{ saldo: PendentePdv | null; minutas: MinutaRetiradaPdv[] } | null>(null);
  const [qtd, setQtd] = useState<Record<string, string>>({});
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState("");
  useEffect(() => { void pedir<{ saldo: PendentePdv | null; minutas: MinutaRetiradaPdv[] }>(`/api/pdv/retiradas/liberar?pedidoId=${encodeURIComponent(pedidoId)}`).then((r) => (r.ok ? setD(r.data) : setErro(r.erro))); }, [pedidoId]);
  const itens = d?.saldo?.itens ?? [];
  const ls = itens.map((i) => ({ ...i, q: parseDecimal(qtd[i.id] ?? "") || 0 }));
  const demais = ls.find((l) => l.q > l.saldo + 1e-6), nada = ls.every((l) => l.q <= 0);
  async function liberar() {
    setIndo(true); setErro("");
    const r = await pedir<{ id: string; numero: string }>("/api/pdv/retiradas/liberar", { pedidoId, itens: ls.filter((l) => l.q > 0).map((l) => ({ id: l.id, quantidade: l.q })) });
    if (!r.ok) { setIndo(false); setErro(r.erro); return; }
    const falhou = await imprimirMinuta({ numero: r.data.numero, pedidoId, itens: ls.filter((l) => l.q > 0).map((l) => ({ pviId: l.id, quantidade: l.q })) });
    window.dispatchEvent(new Event(EVENTO_MUDOU));
    feito(`Minuta ${r.data.numero} liberada: já aparece para o estoquista.${falhou ? ` Não imprimiu: ${falhou}` : ""}`);
  }
  const sp = d?.saldo;
  return (
    <Popup titulo={`Liberar retirada${sp ? `, ${sp.numero}` : ""}`} descricao={sp ? `${sp.cliente.nome}. O estoquista só vê o que for liberado aqui.` : undefined} fechar={fechar} largura="max-w-2xl">
      <div className="space-y-4">
        {!d && !erro && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {d && !sp && <p>Nada a liberar: {d.minutas.length ? "o que falta já está liberado." : "o pedido não tem retirada pendente, ou ainda não foi pago."}</p>}
        {d && d.minutas.length > 0 && <p className="rounded-lg bg-muted px-4 py-2 text-sm">Esperando o cliente: {d.minutas.map((m) => `${m.numero} (${m.itens.map((i) => `${num(i.quantidade)} ${i.un} ${i.descricao}`).join(", ")})`).join("; ")}.</p>}
        {sp && <>
          <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-semibold">Produto</th><th className="px-3 py-2 text-right font-semibold">Vendido</th><th className="px-3 py-2 text-right font-semibold">Falta liberar</th><th className="px-3 py-2 text-right font-semibold">Sai agora</th></tr></thead>
            <tbody className="divide-y divide-border">{ls.map((l) => <tr key={l.id}><td className="px-3 py-2 font-semibold">{l.descricao}</td><td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{num(l.quantidade)} {l.un}</td><td className="px-3 py-2 text-right tabular-nums">{num(l.saldo)} {l.un}</td>
              <td className="px-3 py-1 text-right"><input inputMode="decimal" aria-label={`Sai agora de ${l.descricao}`} value={qtd[l.id] ?? ""} placeholder="0" onChange={(e) => setQtd((q) => ({ ...q, [l.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-10 w-28 text-right font-semibold", l.q > l.saldo + 1e-6 && "border-red-600")} /></td></tr>)}</tbody></table></div>
          {(erro || demais) && <p role="alert" className="text-sm text-danger">{erro || `${demais!.descricao}: faltam liberar ${num(demais!.saldo)}.`}</p>}
        </>}
        {!sp && erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={SECUNDARIO} onClick={fechar}>{sp ? "Cancelar" : "Fechar"}</button>
          {sp && <><button type="button" className={SECUNDARIO} onClick={() => setQtd(Object.fromEntries(itens.map((i) => [i.id, String(i.saldo).replace(".", ",")])))}>Tudo</button>
            <button type="button" disabled={indo || nada || !!demais} className={PRIMARIO} onClick={() => void liberar()}>{indo ? "Liberando…" : "Liberar e imprimir minuta"}</button></>}</div>
      </div>
    </Popup>
  );
}
