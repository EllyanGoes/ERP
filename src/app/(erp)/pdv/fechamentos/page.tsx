"use client";

// PDV › Fechamentos: caixas abertos e fechados das lojas do usuário.
import { Fragment, useEffect, useState } from "react";
import PageHeader from "@/components/shared/PageHeader";
import { useTabTitle } from "@/lib/tabs-context";
import { cn, formatBRL } from "@/lib/utils";

type Caixa = {
  id: string; loja: string; aparelho: string; conta: string; operador: string; abertoEm: string; inicial: number;
  fechadoEm: string | null; fechadoPor: string | null; suprimentos: number; sangrias: number; recebido: number | null;
  esperado: number | null; contado: number | null; diferenca: number | null; formas: { forma: string; valor: number }[];
  observacao: string | null; dinheiroErp: number; confere: boolean;
  movimentos: { id: string; tipo: string; valor: number; motivo: string; conta: string | null; operador: string; feitoEm: string; pendencia: string | null }[];
};
const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function FechamentosPage() {
  useTabTitle("Fechamentos");
  const [caixas, setCaixas] = useState<Caixa[] | null>(null);
  const [erro, setErro] = useState("");
  const [loja, setLoja] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/pdv/turnos").then(async (r) => {
      const j = await r.json().catch(() => null);
      if (r.ok) setCaixas(j.data); else setErro(j?.error ?? "Não foi possível carregar os caixas.");
    }).catch(() => setErro("Sem conexão. Recarregue a página."));
  }, []);

  const lojas = Array.from(new Set((caixas ?? []).map((c) => c.loja))).sort();
  const lista = (caixas ?? []).filter((c) => !loja || c.loja === loja);
  const multi = lojas.length > 1;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Fechamentos" subtitle="Caixas do PDV: quanto havia, quanto entrou e se o dinheiro bateu."
        breadcrumbs={[{ label: "PDV" }, { label: "Fechamentos" }]}
        action={multi && (
          <select aria-label="Loja" value={loja} onChange={(e) => setLoja(e.target.value)} className="h-10 rounded-lg border border-border bg-card px-3 text-sm">
            <option value="">Todas as lojas</option>
            {lojas.map((l) => <option key={l}>{l}</option>)}
          </select>
        )} />
      <div className="min-h-0 flex-1 overflow-auto px-8 pb-8">
        {erro && <p role="alert" className="rounded-lg bg-danger/10 px-4 py-3 text-sm text-danger">{erro}</p>}
        {!erro && !caixas && <p className="text-muted-foreground">Carregando…</p>}
        {caixas && lista.length === 0 && <p className="py-10 text-muted-foreground">Nenhum caixa aberto ainda. O operador abre em PDV, Caixa, ou no Balcão.</p>}
        {lista.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  {multi && <th scope="col" className="px-4 py-3 font-medium">Loja</th>}
                  {["Caixa", "Aberto", "Fechado"].map((t) => <th key={t} scope="col" className="px-4 py-3 font-medium">{t}</th>)}
                  {["Esperado", "Contado", "Diferença"].map((t) => <th key={t} scope="col" className="px-4 py-3 text-right font-medium">{t}</th>)}
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Detalhes</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lista.map((c) => {
                  const alerta = !c.confere || c.movimentos.some((m) => m.pendencia);
                  return (
                    <Fragment key={c.id}>
                      <tr>
                        {multi && <td className="px-4 py-3">{c.loja}</td>}
                        <td className="px-4 py-3 font-medium">{c.aparelho}</td>
                        <td className="px-4 py-3">{hora(c.abertoEm)}<span className="block text-muted-foreground">{c.operador}</span></td>
                        <td className="px-4 py-3">{c.fechadoEm ? <>{hora(c.fechadoEm)}<span className="block text-muted-foreground">{c.fechadoPor}</span></> : <span className="font-semibold text-info">Aberto</span>}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{c.esperado == null ? "" : formatBRL(c.esperado)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{c.contado == null ? "" : formatBRL(c.contado)}</td>
                        <td className={cn("px-4 py-3 text-right font-semibold tabular-nums", c.diferenca ? "text-danger" : "text-success")}>
                          {c.diferenca == null ? "" : c.diferenca === 0 ? "Bateu" : `${c.diferenca < 0 ? "Falta" : "Sobra"} ${formatBRL(Math.abs(c.diferenca))}`}
                          {alerta && <span className="block font-normal text-warning">Conferir no ERP</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button type="button" aria-expanded={aberto === c.id} onClick={() => setAberto(aberto === c.id ? null : c.id)} className="min-h-9 font-semibold text-info hover:underline">{aberto === c.id ? "Esconder" : "Detalhes"}</button>
                        </td>
                      </tr>
                      {aberto === c.id && (
                        <tr><td colSpan={multi ? 8 : 7} className="space-y-4 bg-muted/40 px-4 py-4">
                          <dl className="flex flex-wrap gap-x-8 gap-y-3">
                            {([["Troco inicial", c.inicial], ["Dinheiro recebido", c.recebido], ["Suprimentos", c.suprimentos], ["Sangrias", c.sangrias]] as [string, number | null][]).filter(([, v]) => v != null).map(([r, v]) => (
                              <div key={r}><dt className="text-muted-foreground">{r}</dt><dd className="font-semibold tabular-nums">{formatBRL(v!)}</dd></div>
                            ))}
                          </dl>
                          {c.formas.length > 0 && <p>Recebido por forma: {c.formas.map((f) => `${f.forma} ${formatBRL(f.valor)}`).join(", ")}.</p>}
                          {c.observacao && <p>Explicação do operador: {c.observacao}</p>}
                          {!c.confere && <p className="text-warning">O aparelho contou {formatBRL(c.recebido ?? 0)} em dinheiro, mas o ERP registrou {formatBRL(c.dinheiroErp)}. Pode haver venda para enviar, para conferir no Caixa ou cancelada depois.</p>}
                          {c.movimentos.length > 0 && (
                            <ul className="space-y-1">
                              {c.movimentos.map((m) => (
                                <li key={m.id}>
                                  {hora(m.feitoEm)}, {m.tipo === "SANGRIA" ? "sangria" : "suprimento"} de <span className="font-semibold tabular-nums">{formatBRL(m.valor)}</span>: {m.motivo}{m.conta && ` (${m.tipo === "SANGRIA" ? "para" : "de"} ${m.conta})`}, por {m.operador}
                                  {m.pendencia && <span className="block text-warning">{m.pendencia}</span>}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
