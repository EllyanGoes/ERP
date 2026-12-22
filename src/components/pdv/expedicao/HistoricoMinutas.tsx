"use client";

// Expedição › Minutas › Histórico: o que já saiu do pátio (entregues e retiradas),
// o que está na rua e o que foi cancelado, com quem confirmou e quando.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import type { MinutaHistoricoPdv } from "@/lib/pdv/tipos-expedicao";
import { cn } from "@/lib/utils";
import SelectMenu from "@/components/shared/SelectMenu";
import FotosMini from "../FotosMini";
import { pedir } from "../Pecas";
import { SECUNDARIO } from "../estilos";
import { acha, num, quando, TH } from "./comum";
import { formatoSalvo, imprimirMinutas } from "./impressao";
import { emPaletes, Tipo } from "./SaldoPendente";

type Sit = "TODAS" | MinutaHistoricoPdv["status"];
type TipoF = "TODOS" | "ENTREGA" | "RETIRADA";
const SIT: Record<MinutaHistoricoPdv["status"], { r: string; c: string }> = {
  CONCLUIDA: { r: "Concluída", c: "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200" },
  NA_RUA: { r: "Na rua", c: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200" },
  CANCELADA: { r: "Cancelada", c: "bg-slate-100 text-slate-600 line-through dark:bg-slate-500/20 dark:text-slate-300" },
};

export default function HistoricoMinutas({ busca, avisar, abrirPedido }: { busca: string; avisar: (m: string) => void; abrirPedido?: (id: string) => void }) {
  const [dias, setDias] = useState("7");
  const [sit, setSit] = useState<Sit>("CONCLUIDA");
  const [tipo, setTipo] = useState<TipoF>("TODOS");
  const [lista, setLista] = useState<MinutaHistoricoPdv[] | null>(null);
  const [erro, setErro] = useState("");
  const carregar = useCallback(async () => {
    const r = await pedir<MinutaHistoricoPdv[]>(`/api/pdv/expedicao/historico?dias=${dias}`);
    if (r.ok) { setLista(r.data); setErro(""); } else setErro(r.erro);
  }, [dias]);
  useEffect(() => { setLista(null); void carregar(); }, [carregar]);
  const daBusca = useMemo(() => (lista ?? []).filter((m) => acha(busca, m.numero, m.pedido.numero, m.pedido.codigo, m.cliente.nome, m.endereco.bairro, m.endereco.cidade, m.carga?.numero, m.carga?.motorista, m.recebeu, m.placa, ...m.itens.map((i) => i.descricao))), [lista, busca]);
  const vis = daBusca.filter((m) => (sit === "TODAS" || m.status === sit) && (tipo === "TODOS" || m.tipo === tipo));
  const conta = (s: MinutaHistoricoPdv["status"]) => daBusca.filter((m) => m.status === s && (tipo === "TODOS" || m.tipo === tipo)).length;
  const chip = (ativo: boolean, r: string, f: () => void) => <button key={r} type="button" aria-pressed={ativo} onClick={f} className={cn("min-h-9 rounded-full px-3.5 text-sm", ativo ? "bg-blue-700 font-semibold text-white" : "border border-border bg-card hover:bg-muted")}>{r}</button>;
  async function imprimir(m: MinutaHistoricoPdv) {
    const f = formatoSalvo();
    const falhou = await imprimirMinutas([{ numero: m.numero, tipo: m.tipo, pedidoId: m.pedido.id, pedido: m.pedido.numero, codigo: m.pedido.codigo, cliente: m.cliente.nome, endereco: m.tipo === "ENTREGA" ? m.endereco.texto : null, por: m.liberadaPor, itens: m.itens.map((i) => ({ pviId: i.pviId, descricao: i.descricao, un: i.un, quantidade: i.quantidade, extra: emPaletes(i.quantidade, i.unidades) })) }], f === "NAO" ? "A4" : f);
    if (falhou) avisar(falhou);
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Situação" className="flex flex-wrap gap-2">{chip(sit === "CONCLUIDA", `Concluídas ${conta("CONCLUIDA")}`, () => setSit("CONCLUIDA"))}{chip(sit === "NA_RUA", `Na rua ${conta("NA_RUA")}`, () => setSit("NA_RUA"))}{chip(sit === "CANCELADA", `Canceladas ${conta("CANCELADA")}`, () => setSit("CANCELADA"))}{chip(sit === "TODAS", "Todas", () => setSit("TODAS"))}</div>
        <span aria-hidden className="mx-1 h-6 w-px bg-border" />
        <div role="group" aria-label="Tipo" className="flex flex-wrap gap-2">{chip(tipo === "TODOS", "Entregas e retiradas", () => setTipo("TODOS"))}{chip(tipo === "ENTREGA", "Entregas", () => setTipo("ENTREGA"))}{chip(tipo === "RETIRADA", "Retiradas", () => setTipo("RETIRADA"))}</div>
        <div className="flex-1" />
        <SelectMenu value={dias} title="Período" className="w-44" triggerClassName="h-10 rounded-lg" onChange={setDias} options={[{ value: "1", label: "Hoje e ontem" }, { value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" }]} />
      </div>
      {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
      <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full min-w-[1180px] text-left text-sm">
        <thead className="bg-muted text-xs text-muted-foreground"><tr>
          <th className={TH}>Minuta</th><th className={TH}>Tipo</th><th className={TH}>Cliente · bairro</th><th className={TH}>Itens</th><th className={TH}>Liberada</th><th className={TH}>Saiu / concluída</th><th className={TH}>Fotos</th><th className={TH}>Situação</th><th className={cn(TH, "text-right")}>Ação</th></tr></thead>
        <tbody className="divide-y divide-border">
          {!lista && !erro && <tr><td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">Carregando…</td></tr>}
          {lista && vis.length === 0 && <tr><td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">{busca ? "Nada encontrado." : "Nenhuma minuta nesta situação no período."}</td></tr>}
          {vis.map((m) => {
            const ent = m.tipo === "ENTREGA", s = SIT[m.status];
            return (
              <tr key={m.id} className={cn("align-top", m.status === "CANCELADA" && "text-muted-foreground")}>
                <th scope="row" className="whitespace-nowrap px-3 py-2 font-semibold">{m.numero}<span className="block text-xs font-normal text-muted-foreground">{abrirPedido ? <button type="button" className="text-blue-700 hover:underline dark:text-blue-300" onClick={() => abrirPedido(m.pedido.id)}>{m.pedido.numero}</button> : m.pedido.numero}</span></th>
                <td className="px-3 py-2"><Tipo entrega={ent} /></td>
                <td className="px-3 py-2">{m.cliente.nome}<span className="block text-xs text-muted-foreground">{ent ? [m.endereco.bairro, m.endereco.cidade].filter(Boolean).join(", ") || "sem endereço" : "o cliente buscou"}</span></td>
                <td className="px-3 py-2">{m.itens.map((i) => <span key={i.id} className="block whitespace-nowrap">{num(i.quantidade)} {i.un} {i.descricao}{emPaletes(i.quantidade, i.unidades) && <span className="text-xs text-muted-foreground"> ({emPaletes(i.quantidade, i.unidades)})</span>}</span>)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{quando(m.liberadaEm)}<span className="block text-xs">{m.liberadaPor}</span></td>
                <td className="px-3 py-2">{m.concluidaEm ? <span className="whitespace-nowrap">{quando(m.concluidaEm)}</span> : "—"}
                  <span className="block text-xs text-muted-foreground">{[m.carga && `${m.carga.numero} · ${m.carga.motorista}`, m.recebeu && `${ent ? "recebeu" : "retirou"}: ${m.recebeu}`, m.placa, m.concluidaPor && `por ${m.concluidaPor}`].filter(Boolean).join(" · ")}</span>
                  {m.observacao && <span className="block text-xs italic text-muted-foreground">“{m.observacao}”</span>}</td>
                <td className="px-3 py-2"><FotosMini fotos={m.fotos ?? []} /></td>
                <td className="px-3 py-2"><span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold", s.c)}>{s.r}</span></td>
                <td className="px-3 py-1.5 text-right">{m.status !== "CANCELADA" && <button type="button" aria-label={`Reimprimir ${m.numero}`} className={cn(SECUNDARIO, "min-h-10 px-3")} onClick={() => void imprimir(m)}><Printer aria-hidden className="h-4 w-4" /></button>}</td>
              </tr>
            );
          })}
        </tbody></table></div>
      {lista && lista.length >= 600 && <p className="text-xs text-muted-foreground">Mostrando as 600 mais recentes. Diminua o período ou use a busca.</p>}
    </div>
  );
}
