"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, TrendingDown, TrendingUp } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { BarrasPorDia } from "@/components/mobile/Graficos";
import { formatBRL, cn } from "@/lib/utils";

// Faturamento do mês no app (leitura). Mesma fonte e critério do relatório do
// desktop (GET /api/comercial/relatorios/faturamento: balcão na conclusão,
// entregas na data da entrega). Compara com o mesmo intervalo do mês anterior.

type Entrada = { id: string; numero: string; data: string; valor: number; clienteId: string; clienteNome: string };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const ultimoDia = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

async function buscar(from: string, to: string): Promise<Entrada[]> {
  const r = await fetch(`/api/comercial/relatorios/faturamento?from=${from}&to=${to}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 403 ? "Você não tem acesso ao comercial." : j.error || "Não foi possível carregar.");
  return j.data;
}

export default function FaturamentoMobile() {
  const hoje = hojeSP();
  const [ano, setAno] = useState(Number(hoje.slice(0, 4)));
  const [mes, setMes] = useState(Number(hoje.slice(5, 7)) - 1);
  const [atual, setAtual] = useState<Entrada[] | null>(null);
  const [anterior, setAnterior] = useState<Entrada[] | null>(null);
  const [erro, setErro] = useState("");

  const ehMesCorrente = ano === Number(hoje.slice(0, 4)) && mes === Number(hoje.slice(5, 7)) - 1;
  const diaFim = ehMesCorrente ? Number(hoje.slice(8, 10)) : ultimoDia(ano, mes);
  // mês anterior: mesmo número de dias (limitado ao tamanho do mês)
  const anoAnt = mes === 0 ? ano - 1 : ano;
  const mesAnt = mes === 0 ? 11 : mes - 1;
  const diaFimAnt = Math.min(diaFim, ultimoDia(anoAnt, mesAnt));

  useEffect(() => {
    let vivo = true;
    setAtual(null); setAnterior(null); setErro("");
    Promise.all([buscar(iso(ano, mes, 1), iso(ano, mes, diaFim)), buscar(iso(anoAnt, mesAnt, 1), iso(anoAnt, mesAnt, diaFimAnt))])
      .then(([a, b]) => { if (vivo) { setAtual(a); setAnterior(b); } })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Sem conexão."));
    return () => { vivo = false; };
  }, [ano, mes, diaFim, anoAnt, mesAnt, diaFimAnt]);

  const resumo = useMemo(() => {
    if (!atual) return null;
    const porDia = new Map<string, number>();
    for (let d = 1; d <= diaFim; d++) porDia.set(iso(ano, mes, d), 0);
    const porCliente = new Map<string, { nome: string; valor: number }>();
    const pedidos = new Set<string>();
    let total = 0;
    for (const e of atual) {
      total += e.valor;
      pedidos.add(e.numero);
      porDia.set(e.data, (porDia.get(e.data) ?? 0) + e.valor);
      const c = porCliente.get(e.clienteId) ?? { nome: e.clienteNome, valor: 0 };
      c.valor += e.valor;
      porCliente.set(e.clienteId, c);
    }
    const totalAnt = (anterior ?? []).reduce((s, e) => s + e.valor, 0);
    const clientes = Array.from(porCliente.values()).sort((a, b) => b.valor - a.valor);
    return {
      total, totalAnt, pedidos: pedidos.size,
      ticket: pedidos.size ? total / pedidos.size : 0,
      dias: Array.from(porDia.entries()).map(([data, valor]) => ({ data, valor: Math.round(valor * 100) / 100 })),
      top: clientes.slice(0, 5), qtdClientes: clientes.length,
    };
  }, [atual, anterior, ano, mes, diaFim]);

  function mover(delta: number) {
    const m = mes + delta;
    setAno(ano + Math.floor(m / 12));
    setMes(((m % 12) + 12) % 12);
  }

  const variacao = resumo && resumo.totalAnt > 0 ? (resumo.total - resumo.totalAnt) / resumo.totalAnt : null;
  const maiorCliente = resumo?.top[0]?.valor ?? 0;

  return (
    <>
      <MobileHeader title="Faturamento" back="/m" />
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between rounded-2xl border border-border bg-card p-1 shadow-sm">
          <button type="button" onClick={() => mover(-1)} aria-label="Mês anterior" className="flex h-11 w-11 items-center justify-center rounded-xl active:bg-muted"><ChevronLeft className="h-5 w-5" /></button>
          <p className="font-semibold capitalize">{MESES[mes]} {ano}</p>
          <button type="button" onClick={() => mover(1)} disabled={ehMesCorrente} aria-label="Próximo mês" className="flex h-11 w-11 items-center justify-center rounded-xl active:bg-muted disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
        </div>

        {!resumo ? (
          <div className="flex justify-center py-16 text-muted-foreground">
            {erro ? <p className="px-6 text-center">{erro}</p> : <Loader2 className="h-6 w-6 animate-spin" />}
          </div>
        ) : (
          <>
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <p className="text-sm text-muted-foreground">Faturado {ehMesCorrente ? `até hoje (dia ${diaFim})` : "no mês"}</p>
              <p className="text-3xl font-semibold tabular-nums">{formatBRL(resumo.total)}</p>
              {variacao !== null ? (
                <p className="mt-1 flex items-center gap-1 text-sm">
                  {variacao >= 0 ? <TrendingUp className="h-4 w-4 text-success" /> : <TrendingDown className="h-4 w-4 text-danger" />}
                  <span className={cn("font-semibold tabular-nums", variacao >= 0 ? "text-success" : "text-danger")}>
                    {variacao >= 0 ? "+" : ""}{(variacao * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
                  </span>
                  <span className="text-muted-foreground">vs. {MESES[mesAnt]} (dias 1–{diaFimAnt}: {formatBRL(resumo.totalAnt)})</span>
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">Sem faturamento em {MESES[mesAnt]} para comparar.</p>
              )}
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-sm">
                <div><p className="text-xs text-muted-foreground">Pedidos</p><p className="font-semibold tabular-nums">{resumo.pedidos}</p></div>
                <div><p className="text-xs text-muted-foreground">Ticket médio</p><p className="font-semibold tabular-nums">{formatBRL(resumo.ticket)}</p></div>
              </div>
            </section>

            <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h2 className="font-semibold">Faturamento por dia</h2>
              <BarrasPorDia dados={resumo.dias} series={[{ chave: "valor", nome: "Faturado" }]} />
            </section>

            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h2 className="font-semibold">Maiores clientes</h2>
              {resumo.top.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">Nenhum faturamento no período.</p>
              ) : (
                <ul className="mt-2 space-y-3">
                  {resumo.top.map((c) => (
                    <li key={c.nome}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate">{c.nome}</span>
                        <span className="font-semibold tabular-nums">{formatBRL(c.valor)}</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-muted">
                        <div className="h-2 rounded-full bg-[#257de0]" style={{ width: `${Math.max(2, (c.valor / maiorCliente) * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {resumo.qtdClientes > 5 && <p className="mt-3 text-xs text-muted-foreground">{resumo.qtdClientes} clientes faturados no período</p>}
            </section>

            <a href="/comercial/relatorios/faturamento" className="block py-2 text-center text-sm text-muted-foreground">Relatório completo na versão completa</a>
          </>
        )}
      </div>
    </>
  );
}
