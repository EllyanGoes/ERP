"use client";

// PDV › Balcão: pedidos do dia. Padrões, aparelhos e instalação ficam no botão
// Configurar.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/shared/PageHeader";
import DatePicker from "@/components/shared/DatePicker";
import ConfigurarBalcao from "@/components/pdv/ConfigurarBalcao";
import Guardado from "@/components/pdv/Guardado";
import { lerPdv } from "@/lib/pdv/leitura";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { temChave } from "@/lib/nav-menu";
import { useSession } from "@/lib/session-context";
import { useTabTitle } from "@/lib/tabs-context";
import { usePollingVisivel } from "@/lib/use-polling-visivel";
import { diaSP, round2 } from "@/lib/pdv/calculo";
import { cn, formatBRL } from "@/lib/utils";
import { Download, Monitor, Search, Settings } from "lucide-react";
import DetalhePedidoErp, { Bolinha, EVENTO_MUDOU, LegendaStatus } from "@/components/pdv/DetalhePedidoErp";
import type { StatusPdv } from "@/lib/pdv/status";

type Situacao = "RECEBIDO" | "A_RECEBER" | "A_PRAZO" | "CONFERIR" | "CANCELADO";
type Pedido = {
  id: string; numero: string; pdvNumero: string | null; hora: string; total: number; cliente: string; forma: string | null;
  emitidoPor: string | null; whatsapp: boolean; entrega: string; situacao: Situacao; aEnviar?: boolean; status?: StatusPdv;
};
const SITUACAO: Record<Situacao, [string, string]> = {
  RECEBIDO: ["Recebido", "bg-success/10 text-success"],
  A_RECEBER: ["A receber no caixa", "bg-info/10 text-info"],
  A_PRAZO: ["A prazo", "bg-info/10 text-info"],
  CONFERIR: ["Conferir no caixa", "bg-warning/10 text-warning"],
  CANCELADO: ["Cancelado", "bg-muted text-muted-foreground"],
};

