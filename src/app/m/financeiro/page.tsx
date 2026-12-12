"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ChevronDown, Landmark, Loader2, RefreshCw } from "lucide-react";
import MobileHeader from "@/components/mobile/MobileHeader";
import { BarrasPorDia, Legenda } from "@/components/mobile/Graficos";
import { formatBRL, cn } from "@/lib/utils";

// Painel financeiro do app (leitura): saldo das contas, a receber / a pagar em
// aberto por faixa de vencimento, previsão dos próximos 14 dias e o que está
// atrasado ou vence hoje. Fonte: GET /api/financeiro/resumo.

type Item = { id: string; numero: string; descricao: string; parceiro: string | null; vencimento: string; valor: number; atrasoDias: number };
type Lado = { vencido: number; qtdVencido: number; hoje: number; qtdHoje: number; ate7: number; ate30: number; urgentes: Item[]; qtdUrgentes: number };
type Resumo = {
  hoje: string; saldoTotal: number;
  contas: { id: string; nome: string; tipo: string; saldo: number }[];
  receber: Lado; pagar: Lado;
  projecao: { data: string; entradas: number; saidas: number }[];
};

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export default function FinanceiroMobile() {
  const [r, setR] = useState<Resumo | null>(null);
  const [erro, setErro] = useState("");
  const [verContas, setVerContas] = useState(false);
  const [aba, setAba] = useState<"receber" | "pagar">("pagar");
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    try {
      const res = await fetch("/api/financeiro/resumo");
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErro(res.status === 403 ? "Você não tem acesso ao financeiro." : j.error || "Não foi possível carregar."); return; }
      setR(j.data);
    } catch {
      setErro("Sem conexão.");
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const totE = r?.projecao.reduce((s, d) => s + d.entradas, 0) ?? 0;
  const totS = r?.projecao.reduce((s, d) => s + d.saidas, 0) ?? 0;
  const lado = r ? r[aba] : null;

  return (
    <>
      <MobileHeader title="Financeiro" back="/m"
        actions={<button type="button" onClick={carregar} aria-label="Atualizar" className="flex h-10 w-10 items-center justify-center rounded-full active:bg-muted">
          <RefreshCw className={cn("h-5 w-5", carregando && "animate-spin")} />
        </button>} />
      {!r ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          {erro ? <p className="px-6 text-center">{erro}</p> : <Loader2 className="h-6 w-6 animate-spin" />}
        </div>
      ) : (
        <div className="space-y-4 p-4">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <button type="button" onClick={() => setVerContas(!verContas)} className="flex w-full items-start gap-3 text-left" aria-expanded={verContas}>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Landmark className="h-5 w-5" /></span>
              <span className="flex-1">
                <span className="block text-sm text-muted-foreground">Saldo em contas</span>
                <span className={cn("block text-2xl font-semibold tabular-nums", r.saldoTotal < 0 && "text-danger")}>{formatBRL(r.saldoTotal)}</span>
                <span className="block text-xs text-muted-foreground">{r.contas.length} {r.contas.length === 1 ? "conta" : "contas"}</span>
              </span>
              <ChevronDown className={cn("mt-2 h-5 w-5 text-muted-foreground transition-transform", verContas && "rotate-180")} />
            </button>
            {verContas && (
              <ul className="mt-3 divide-y divide-border border-t border-border">
                {r.contas.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="truncate">{c.nome}</span>
                    <span className={cn("font-medium tabular-nums", c.saldo < 0 && "text-danger")}>{formatBRL(c.saldo)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid grid-cols-2 gap-3">
            <CardLado titulo="A receber" icone={<ArrowDownLeft className="h-4 w-4 text-[#257de0]" />} l={r.receber} />
            <CardLado titulo="A pagar" icone={<ArrowUpRight className="h-4 w-4 text-[#f47230]" />} l={r.pagar} />
          </div>

          <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div>
              <h2 className="font-semibold">Previsto para os próximos 14 dias</h2>
              <p className="text-xs text-muted-foreground">Títulos em aberto por vencimento, a partir de hoje</p>
            </div>
            <Legenda itens={[{ nome: "Entradas", valor: formatBRL(totE) }, { nome: "Saídas", valor: formatBRL(totS) }]} />
            <BarrasPorDia dados={r.projecao} series={[{ chave: "entradas", nome: "Entradas" }, { chave: "saidas", nome: "Saídas" }]} />
            <p className="text-sm">
              Diferença no período: <span className={cn("font-semibold tabular-nums", totE - totS < 0 && "text-danger")}>{formatBRL(totE - totS)}</span>
            </p>
          </section>

          <section className="rounded-2xl border border-border bg-card shadow-sm">
            <div className="p-4 pb-2">
              <h2 className="font-semibold">Atrasados e vencendo hoje</h2>
            </div>
            <div className="mx-4 grid grid-cols-2 rounded-xl bg-muted p-1">
              {(["pagar", "receber"] as const).map((k) => (
                <button key={k} type="button" onClick={() => setAba(k)} aria-pressed={aba === k}
                  className={cn("h-9 rounded-lg text-sm font-medium", aba === k ? "bg-card shadow-sm" : "text-muted-foreground")}>
                  {k === "pagar" ? "A pagar" : "A receber"} ({r[k].qtdUrgentes})
                </button>
              ))}
            </div>
            {lado && lado.urgentes.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">Nada atrasado nem vencendo hoje.</p>
            ) : (
              <ul className="divide-y divide-border">
                {lado?.urgentes.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{t.parceiro ?? t.descricao}</p>
                      <p className="truncate text-xs text-muted-foreground">{t.numero} · {t.descricao}</p>
                      <p className={cn("text-xs", t.atrasoDias > 0 ? "text-danger" : "text-warning")}>
                        {t.atrasoDias > 0 ? `${t.atrasoDias} ${t.atrasoDias === 1 ? "dia" : "dias"} de atraso · venceu ${dm(t.vencimento)}` : "Vence hoje"}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums">{formatBRL(t.valor)}</span>
                  </li>
                ))}
                {lado && lado.qtdUrgentes > lado.urgentes.length && (
                  <li className="px-4 py-3 text-center text-xs text-muted-foreground">Mostrando os {lado.urgentes.length} maiores de {lado.qtdUrgentes}</li>
                )}
              </ul>
            )}
            <a href={aba === "pagar" ? "/contas-pagar" : "/contas-receber"} className="block border-t border-border py-3 text-center text-sm text-primary">
              Abrir {aba === "pagar" ? "contas a pagar" : "contas a receber"} na versão completa
            </a>
          </section>
        </div>
      )}
    </>
  );
}

function CardLado({ titulo, icone, l }: { titulo: string; icone: React.ReactNode; l: Lado }) {
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-3 shadow-sm">
      <p className="flex items-center gap-1.5 text-sm font-semibold">{icone}{titulo}</p>
      <dl className="space-y-1.5 text-sm">
        <div>
          <dt className="flex items-center gap-1 text-xs text-muted-foreground">
            {l.qtdVencido > 0 && <AlertTriangle className="h-3.5 w-3.5 text-danger" />} Vencido{l.qtdVencido > 0 ? ` (${l.qtdVencido})` : ""}
          </dt>
          <dd className={cn("font-semibold tabular-nums", l.vencido > 0 && "text-danger")}>{formatBRL(l.vencido)}</dd>
        </div>
        <div><dt className="text-xs text-muted-foreground">Hoje{l.qtdHoje > 0 ? ` (${l.qtdHoje})` : ""}</dt><dd className="font-semibold tabular-nums">{formatBRL(l.hoje)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Próx. 7 dias</dt><dd className="tabular-nums">{formatBRL(l.ate7)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Próx. 30 dias</dt><dd className="tabular-nums">{formatBRL(l.ate30)}</dd></div>
      </dl>
    </section>
  );
}
