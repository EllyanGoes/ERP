"use client";

// PDV › Devolução de cliente: de qual pedido, o que voltou e o que fazer com o
// valor. Venda não paga abate do que o cliente deve; paga vira crédito, dinheiro
// ou troca por outro material.
import { useCallback, useEffect, useState } from "react";
import SelectMenu from "@/components/shared/SelectMenu";
import { cn, formatBRL, parseDecimal } from "@/lib/utils";
import Popup from "./Popup";
import { pedir } from "./Pecas";
import { BOTAO, CAMPO, PRIMARIO, SECUNDARIO } from "./estilos";

type Achado = { id: string; numero: string; codigo: string | null; data: string; total: number; condicao: string | null; cliente: string };
type Venda = {
  id: string; numero: string; clienteId: string; cliente: string; data: string; total: number; condicao: string | null; documento?: { tipo: string; rotulo: string }; aberto: number; pago: number; clienteDeve: number;
  itens: { id: string; descricao: string; un: string; recebeu: number; unitario: number }[];
};
type Destino = "ABATER" | "CREDITO" | "DINHEIRO" | "TROCA";
const dia = (d: string) => d.split("-").reverse().join("/");
const num = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export default function Devolucao({ pedidoId, fechar, feito }: { pedidoId?: string; fechar: () => void; feito: (msg: string, novoParaCliente?: string) => void }) {
  const [q, setQ] = useState("");
  const [achados, setAchados] = useState<Achado[] | null>(null);
  const [v, setV] = useState<Venda | null>(null);
  const [qtd, setQtd] = useState<Record<string, string>>({});
  const [quebrado, setQuebrado] = useState<Record<string, boolean>>({});
  const [destino, setDestino] = useState<Destino | "">("");
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);

  const abrir = useCallback(async (id: string) => {
    setErro("");
    const r = await pedir<Venda>(`/api/pdv/devolucoes?pedidoId=${encodeURIComponent(id)}`);
    if (!r.ok) { setErro(r.erro); return; }
    setV(r.data); setQtd({}); setQuebrado({}); setDestino("");
    if (r.data.itens.length === 0) setErro("O cliente ainda não recebeu nada deste pedido, ou já devolveu tudo. Para desistir do que não saiu, cancele o pedido.");
  }, []);
  useEffect(() => { if (pedidoId) void abrir(pedidoId); }, [pedidoId, abrir]);
  useEffect(() => {
    if (v || pedidoId) return;
    const t = setTimeout(async () => { const r = await pedir<Achado[]>(`/api/pdv/devolucoes?q=${encodeURIComponent(q.trim())}`); if (r.ok) setAchados(r.data); else setErro(r.erro); }, 250);
    return () => clearTimeout(t);
  }, [q, v, pedidoId]);

  const linhas = (v?.itens ?? []).map((i) => ({ ...i, q: parseDecimal(qtd[i.id] ?? "") || 0 }));
  const voltam = linhas.filter((l) => l.q > 0), demais = linhas.find((l) => l.q > l.recebeu + 1e-6);
  const valor = Math.round(voltam.reduce((s, l) => s + Math.round(l.q * l.unitario * 100) / 100, 0) * 100) / 100;
  const abate = Math.min(valor, v?.aberto ?? 0), sobra = Math.round((valor - abate) * 100) / 100;
  // Em aberto: abate. Paga: crédito, dinheiro ou troca. Em parte: abate e devolve o resto.
  const opcoes: [Destino, string, string][] = !v || valor <= 0 ? [] : sobra <= 0.005
    ? [["ABATER", "Abater do que ele deve", "A venda ainda não foi paga"], ["TROCA", "Trocar por outro material", "Abate e abre um pedido novo"]]
    : abate > 0.005 ? [["DINHEIRO", `Abater ${formatBRL(abate)} e devolver ${formatBRL(sobra)}`, "Parte da venda já foi paga"]]
    : [["CREDITO", "Deixar crédito", "Ele usa na próxima compra"], ["DINHEIRO", "Devolver o dinheiro", "Sai do caixa agora"], ["TROCA", "Trocar por outro material", "Vira crédito e abre um pedido novo"]];
  const escolhido = opcoes.some(([o]) => o === destino) ? destino : opcoes.length === 1 ? opcoes[0][0] : "";

  async function confirmar() {
    if (!v || !escolhido) return;
    setIndo(true); setErro("");
    const r = await pedir<{ numero: string; aviso: string | null }>("/api/pdv/devolucoes", {
      pedidoId: v.id, resolucao: escolhido === "TROCA" ? (sobra > 0.005 ? "CREDITO" : "ABATER") : escolhido, itens: voltam.map((l) => ({ id: l.id, quantidade: l.q, quebrado: !!quebrado[l.id] })),
    });
    setIndo(false);
    if (!r.ok) { setErro(r.erro); return; }
    const doc = v.documento?.tipo === "NFE" ? " Emita a nota de devolução em Fiscal." : "";
    feito(`Devolução ${r.data.numero} registrada: ${formatBRL(valor)}${escolhido === "ABATER" ? " a menos na conta do cliente" : escolhido === "CREDITO" ? " de crédito para o cliente" : " devolvidos"}.${doc}${r.data.aviso ? ` ${r.data.aviso}` : ""}`, escolhido === "TROCA" ? v.clienteId : undefined);
  }

  return (
    <Popup titulo="Devolução de cliente" descricao={v ? `${v.numero} · ${v.cliente} · ${dia(v.data)} · ${formatBRL(v.total)}${v.condicao ? `, ${v.condicao}` : ""}` : "Ache o pedido que o cliente está devolvendo."} fechar={fechar} largura="max-w-5xl">
      {!v && !pedidoId && (
        <div className="space-y-3">
          <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número do pedido ou nome do cliente" className={cn(CAMPO, "h-12")} />
          {achados?.length === 0 && <p className="py-4 text-sm text-muted-foreground">Nenhum pedido entregue com esse número ou cliente.</p>}
          <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto">{achados?.map((p) => (
            <li key={p.id}><button type="button" onClick={() => void abrir(p.id)} className="flex min-h-12 w-full flex-wrap items-center gap-x-4 px-2 text-left text-sm hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="w-32 font-bold">{p.codigo ?? p.numero}<span className="block text-xs font-normal text-muted-foreground">{p.numero}</span></span><span className="flex-1">{p.cliente}</span><span className="text-muted-foreground">{dia(p.data)}</span><span className="w-28 text-right font-semibold tabular-nums">{formatBRL(p.total)}</span></button></li>))}
          </ul>
        </div>
      )}
      {v && (
        <div className="grid gap-5 lg:grid-cols-[1fr_17rem]">
          <div className="space-y-5">
            <section className="space-y-2"><h4 className="font-bold">O que voltou?</h4>
              <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-semibold">Item</th><th className="px-3 py-2 text-right font-semibold">Cliente recebeu</th><th className="px-3 py-2 text-right font-semibold">Está devolvendo</th><th className="px-3 py-2 font-semibold">Material</th></tr></thead>
                <tbody className="divide-y divide-border">{linhas.map((l) => (
                  <tr key={l.id}><td className="px-3 py-2 font-semibold">{l.descricao}</td><td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{num(l.recebeu)} {l.un}</td>
                    <td className="px-3 py-1.5 text-right"><input inputMode="decimal" aria-label={`Devolvendo de ${l.descricao}`} placeholder="0" value={qtd[l.id] ?? ""} onChange={(e) => setQtd((x) => ({ ...x, [l.id]: e.target.value.replace(/[^0-9.,]/g, "") }))} className={cn(CAMPO, "h-10 w-28 text-right font-semibold", l.q > l.recebeu + 1e-6 && "border-red-600")} /></td>
                    <td className="px-3 py-1.5"><SelectMenu value={quebrado[l.id] ? "Q" : "B"} title="Estado do material" disabled={l.q <= 0} triggerClassName="h-10 w-36 rounded-lg" options={[{ value: "B", label: "Bom" }, { value: "Q", label: "Quebrado" }]} onChange={(x) => setQuebrado((y) => ({ ...y, [l.id]: x === "Q" }))} /></td></tr>))}</tbody></table></div>
            </section>
            {opcoes.length > 0 && <section className="space-y-2"><h4 className="font-bold">O que fazer com o valor?</h4>
              <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">{opcoes.map(([o, t, d]) => (
                <button key={o} type="button" role="radio" aria-checked={escolhido === o} onClick={() => setDestino(o)} className={cn(BOTAO, "min-h-16 flex-col items-start border-2 py-2 text-left", escolhido === o ? "border-blue-700 bg-blue-50 dark:bg-blue-500/10" : "border-border bg-card hover:bg-muted")}><span>{t}</span><span className="text-xs font-normal text-muted-foreground">{d}</span></button>))}</div></section>}
          </div>
          <aside className="h-fit space-y-3 rounded-xl bg-muted p-4 text-sm">
            <p><span className="block text-muted-foreground">Valor devolvido</span><span className="text-2xl font-bold tabular-nums">{formatBRL(valor)}</span></p>
            <p><span className="block text-muted-foreground">Estoque</span><span className="font-semibold">{voltam.length ? voltam.map((l) => (quebrado[l.id] ? `${num(l.q)} ${l.un} de ${l.descricao} são perda` : `Entram ${num(l.q)} ${l.un} de ${l.descricao}`)).join("; ") : "—"}</span></p>
            <p><span className="block text-muted-foreground">O cliente deve</span><span className="font-semibold tabular-nums">{formatBRL(v.clienteDeve)}{abate > 0.005 ? `, passa a ${formatBRL(v.clienteDeve - abate)}` : ""}</span></p>
            <p><span className="block text-muted-foreground">Documento</span><span className="font-semibold">{v.documento?.tipo === "NFE" ? "Nota de devolução, emitida no Fiscal" : "Recibo de devolução (controle interno)"}</span></p>
            {demais && <p className="text-danger">{demais.descricao}: o cliente recebeu {num(demais.recebeu)}.</p>}
            <button type="button" disabled={indo || !escolhido || !!demais} onClick={() => void confirmar()} className={cn(PRIMARIO, "w-full")}>{indo ? "Registrando…" : "Confirmar devolução"}</button>
            <button type="button" onClick={() => (pedidoId ? fechar() : (setV(null), setErro("")))} className={cn(SECUNDARIO, "w-full")}>{pedidoId ? "Cancelar" : "Escolher outro pedido"}</button>
          </aside>
        </div>
      )}
      {erro && <p role="alert" className="mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">{erro}</p>}
    </Popup>
  );
}
