"use client";

// Razão de uma conta do Dexion (contador): saldo anterior, cada lançamento
// (data, nº, histórico, contrapartida), débito, crédito e saldo acumulado.
// Período: do início do exercício até o mês do filtro, ou um mês só. Funciona
// também para sintéticas (soma os lançamentos das contas abaixo). Lê os
// lançamentos em cache (12h) pela mesma API do popup da DRE.
import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SelectMenu from "@/components/shared/SelectMenu";
import { cn } from "@/lib/utils";
import { Download, Loader2, Search } from "lucide-react";

type Lanc = {
  lancamento: number; partida: number; data: string; contaDebito: string | null; contaCredito: string | null;
  contaDebitoNome: string | null; contaCreditoNome: string | null; historico: string; valor: number; lado: "D" | "C";
};
export type ContaRazao = { conta: string; descricao: string; saldoInicial?: number; mensal?: number[] };

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const fmt = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSaldo = (v: number) => `${fmt(Math.abs(v))} ${v < 0 ? "C" : v > 0 ? "D" : ""}`.trim();
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

export default function RazaoDexionDialog({ empresaId, exercicio, ate, conta, onFechar, embutido = false }: {
  empresaId: string; exercicio: number; ate: number; conta: ContaRazao | null; onFechar: () => void;
  /** Na tela "Razão do contador": renderiza o conteúdo direto, sem popup. */
  embutido?: boolean;
}) {
  const [lancs, setLancs] = useState<Lanc[] | null>(null);
  const [base, setBase] = useState<{ saldoInicial: number; mensal: number[] } | null>(null);
  const [erro, setErro] = useState("");
  const [mes, setMes] = useState(0); // 0 = acumulado até `ate`
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (!conta) return;
    setLancs(null); setErro(""); setMes(0); setBusca("");
    setBase(conta.saldoInicial != null && conta.mensal ? { saldoInicial: conta.saldoInicial, mensal: conta.mensal } : null);
    const qs = new URLSearchParams({ empresaId, exercicio: String(exercicio), conta: conta.conta, mes: "0" });
    fetch(`/api/contabilidade/dexion/lancamentos?${qs}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error ?? "Não foi possível ler os lançamentos do Dexion."); else setLancs(j.data ?? []);
    }).catch(() => setErro("Não foi possível ler os lançamentos do Dexion."));
    // Saldo inicial / mensal (quem abriu pelo comparativo não tem): do balancete em cache.
    if (conta.saldoInicial == null || !conta.mensal) {
      fetch(`/api/contabilidade/dexion/balancete?empresaId=${empresaId}&exercicio=${exercicio}&ate=12`).then((r) => r.json()).then((j) => {
        const c = (j.data ?? []).find((x: { conta: string }) => x.conta === conta.conta);
        if (c) setBase({ saldoInicial: c.saldoInicial, mensal: c.mensal });
      }).catch(() => {});
    }
  }, [conta, empresaId, exercicio]);

  const ateMes = mes || ate;
  const deMes = mes || 1;
  const saldoAnterior = useMemo(() => !base ? null : base.saldoInicial + base.mensal.slice(0, deMes - 1).reduce((a, b) => a + b, 0), [base, deMes]);

  const linhas = useMemo(() => {
    if (!lancs || !conta) return [];
    const pref = conta.conta;
    const q = busca.trim().toLowerCase();
    let saldo = saldoAnterior ?? 0;
    return lancs
      .filter((l) => { const m = Number(l.data.slice(5, 7)); return m >= deMes && m <= ateMes; })
      .map((l) => {
        // Sintética: um lançamento entre duas contas abaixo dela aparece nos dois lados.
        const deb = l.contaDebito?.startsWith(pref) ? l.valor : 0;
        const cred = l.contaCredito?.startsWith(pref) ? l.valor : 0;
        saldo += deb - cred;
        const contra = deb && !cred ? (l.contaCredito ? `${l.contaCredito} ${l.contaCreditoNome ?? ""}` : "várias contas")
          : cred && !deb ? (l.contaDebito ? `${l.contaDebito} ${l.contaDebitoNome ?? ""}` : "várias contas") : "entre contas do grupo";
        return { ...l, deb, cred, saldo, contra: contra.trim() };
      })
      .filter((l) => !q || `${l.lancamento} ${l.historico} ${l.contra}`.toLowerCase().includes(q));
  }, [lancs, conta, deMes, ateMes, saldoAnterior, busca]);
  const totDeb = linhas.reduce((t, l) => t + l.deb, 0);
  const totCred = linhas.reduce((t, l) => t + l.cred, 0);
  const saldoFinal = (saldoAnterior ?? 0) + totDeb - totCred;

  function exportar() {
    if (!conta) return;
    const ws = XLSX.utils.json_to_sheet([
      { Data: "", Lançamento: "", Histórico: "Saldo anterior", Contrapartida: "", Débito: "", Crédito: "", Saldo: saldoAnterior ?? 0 },
      ...linhas.map((l) => ({ Data: dataBr(l.data), Lançamento: `${l.lancamento}/${l.partida}`, Histórico: l.historico, Contrapartida: l.contra, Débito: l.deb || "", Crédito: l.cred || "", Saldo: +l.saldo.toFixed(2) })),
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Razão");
    XLSX.writeFile(wb, `razao-dexion-${conta.conta}-${exercicio}${mes ? `-${MESES[mes - 1]}` : `-ate-${MESES[ate - 1]}`}.xlsx`);
  }

  const corpo = (
    <>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <SelectMenu value={String(mes)} onChange={(v) => setMes(Number(v))} className="w-48"
            options={[{ value: "0", label: `Jan a ${MESES[ate - 1]} de ${exercicio}` }, ...MESES.slice(0, ate).map((m, i) => ({ value: String(i + 1), label: `${m}/${exercicio}` }))]} />
          <div className="relative w-72">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Histórico, nº ou contrapartida…" className="h-9 w-full pl-8 pr-2 text-sm border border-border rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-info/50" />
          </div>
          <span className="ml-auto text-xs text-muted-foreground">Saldo devedor = D, credor = C</span>
          <Button size="sm" variant="outline" onClick={exportar} disabled={!linhas.length}><Download className="w-3.5 h-3.5 mr-1.5" /> Planilha</Button>
        </div>
        {erro ? <p className="text-sm text-danger">{erro}</p> : !lancs ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto border border-border rounded-lg">
            <table className="w-full text-sm tabular-nums">
              <thead className="bg-muted text-xs text-muted-foreground sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 w-24">Data</th><th className="text-left px-3 py-2 w-24">Lanç.</th><th className="text-left px-3 py-2">Histórico</th>
                  <th className="text-left px-3 py-2">Contrapartida</th><th className="text-right px-3 py-2 w-32">Débito</th><th className="text-right px-3 py-2 w-32">Crédito</th><th className="text-right px-3 py-2 w-36">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr className="bg-muted/30 font-medium">
                  <td className="px-3 py-1.5" colSpan={6}>Saldo anterior {mes ? `(até ${MESES[mes - 2] ?? "início do exercício"})` : "(início do exercício)"}</td>
                  <td className="px-3 py-1.5 text-right">{saldoAnterior == null ? "…" : fmtSaldo(saldoAnterior)}</td>
                </tr>
                {linhas.map((l) => (
                  <tr key={`${l.lancamento}/${l.partida}/${l.deb}/${l.cred}`}>
                    <td className="px-3 py-1 whitespace-nowrap text-muted-foreground">{dataBr(l.data)}</td>
                    <td className="px-3 py-1 font-mono text-xs text-muted-foreground">{l.lancamento}/{l.partida}</td>
                    <td className="px-3 py-1 text-foreground">{l.historico || "—"}</td>
                    <td className="px-3 py-1 text-xs text-muted-foreground max-w-[22rem] truncate" title={l.contra}>{l.contra}</td>
                    <td className="px-3 py-1 text-right">{l.deb ? fmt(l.deb) : ""}</td>
                    <td className="px-3 py-1 text-right">{l.cred ? fmt(l.cred) : ""}</td>
                    <td className={cn("px-3 py-1 text-right", l.saldo < 0 && "text-info")}>{fmtSaldo(l.saldo)}</td>
                  </tr>
                ))}
                {linhas.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">Sem lançamentos no período.</td></tr>}
              </tbody>
              <tfoot className="bg-muted/50 font-semibold sticky bottom-0">
                <tr>
                  <td className="px-3 py-2" colSpan={4}>Totais do período · {linhas.length} lançamento(s)</td>
                  <td className="px-3 py-2 text-right">{fmt(totDeb)}</td>
                  <td className="px-3 py-2 text-right">{fmt(totCred)}</td>
                  <td className={cn("px-3 py-2 text-right", saldoFinal < 0 && "text-info")}>{fmtSaldo(saldoFinal)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
    </>
  );
  if (embutido) return conta ? <div className="flex flex-col gap-3 h-[calc(100vh-260px)] min-h-[24rem]">{corpo}</div> : null;
  return (
    <Dialog open={!!conta} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="sm:max-w-[min(96vw,1300px)] w-[96vw] h-[88vh] max-h-[88vh] flex flex-col gap-3">
        <DialogHeader><DialogTitle>Razão (Dexion) — {conta?.conta} {conta?.descricao}</DialogTitle></DialogHeader>
        {corpo}
      </DialogContent>
    </Dialog>
  );
}
