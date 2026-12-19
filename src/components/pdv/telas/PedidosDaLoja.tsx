"use client";

// PDV › Pedidos › Da loja: todos os pedidos, de todos os aparelhos e vendedores.
import { useCallback, useEffect, useState } from "react";
import DatePicker from "@/components/shared/DatePicker";
import SelectMenu from "@/components/shared/SelectMenu";
import { usePersistedState } from "@/lib/use-persisted-state";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { diaSP } from "@/lib/pdv/calculo";
import type { StatusPdv } from "@/lib/pdv/status";
import { cn, formatBRL } from "@/lib/utils";
import { MenuPedido, useAcoesPedido } from "../AcoesPedido";
import { Bolinha, EVENTO_MUDOU, LegendaStatus } from "../DetalhePedidoErp";
import { pedir, Pilula, type CorPilula } from "../Pecas";
import { CAMPO, SECUNDARIO } from "../estilos";

type Linha = { id: string; numero: string; codigo: string | null; em: string; cliente: string; vendedor: string | null; total: number; status: StatusPdv; pagamento: string; entrega: "CANCELADO" | "CAIXA" | "TUDO" | "PARTE" | "NADA"; itensFeitos: number; itensTotal: number };
const ENTREGA: Record<Linha["entrega"], CorPilula> = { CANCELADO: "cinza", CAIXA: "cinza", TUDO: "verde", PARTE: "amarelo", NADA: "azul" };
const rotulo = (l: Linha) => (l.entrega === "CANCELADO" ? "Cancelado" : l.entrega === "CAIXA" ? "Aguarda o caixa" : l.entrega === "TUDO" ? "Tudo entregue" : l.entrega === "PARTE" ? "Entregue em parte" : `0 de ${l.itensTotal} ${l.itensTotal === 1 ? "item" : "itens"}`);
const PERIODOS = [["", "Todas as datas"], ["hoje", "Hoje"], ["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["mes", "Este mês"], ["escolher", "Escolher datas"]] as const;
const SITUACOES = [["", "Todas as situações"], ["CAIXA", "Aguarda o caixa"], ["A_ENTREGAR", "Nada entregue"], ["PARTE", "Entregue em parte"], ["ENTREGUE", "Tudo entregue"], ["CANCELADO", "Cancelado"]] as const;
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Controles no alto, na mesma linha de "Deste aparelho / Da loja". */
export function usePedidosDaLoja(ativa: boolean) {
  const [busca, setBusca] = useState("");
  const [periodo, setPeriodo] = usePersistedState<string>("pdv.loja.periodo", "");
  const [situacao, setSituacao] = usePersistedState<string>("pdv.loja.situacao", "");
  const [datas, setDatas] = useState({ de: diaSP(new Date()), ate: diaSP(new Date()) });
  const [pagina, setPagina] = useState(1);
  const [d, setD] = useState<{ total: number; porPagina: number; pedidos: Linha[] } | null>(null);
  const [erro, setErro] = useState("");
  const carregar = useCallback(async () => {
    const hoje = diaSP(new Date()), atras = (n: number) => diaSP(new Date(Date.now() - n * 86_400_000));
    const [de, ate] = periodo === "hoje" ? [hoje, hoje] : periodo === "7" || periodo === "30" ? [atras(Number(periodo) - 1), hoje] : periodo === "mes" ? [`${hoje.slice(0, 8)}01`, hoje] : periodo === "escolher" ? [datas.de, datas.ate] : ["", ""];
    const r = await pedir<{ total: number; porPagina: number; pedidos: Linha[] }>(`/api/pdv/pedidos/lista?${new URLSearchParams({ q: busca.trim(), situacao, de, ate, pagina: String(pagina) })}`);
    if (r.ok) { setD(r.data); setErro(""); } else setErro(r.semRede ? "A lista da loja precisa de internet. Os pedidos deste aparelho continuam na outra aba." : r.erro);
  }, [busca, periodo, situacao, datas, pagina]);
  useEffect(() => { if (!ativa) return; const t = setTimeout(() => void carregar(), 250); return () => clearTimeout(t); }, [ativa, carregar]);
  useEffect(() => setPagina(1), [busca, periodo, situacao, datas]);
  usePollingVisivel(carregar, 30_000, ativa, false);
  useEffect(() => { const f = () => { if (ativa) void carregar(); }; window.addEventListener(EVENTO_MUDOU, f); return () => window.removeEventListener(EVENTO_MUDOU, f); }, [ativa, carregar]);

  const filtros = (
    <>
      <input type="search" aria-label="Buscar pedido" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nº, cliente ou vendedor" className={cn(CAMPO, "h-11 w-64 text-sm")} />
      <SelectMenu value={periodo} title="Período" onChange={setPeriodo} className="w-44" triggerClassName="h-11 rounded-lg" options={PERIODOS.map(([value, label]) => ({ value, label }))} />
      {periodo === "escolher" && <><DatePicker value={datas.de} onChange={(v) => v && setDatas((x) => ({ de: v, ate: x.ate < v ? v : x.ate }))} allowClear={false} className="w-36" /><DatePicker value={datas.ate} onChange={(v) => v && setDatas((x) => ({ ate: v, de: x.de > v ? v : x.de }))} allowClear={false} className="w-36" /></>}
      <SelectMenu value={situacao} title="Situação" onChange={setSituacao} className="w-48" triggerClassName="h-11 rounded-lg" options={SITUACOES.map(([value, label]) => ({ value, label }))} />
    </>
  );
  return { filtros, tabela: <Tabela d={d} erro={erro} pagina={pagina} irPara={setPagina} /> };
}

function Tabela({ d, erro, pagina, irPara }: { d: { total: number; porPagina: number; pedidos: Linha[] } | null; erro: string; pagina: number; irPara: (p: number) => void }) {
  const a = useAcoesPedido();
  if (erro && !d) return <p role="alert" className="p-6 text-sm text-muted-foreground">{erro}</p>;
  if (!d) return <p className="p-6 text-sm text-muted-foreground">Carregando…</p>;
  const de = (pagina - 1) * d.porPagina + 1, ate = Math.min(d.total, pagina * d.porPagina);
  return (
    <div className="space-y-3 p-4 sm:px-6">
      {erro && <p role="alert" className="text-sm text-amber-800 dark:text-amber-200">{erro}</p>}
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead><tr className="border-b border-border bg-muted text-xs text-muted-foreground">
            {["Status", "Pedido", "Emissão", "Cliente", "Emitido por", "Pagamento", "Entrega"].map((t) => <th key={t} scope="col" className="px-3 py-2 font-semibold">{t}</th>)}<th scope="col" className="px-3 py-2 text-right font-semibold">Total</th><th scope="col" className="px-3 py-2 text-right font-semibold">Ações</th></tr></thead>
          <tbody className="divide-y divide-border">
            {d.pedidos.length === 0 && <tr><td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">Nenhum pedido com esses filtros.</td></tr>}
            {d.pedidos.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2"><Bolinha status={l.status} /></td>
                <th scope="row" className="whitespace-nowrap px-3 py-1.5"><button type="button" onClick={() => a.abrir(l.id)} className="rounded text-left font-bold text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300">{l.codigo ?? l.numero}<span className="block text-xs font-normal text-muted-foreground">{l.numero}</span></button></th>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-muted-foreground">{hora(l.em)}</td><td className="px-3 py-2">{l.cliente}</td><td className="px-3 py-2 text-muted-foreground">{l.vendedor ?? "—"}</td><td className="px-3 py-2">{l.pagamento}</td>
                <td className="px-3 py-2"><button type="button" onClick={() => a.abrir(l.id, "entrega")} className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Pilula cor={ENTREGA[l.entrega]}>{rotulo(l)}</Pilula></button></td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{formatBRL(l.total)}</td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right"><span className="inline-flex gap-2">
                  {l.entrega === "TUDO" ? <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3")} onClick={() => a.devolver(l.id)}>Devolução</button> : l.entrega !== "CANCELADO" && <button type="button" className={cn(SECUNDARIO, "min-h-9 px-3")} onClick={() => a.alterar(l.id)}>Alterar</button>}
                  <MenuPedido id={l.id} rotulo={l.numero} podeCancelar={l.entrega !== "CANCELADO" && l.entrega !== "TUDO"} /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground"><LegendaStatus />
        {d.total > 0 && <span className="flex items-center gap-2">{de} a {ate} de {d.total} pedidos<button type="button" disabled={pagina <= 1} className={cn(SECUNDARIO, "min-h-9")} onClick={() => irPara(pagina - 1)}>Anterior</button><button type="button" disabled={ate >= d.total} className={cn(SECUNDARIO, "min-h-9")} onClick={() => irPara(pagina + 1)}>Próxima</button></span>}</div>
    </div>
  );
}
