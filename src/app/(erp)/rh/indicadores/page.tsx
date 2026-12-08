"use client";

// Turnover e motivos de saída (docs/rh-ciclo-vida-prd.md, fase 1).
import { useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import SelectMenu from "@/components/shared/SelectMenu";
import { useTabTitle } from "@/lib/tabs-context";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";

type Dados = {
  serie: { mes: string; admissoes: number; desligamentos: number; voluntarios: number; precoces: number; hcInicio: number; hcFim: number; turnover: number | null }[];
  totais: { headcountAtual: number; admissoes: number; desligamentos: number; voluntarios: number; precoces: number; turnoverMedioMensal: number | null; turnoverPeriodo: number | null };
  qualidade: { ativosSemAdmissao: number; inativosSemDemissao: number };
  setores: { setor: string; headcount: number; desligamentos: number; voluntarios: number; precoces: number }[];
  entrevistas: { total: number; recusas: number; coberturaDesligamentos: number; motivos: { motivo: string; label: string; lado: string; principal: number; secundario: number }[]; notas: { dimensao: string; label: string; media: number | null; respostas: number }[]; voltariaPct: number | null; recomendariaPct: number | null };
};

const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (m: string) => `${MES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const tick = { fontSize: 11, fill: "#94a3b8" };
const pct = (v: number | null) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);

export default function IndicadoresRhPage() {
  useTabTitle("RH — Turnover");
  const [meses, setMeses] = usePersistedState("rh-ind:meses", "12");
  const [tipo, setTipo] = usePersistedState("rh-ind:tipo", "FUNCIONARIO");
  const [d, setD] = useState<Dados | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/rh/indicadores?meses=${meses}&tipo=${tipo}`).then((r) => r.json()).then((j) => { setD(j.data ?? null); setLoading(false); }).catch(() => setLoading(false));
  }, [meses, tipo]);

  const t = d?.totais;
  const maxMotivo = Math.max(1, ...(d?.entrevistas.motivos.map((m) => m.principal + m.secundario) ?? [1]));

  return (
    <div>
      <PageHeader title="Turnover e motivos de saída" subtitle="Rotatividade mensal, saídas voluntárias e precoces, e o que dizem as entrevistas de desligamento"
        breadcrumbs={[{ label: "Gestão de Pessoas" }, { label: "Turnover" }]} />
      <div className="px-8 pb-8 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <SelectMenu value={meses} onChange={setMeses} className="w-44" options={[{ value: "6", label: "Últimos 6 meses" }, { value: "12", label: "Últimos 12 meses" }, { value: "24", label: "Últimos 24 meses" }]} />
          <SelectMenu value={tipo} onChange={setTipo} className="w-52" options={[{ value: "FUNCIONARIO", label: "Só CLT" }, { value: "TODOS", label: "CLT + diaristas/prestadores" }]} />
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </div>

        {d && t && <>
          <div className="flex flex-wrap gap-x-8 gap-y-2 bg-card rounded-xl border border-border px-5 py-3">
            <Kpi l="Headcount atual" v={String(t.headcountAtual)} />
            <Kpi l="Turnover médio mensal" v={pct(t.turnoverMedioMensal)} />
            <Kpi l="Turnover no período" v={pct(t.turnoverPeriodo)} />
            <Kpi l="Admissões" v={String(t.admissoes)} />
            <Kpi l="Desligamentos" v={String(t.desligamentos)} />
            <Kpi l="Voluntários" v={`${t.voluntarios}${t.desligamentos ? ` (${Math.round((t.voluntarios / t.desligamentos) * 100)}%)` : ""}`} />
            <Kpi l="Saída < 90 dias" v={`${t.precoces}${t.desligamentos ? ` (${Math.round((t.precoces / t.desligamentos) * 100)}%)` : ""}`} alerta={t.desligamentos > 0 && t.precoces / t.desligamentos > 0.3} />
          </div>
          {(d.qualidade.ativosSemAdmissao > 0 || d.qualidade.inativosSemDemissao > 0) && (
            <p className="text-xs text-warning">
              Qualidade do cadastro: {d.qualidade.ativosSemAdmissao > 0 && `${d.qualidade.ativosSemAdmissao} ativo(s) sem data de admissão (contados desde sempre)`}
              {d.qualidade.ativosSemAdmissao > 0 && d.qualidade.inativosSemDemissao > 0 && " · "}
              {d.qualidade.inativosSemDemissao > 0 && `${d.qualidade.inativosSemDemissao} inativo(s) sem data de demissão (fora da conta)`}.
            </p>
          )}

          <div className="bg-card rounded-xl border border-border p-4">
            <p className="text-sm font-semibold mb-2">Movimentação e turnover por mês</p>
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={d.serie.map((s) => ({ ...s, label: rotuloMes(s.mes) }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.18} />
                <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} />
                <YAxis yAxisId="q" tick={tick} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                <YAxis yAxisId="p" orientation="right" tick={tick} axisLine={false} tickLine={false} width={40} tickFormatter={(v) => `${v}%`} />
                <Tooltip cursor={{ fill: "#94a3b8", fillOpacity: 0.08 }} formatter={(v, n) => (n === "Turnover" ? [pct(Number(v)), n] : [v, n])} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="q" dataKey="admissoes" name="Admissões" fill="#3b82f6" radius={[3, 3, 0, 0]} maxBarSize={22} />
                <Bar yAxisId="q" dataKey="desligamentos" name="Desligamentos" fill="#d97706" radius={[3, 3, 0, 0]} maxBarSize={22} />
                <Line yAxisId="p" dataKey="turnover" name="Turnover" stroke="#64748b" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="bg-card rounded-xl border border-border overflow-hidden">
              <p className="text-sm font-semibold px-4 pt-3 pb-2">Por setor <span className="text-xs font-normal text-muted-foreground">(saídas no período)</span></p>
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground"><tr>
                  <th className="text-left px-4 py-1.5 font-semibold">Setor</th><th className="text-right px-3 py-1.5 font-semibold">Headcount</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Saídas</th><th className="text-right px-3 py-1.5 font-semibold">Voluntárias</th><th className="text-right px-4 py-1.5 font-semibold">&lt; 90 dias</th>
                </tr></thead>
                <tbody>{d.setores.map((s) => (
                  <tr key={s.setor} className="border-t border-border/60">
                    <td className="px-4 py-1.5">{s.setor}</td><td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{s.headcount}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{s.desligamentos || "—"}</td><td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{s.voluntarios || "—"}</td>
                    <td className={cn("px-4 py-1.5 text-right tabular-nums", s.precoces ? "text-warning" : "text-muted-foreground")}>{s.precoces || "—"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>

            <div className="bg-card rounded-xl border border-border p-4 space-y-4">
              <div>
                <p className="text-sm font-semibold">Motivos de saída <span className="text-xs font-normal text-muted-foreground">
                  ({d.entrevistas.total - d.entrevistas.recusas} entrevista(s) respondida(s){d.entrevistas.recusas ? `, ${d.entrevistas.recusas} recusa(s)` : ""} de {d.entrevistas.coberturaDesligamentos} saída(s))</span></p>
                {d.entrevistas.motivos.length === 0 ? <p className="text-xs text-muted-foreground mt-2">Nenhuma entrevista no período.</p> : (
                  <div className="mt-2 space-y-1.5">{d.entrevistas.motivos.map((m) => (
                    <div key={m.motivo} className="text-xs">
                      <div className="flex justify-between"><span>{m.label}</span><span className="tabular-nums text-muted-foreground">{m.principal} principal · {m.secundario} outro</span></div>
                      <div className="h-1.5 rounded bg-muted flex overflow-hidden mt-0.5">
                        <div className="bg-warning" style={{ width: `${(m.principal / maxMotivo) * 100}%` }} />
                        <div className="bg-warning/40" style={{ width: `${(m.secundario / maxMotivo) * 100}%` }} />
                      </div>
                    </div>
                  ))}</div>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold">Avaliação média (1–5)</p>
                <div className="grid grid-cols-2 gap-x-6 gap-y-1 mt-2 text-xs">{d.entrevistas.notas.map((n) => (
                  <div key={n.dimensao} className="flex justify-between"><span className="text-muted-foreground">{n.label}</span>
                    <span className={cn("tabular-nums font-medium", n.media == null ? "text-muted-foreground/60" : n.media < 3 ? "text-danger" : n.media < 4 ? "text-warning" : "text-success")}>{n.media?.toLocaleString("pt-BR") ?? "—"}</span></div>
                ))}</div>
                <p className="text-xs text-muted-foreground mt-2">Voltaria: <span className="text-foreground">{d.entrevistas.voltariaPct != null ? `${d.entrevistas.voltariaPct}% sim` : "—"}</span> · Recomendaria: <span className="text-foreground">{d.entrevistas.recomendariaPct != null ? `${d.entrevistas.recomendariaPct}% sim` : "—"}</span></p>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">Turnover = ((admissões + desligamentos) ÷ 2) ÷ headcount médio do mês. Fonte: admissões e demissões do histórico (recontratação conta como novo vínculo). Voluntário = pedido do colaborador.</p>
        </>}
      </div>
    </div>
  );
}

function Kpi({ l, v, alerta }: { l: string; v: string; alerta?: boolean }) {
  return <div><p className="text-[11px] text-muted-foreground">{l}</p><p className={cn("text-lg font-bold tabular-nums", alerta && "text-warning")}>{v}</p></div>;
}
