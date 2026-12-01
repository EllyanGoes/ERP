"use client";

// Balanço OFICIAL do contador (Dexion) no fim do mês do filtro: Ativo (1) e
// Passivo + PL (2), com D/C, até o nível escolhido. O Dexion não encerra o
// resultado no PL durante o ano — o resultado acumulado (grupos 3 em diante)
// entra como linha própria, e a diferença que sobrar aparece em destaque.
import { useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import SeloContabil from "@/components/contabilidade/SeloContabil";
import RazaoDexionDialog, { type ContaRazao } from "@/components/contabilidade/RazaoDexionDialog";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { AlertTriangle, Loader2 } from "lucide-react";
import { ErroDexion, MESES, fmtDC, useFiltrosDexion, type ContaDexionDTO } from "@/components/contabilidade/dexion/DexionTelas";

export default function BalancoContadorPage() {
  useTabTitle("Balanço do contador");
  const { empresaId, exercicio, ate, filtros } = useFiltrosDexion();
  const [nivel, setNivel] = usePersistedState<number>("contab:dexion:balanco:nivel", 3);
  const [contas, setContas] = useState<ContaDexionDTO[] | null>(null);
  const [erro, setErro] = useState("");
  const [razao, setRazao] = useState<ContaRazao | null>(null);
  useEffect(() => {
    setContas(null); setErro("");
    fetch(`/api/contabilidade/dexion/balancete?empresaId=${empresaId}&exercicio=${exercicio}&ate=${ate}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErro(j.error ?? "Não foi possível ler o balancete do Dexion."); else setContas(j.data ?? []);
    }).catch(() => setErro("Não foi possível ler o balancete do Dexion."));
  }, [empresaId, exercicio, ate]);

  const dados = useMemo(() => {
    if (!contas) return null;
    const topo = contas.filter((c) => c.nivel === 1);
    const total = (g: string) => topo.filter((c) => c.conta.split(".")[0] === g).reduce((t, c) => t + c.saldoFinal, 0);
    const ativo = total("1");
    const passivo = total("2");
    const resultado = topo.filter((c) => Number(c.conta.split(".")[0]) >= 3).reduce((t, c) => t + c.saldoFinal, 0);
    const linhas = (g: string) => contas.filter((c) => c.conta.split(".")[0] === g && c.nivel <= nivel && Math.abs(c.saldoFinal) >= 0.005);
    return { ativo, passivo, resultado, diferenca: ativo + passivo + resultado, linhasAtivo: linhas("1"), linhasPassivo: linhas("2") };
  }, [contas, nivel]);

  const Lado = ({ titulo, linhas, total, extra }: { titulo: string; linhas: ContaDexionDTO[]; total: number; extra?: React.ReactNode }) => (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div data-linha className="px-4 py-2.5 border-b border-border bg-muted text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</div>
      {linhas.map((c) => (
        <div key={c.conta} data-linha onClick={() => setRazao({ conta: c.conta, descricao: c.descricao })} title="Abrir o razão"
          className={cn("flex items-center justify-between gap-3 px-4 py-1.5 border-b border-border/50 text-sm tabular-nums cursor-pointer hover:bg-info/5", c.sintetica && "font-semibold bg-muted/30")}>
          <span className="min-w-0 truncate" style={{ paddingLeft: (c.nivel - 1) * 14 }}><span className="font-mono text-xs text-muted-foreground mr-2">{c.conta}</span>{c.descricao}</span>
          <span className={cn("shrink-0", c.saldoFinal < 0 && "text-info")}>{fmtDC(c.saldoFinal)}</span>
        </div>
      ))}
      {extra}
      <div data-linha className="flex items-center justify-between px-4 py-2.5 bg-muted text-sm font-bold tabular-nums"><span>Total</span><span>{fmtDC(total)}</span></div>
    </div>
  );

  return (
    <div>
      <PageHeader title="Balanço do contador" badge={<SeloContabil fonte="dexion" />} breadcrumbs={[{ label: "Contabilidade" }, { label: "Contador (Dexion)" }, { label: "Balanço" }]}
        subtitle={`Posição em ${MESES[ate - 1]}/${exercicio} pelo balancete do Dexion`} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {filtros}
          <SelectMenu value={String(nivel)} onChange={(v) => setNivel(Number(v))} className="w-40" options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: n === 6 ? "Todas as contas" : `Até nível ${n}` }))} />
        </div>
        <ErroDexion erro={erro} />
        {!dados ? (!erro && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>) : (
          <>
            {Math.abs(dados.diferenca) >= 0.01 && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>O balanço do Dexion não fecha nesta data: Ativo {fmtDC(dados.ativo)} × Passivo + PL + resultado {fmtDC(dados.passivo + dados.resultado)} (diferença {fmtDC(dados.diferenca)}). Falta encerrar o resultado / lançar o PL na contabilidade do contador.</span>
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <Lado titulo="Ativo" linhas={dados.linhasAtivo} total={dados.ativo} />
              <Lado titulo="Passivo e Patrimônio Líquido" linhas={dados.linhasPassivo} total={dados.passivo + dados.resultado}
                extra={<div data-linha className="flex items-center justify-between gap-3 px-4 py-1.5 border-b border-border/50 text-sm tabular-nums italic text-muted-foreground"><span>Resultado do exercício (grupos 3 em diante, não encerrado)</span><span className={cn(dados.resultado < 0 && "text-info")}>{fmtDC(dados.resultado)}</span></div>} />
            </div>
          </>
        )}
      </div>
      <RazaoDexionDialog empresaId={empresaId} exercicio={exercicio} ate={ate} conta={razao} onFechar={() => setRazao(null)} />
    </div>
  );
}
