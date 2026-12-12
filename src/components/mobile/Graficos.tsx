"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBRL } from "@/lib/utils";

// Gráficos do app — barras finas com ponta arredondada, eixo/grade discretos,
// tooltip no toque. Cores fixas por série (1 = azul, 2 = laranja); legenda com
// os totais fica no componente que usa (texto, nunca só cor).
export const COR_SERIE = ["#257de0", "#f47230"] as const;

export type Serie = { chave: string; nome: string };

const compacto = (v: number) =>
  Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`
  : Math.abs(v) >= 1_000 ? `${(v / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) < 10_000 ? 1 : 0 })} mil`
  : String(Math.round(v));

const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function BarrasPorDia({ dados, series, altura = 180 }: {
  dados: ({ data: string } & Record<string, number | string>)[];
  series: Serie[];
  altura?: number;
}) {
  const fina = series.length > 1 ? 7 : 12;
  return (
    <div style={{ height: altura }} className="-ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dados} barGap={2} barCategoryGap="20%" margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="data" tickFormatter={diaMes} tickLine={false} axisLine={false} minTickGap={14}
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
          <YAxis tickFormatter={compacto} tickLine={false} axisLine={false} width={52} interval="preserveStartEnd"
            tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))", opacity: 0.6 }}
            labelFormatter={(l) => diaMes(String(l))}
            formatter={(v, nome) => [formatBRL(Number(v)), String(nome)]}
            contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 13, color: "hsl(var(--popover-foreground))" }}
          />
          {series.map((s, i) => (
            <Bar key={s.chave} dataKey={s.chave} name={s.nome} fill={COR_SERIE[i]} maxBarSize={fina} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Legenda({ itens }: { itens: { nome: string; valor?: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {itens.map((it, i) => (
        <span key={it.nome} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COR_SERIE[i] }} aria-hidden />
          <span className="text-muted-foreground">{it.nome}</span>
          {it.valor && <span className="font-semibold tabular-nums">{it.valor}</span>}
        </span>
      ))}
    </div>
  );
}