export default function PedidosDoDia({ noPrograma = false }: { /** dentro do programa do PDV */ noPrograma?: boolean }) {
  useTabTitle("Pedidos do dia");
  const { user, canAccess } = useSession();
  const [dia, setDia] = useState(() => diaSP(new Date()));
  const [d, setD] = useState<{ configurado: boolean; pedidos: Pedido[] } | null>(null);
  const [erro, setErro] = useState("");
  const [guardado, setGuardado] = useState<string | null>(null);
  const [config, setConfig] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const podeConfigurar = !noPrograma && temChave(user, "pdv.configuracao.ver");

  const carregar = useCallback(async () => {
    const r = await lerPdv<{ configurado: boolean; pedidos: Pedido[] }>(`/api/pdv/pedidos?dia=${dia}`);
    if (r.ok) { setD(r.data); setGuardado(r.guardado); setErro(""); } else setErro(r.erro);
  }, [dia]);
  useEffect(() => { setD(null); void carregar(); }, [carregar]);
  usePollingVisivel(carregar, 30_000, true, false);
  useEffect(() => {
    const mudou = () => void carregar();
    window.addEventListener(EVENTO_MUDOU, mudou);
    return () => window.removeEventListener(EVENTO_MUDOU, mudou);
  }, [carregar]);

  const validos = (d?.pedidos ?? []).filter((p) => p.situacao !== "CANCELADO");
  const soma = (xs: Pedido[]) => round2(xs.reduce((s, p) => s + p.total, 0));
  const recebidos = validos.filter((p) => p.situacao === "RECEBIDO");
  const hoje = dia === diaSP(new Date());
  // No programa do PDV: mesmo formato de "Deste aparelho" (busca + data, tabela compacta).
  const [busca, setBusca] = useState("");
  const sa = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const termos = sa(busca).split(/\s+/).filter(Boolean);
  const lista = (d?.pedidos ?? []).filter((p) => { const t = sa([p.numero, p.pdvNumero, p.cliente, p.emitidoPor].filter(Boolean).join(" ")); return termos.every((x) => t.includes(x)); });
  const th = noPrograma ? "px-3 py-2 font-semibold" : "px-4 py-3 font-medium";
  const td = noPrograma ? "px-3 py-2" : "px-4 py-3";

  return (
    <div className={noPrograma ? "w-full space-y-5 p-4 pt-2 sm:p-6 sm:pt-2" : "pb-10"}>
      {noPrograma ? (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <p className="text-muted-foreground">
            {hoje ? "Pedidos de todos os aparelhos da loja hoje." : "Pedidos de todos os aparelhos da loja no dia escolhido."}
            {validos.length > 0 && ` ${validos.length === 1 ? "1 pedido" : `${validos.length} pedidos`} · vendido ${formatBRL(soma(validos))} · recebido ${formatBRL(soma(recebidos))}.`}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <DatePicker value={dia} onChange={(v) => setDia(v || diaSP(new Date()))} className="w-40" />
            <label className="relative">
              <span className="sr-only">Buscar pedido</span>
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off" placeholder="Buscar nº ou cliente"
                className="block h-10 w-72 rounded-lg border border-input bg-background pl-9 pr-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
          </div>
        </div>
      ) : (
      <PageHeader
        title="Pedidos do dia"
        subtitle={hoje ? "O que saiu do balcão hoje. Os pedidos feitos sem internet aparecem quando o aparelho reconecta." : "O que saiu do balcão no dia escolhido."}
        breadcrumbs={[{ label: "PDV" }, { label: "Pedidos do dia" }]}
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <DatePicker value={dia} onChange={(v) => setDia(v || diaSP(new Date()))} className="w-40" />
            {podeConfigurar && <Button variant="outline" onClick={() => setConfig(true)}><Settings className="mr-1 h-4 w-4" />Configurar</Button>}
            {!noPrograma && <Button variant="outline" asChild><a href="/balcao?tela=aparelho" target="_blank" rel="noopener"><Download className="mr-1 h-4 w-4" />Baixar o PDV</a></Button>}
            {!noPrograma && <Button asChild><a href="/balcao" target="_blank" rel="noopener"><Monitor className="mr-1 h-4 w-4" />Vender</a></Button>}
          </div>
        }
      />
      )}
      <div className={noPrograma ? "space-y-5" : "space-y-5 px-8"}>
        <Guardado quando={guardado} />
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {d && !d.configurado && (
          <p role="alert" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-foreground">
            O balcão ainda não vende nesta empresa: faltam a natureza financeira e a condição à vista (ERP › PDV › Configuração do PDV).{" "}
            {podeConfigurar ? <button type="button" className="font-semibold text-info underline" onClick={() => setConfig(true)}>Configurar agora</button> : "Peça ao gerente para configurar."}
          </p>
        )}
        {!d && !erro && <p className="text-muted-foreground">Carregando…</p>}
        {d && d.pedidos.length === 0 && <p className="py-10 text-muted-foreground">Nenhum pedido do balcão {hoje ? "hoje" : "neste dia"}.</p>}
        {d && d.pedidos.length > 0 && (
          <>
            {!noPrograma && <dl className="flex flex-wrap gap-x-10 gap-y-3">
              {([["Pedidos", String(validos.length)], ["Vendido", formatBRL(soma(validos))], ["Recebido", formatBRL(soma(recebidos))], ["Falta receber", formatBRL(round2(soma(validos) - soma(recebidos)))]] as const).map(([r, v]) => (
                <div key={r}><dt className="text-sm text-muted-foreground">{r}</dt><dd className="text-2xl font-bold tabular-nums">{v}</dd></div>
              ))}
            </dl>}
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className={cn("border-b border-border text-left text-muted-foreground", noPrograma && "bg-muted text-xs")}>
                    <th scope="col" className={cn("w-8", th)}><span className="sr-only">Status</span></th>
                    {(noPrograma ? ["Pedido", "Emissão", "Cliente", "Emitido por", "Pagamento", "Entrega"] : ["Hora", "Pedido", "Cliente", "Emitido por", "Pagamento", "Entrega"]).map((t) => <th key={t} scope="col" className={th}>{t}</th>)}
                    <th scope="col" className={cn(th, "text-right")}>Total</th>
                    <th scope="col" className={th}>Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lista.length === 0 && <tr><td colSpan={9} className={cn(td, "text-muted-foreground")}>Nada encontrado para “{busca.trim()}”.</td></tr>}
                  {lista.map((p) => (
                    <tr key={p.id} className={cn(p.situacao === "CANCELADO" && "text-muted-foreground", noPrograma && !p.id.includes(":") && "cursor-pointer hover:bg-muted/40")}
                      onClick={noPrograma && !p.id.includes(":") ? () => setAberto(p.id) : undefined} title={noPrograma && !p.id.includes(":") ? "Ver o pedido" : undefined}>
                      <td className={td}>{p.status && <Bolinha status={p.status} />}</td>
                      {!noPrograma && <td className={cn(td, "tabular-nums")}>{new Date(p.hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</td>}
                      <td className={cn(td, "whitespace-nowrap font-semibold", noPrograma && "font-bold")}>
                        {canAccess("comercial") && !noPrograma ? <Link href={`/pedidos-venda/${p.id}`} className="text-info hover:underline">{p.numero}</Link> : p.numero}
                        <span className={cn("block font-normal text-muted-foreground", noPrograma && "text-xs")}>{p.pdvNumero}{p.whatsapp && ", WhatsApp"}{p.aEnviar && ", falta enviar"}</span>
                      </td>
                      {noPrograma && <td className={cn(td, "whitespace-nowrap tabular-nums text-muted-foreground")}>{new Date(p.hora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</td>}
                      <td className={td}>{p.cliente}</td>
                      <td className={cn(td, noPrograma && "text-muted-foreground")}>{p.emitidoPor}</td>
                      <td className={cn(td, noPrograma && "text-muted-foreground")}>{p.forma ?? "A prazo"}</td>
                      <td className={cn(td, noPrograma && "text-muted-foreground")}>{p.entrega}</td>
                      <td className={cn(td, "whitespace-nowrap text-right font-semibold tabular-nums", p.situacao === "CANCELADO" && "line-through")}>{formatBRL(p.total)}</td>
                      <td className={td}><span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold", SITUACAO[p.situacao][1])}>{SITUACAO[p.situacao][0]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <LegendaStatus />
          </>
        )}
      </div>
      {aberto && <DetalhePedidoErp id={aberto} fechar={() => setAberto(null)} />}
      <Dialog open={config} onOpenChange={setConfig}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Configurar balcão</DialogTitle>
            <DialogDescription>Padrões dos pedidos desta empresa, aparelhos e instalação.</DialogDescription>
          </DialogHeader>
          <ConfigurarBalcao aoSalvar={carregar} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
