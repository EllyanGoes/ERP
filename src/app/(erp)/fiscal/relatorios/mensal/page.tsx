"use client";

// Resumo fiscal mensal (gerencial, padrão do Fluxo de Caixa): por mês de
// emissão, entradas (NF-e recebidas, por fornecedor), saídas (NF-e emitidas
// autorizadas, por natureza da operação) e fretes (CT-e tomados); saldo
// saídas − entradas. Valor ⇄ quantidade, clique na célula abre as notas.
// Canceladas ficam fora dos totais (mostradas à parte).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePersistedState } from "@/lib/use-persisted-state";
import { cn, formatBRL } from "@/lib/utils";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import Link from "next/link";

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
type Linha = { chave: string; nome: string; valor: number[]; qtd: number[] };
type Rel = { ano: number; entradas: Linha[]; saidas: Linha[]; fretes: Linha[]; outrosCte: Linha[]; canceladas: { entradas: number[]; saidas: number[] }; anos: number[] };
type Bloco = "entradas" | "saidas" | "fretes" | "outrosCte";
type NotaDrill = { id: string; numero: string; data: string; valor: number; parte: string; detalhe: string | null; href: string };

const zeros = () => Array(12).fill(0) as number[];
const somaLinhas = (ls: Linha[], k: "valor" | "qtd") => ls.reduce((acc, l) => acc.map((v, i) => v + l[k][i]), zeros());
const tot = (a: number[]) => a.reduce((s, v) => s + v, 0);
const TOP = 12; // linhas por bloco antes de "demais"

export default function ResumoFiscalMensalPage() {
  const [ano, setAno] = usePersistedState("fiscal:resumo-mensal:ano", new Date().getFullYear());
  const [modo, setModo] = usePersistedState<"valor" | "qtd">("fiscal:resumo-mensal:modo", "valor");
  const [abertos, setAbertos] = usePersistedState<Record<string, boolean>>("fiscal:resumo-mensal:abertos", { entradas: false, saidas: true, fretes: false, outrosCte: false });
  const [rel, setRel] = useState<Rel | null>(null);
  const [erro, setErro] = useState("");
  const [drill, setDrill] = useState<{ bloco: Bloco; chave: string | null; nome: string; mes: number } | null>(null);
  const [notas, setNotas] = useState<NotaDrill[] | null>(null);

  const carregar = useCallback(async () => {
    setRel(null); setErro("");
    const r = await fetch(`/api/fiscal/relatorios/mensal?ano=${ano}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErro(j.error ?? "Falha ao carregar."); else setRel(j.data);
  }, [ano]);
  useEffect(() => { carregar(); }, [carregar]);

  useEffect(() => {
    if (!drill) return;
    setNotas(null);
    const qs = new URLSearchParams({ ano: String(ano), mes: String(drill.mes), bloco: drill.bloco, ...(drill.chave ? { chave: drill.chave } : {}) });
    fetch(`/api/fiscal/relatorios/mensal/notas?${qs}`).then((r) => r.json()).then((j) => setNotas(j.data ?? [])).catch(() => setNotas([]));
  }, [drill, ano]);

  const k = modo;
  const tEnt = useMemo(() => rel ? somaLinhas(rel.entradas, k) : zeros(), [rel, k]);
  const tSai = useMemo(() => rel ? somaLinhas(rel.saidas, k) : zeros(), [rel, k]);
  const tFre = useMemo(() => rel ? somaLinhas(rel.fretes, k) : zeros(), [rel, k]);
  const tOut = useMemo(() => rel ? somaLinhas(rel.outrosCte, k) : zeros(), [rel, k]);
  const saldo = tSai.map((v, i) => v - tEnt[i]);
  const saldoFrete = saldo.map((v, i) => v - tFre[i]);
  const fmt = (v: number) => v === 0 ? "–" : modo === "valor" ? formatBRL(v) : v.toLocaleString("pt-BR");
  const chart = MESES.map((m, i) => ({ mes: m, Entradas: rel ? somaLinhas(rel.entradas, "valor")[i] : 0, Saídas: rel ? somaLinhas(rel.saidas, "valor")[i] : 0, Fretes: rel ? somaLinhas(rel.fretes, "valor")[i] : 0, Saldo: rel ? somaLinhas(rel.saidas, "valor")[i] - somaLinhas(rel.entradas, "valor")[i] : 0 }));

  function baixarCsv() {
    if (!rel) return;
    const linhas: string[][] = [["Linha", ...MESES, "Total"]];
    const add = (rot: string, vs: number[]) => linhas.push([rot, ...vs.map((v) => v.toFixed(2).replace(".", ",")), tot(vs).toFixed(2).replace(".", ",")]);
    add("ENTRADAS", tEnt); rel.entradas.forEach((l) => add(`  ${l.nome}`, l[k]));
    add("SAÍDAS", tSai); rel.saidas.forEach((l) => add(`  ${l.nome}`, l[k]));
    add("FRETES (CT-e tomados)", tFre); add("SALDO (saídas − entradas)", saldo); add("SALDO APÓS FRETES", saldoFrete);
    const csv = linhas.map((l) => l.map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" })); a.download = `resumo-fiscal-${ano}-${modo}.csv`; a.click();
  }

  const BlocoLinhas = ({ bloco, titulo, linhas, totais, cor }: { bloco: Bloco; titulo: string; linhas: Linha[]; totais: number[]; cor: string }) => {
    const aberto = abertos[bloco];
    const visiveis = linhas.slice(0, TOP), resto = linhas.slice(TOP);
    const restoTot = resto.length ? somaLinhas(resto, k) : null;
    return (
      <>
        <tr className="bg-muted/60 border-b border-border">
          <td className="px-4 py-2 sticky left-0 bg-muted/60 z-10">
            <button onClick={() => setAbertos({ ...abertos, [bloco]: !aberto })} className="flex items-center gap-1.5 font-semibold text-foreground">
              <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", !aberto && "-rotate-90")} />{titulo}
              <span className="text-[11px] font-normal text-muted-foreground">({linhas.length})</span>
            </button>
          </td>
          {totais.map((v, i) => <td key={i} className={cn("px-3 py-2 text-right tabular-nums font-semibold whitespace-nowrap cursor-pointer hover:underline", v ? cor : "text-muted-foreground")} onClick={() => v && setDrill({ bloco, chave: null, nome: titulo, mes: i + 1 })}>{fmt(v)}</td>)}
          <td className={cn("px-4 py-2 text-right tabular-nums font-bold whitespace-nowrap cursor-pointer hover:underline", cor)} onClick={() => tot(totais) && setDrill({ bloco, chave: null, nome: titulo, mes: 0 })}>{fmt(tot(totais))}</td>
        </tr>
        {aberto && visiveis.map((l) => (
          <tr key={l.chave} className="border-b border-border/50 hover:bg-info/5 group">
            <td className="pl-9 pr-4 py-1.5 sticky left-0 bg-card group-hover:bg-info/5 z-10 max-w-[280px] truncate" title={l.nome}>{l.nome}</td>
            {l[k].map((v, i) => <td key={i} className={cn("px-3 py-1.5 text-right tabular-nums whitespace-nowrap", v ? "text-foreground cursor-pointer hover:underline" : "text-muted-foreground/50")} onClick={() => v && setDrill({ bloco, chave: l.chave, nome: l.nome, mes: i + 1 })}>{fmt(v)}</td>)}
            <td className="px-4 py-1.5 text-right tabular-nums font-medium whitespace-nowrap cursor-pointer hover:underline" onClick={() => setDrill({ bloco, chave: l.chave, nome: l.nome, mes: 0 })}>{fmt(tot(l[k]))}</td>
          </tr>
        ))}
        {aberto && restoTot && (
          <tr className="border-b border-border/50 text-muted-foreground">
            <td className="pl-9 pr-4 py-1.5 sticky left-0 bg-card z-10 italic">Demais ({resto.length})</td>
            {restoTot.map((v, i) => <td key={i} className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{fmt(v)}</td>)}
            <td className="px-4 py-1.5 text-right tabular-nums whitespace-nowrap">{fmt(tot(restoTot))}</td>
          </tr>
        )}
      </>
    );
  };
  const Resultado = ({ rotulo, vs, forte }: { rotulo: string; vs: number[]; forte?: boolean }) => (
    <tr className={cn("border-b border-border", forte ? "bg-muted" : "bg-slate-50 dark:bg-slate-500/15")}>
      <td className={cn("px-4 py-2 sticky left-0 z-10 font-semibold", forte ? "bg-muted font-bold" : "bg-slate-50 dark:bg-slate-500/15")}>= {rotulo}</td>
      {vs.map((v, i) => <td key={i} className={cn("px-3 py-2 text-right tabular-nums font-medium whitespace-nowrap", v > 0 ? "text-success" : v < 0 ? "text-danger" : "text-muted-foreground")}>{fmt(v)}</td>)}
      <td className={cn("px-4 py-2 text-right tabular-nums font-bold whitespace-nowrap", tot(vs) > 0 ? "text-success" : tot(vs) < 0 ? "text-danger" : "text-muted-foreground")}>{fmt(tot(vs))}</td>
    </tr>
  );

  return (
    <div>
      <PageHeader title="Resumo fiscal mensal"
        actions={<div className="flex items-center gap-2">
          <div className="inline-flex gap-1 rounded-lg border border-border bg-card p-1">
            {([["valor", "Valor"], ["qtd", "Quantidade"]] as const).map(([v, r]) => (
              <button key={v} onClick={() => setModo(v)} className={cn("px-3 py-1 rounded-md text-xs font-medium", modo === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{r}</button>
            ))}
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1">
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setAno(ano - 1)}><ChevronLeft className="w-4 h-4" /></Button>
            <span className="px-2 text-sm font-semibold tabular-nums">{ano}</span>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setAno(ano + 1)}><ChevronRight className="w-4 h-4" /></Button>
          </div>
          <Button variant="outline" size="sm" onClick={baixarCsv} disabled={!rel} className="gap-1.5"><Download className="w-4 h-4" /> CSV</Button>
        </div>} />
      <div className="px-8 pb-8 space-y-4">
        {erro && <p className="text-sm text-danger">{erro}</p>}
        {!rel && !erro && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}
        {rel && (
          <>
            {rel.anos.length > 0 && !rel.anos.includes(ano) && <p className="text-sm text-muted-foreground">Sem notas em {ano}. Anos com notas: {rel.anos.map((a) => <button key={a} onClick={() => setAno(a)} className="text-info hover:underline mx-1">{a}</button>)}</p>}
            <div className="border border-border rounded-xl bg-card shadow-sm overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[1000px]">
                <thead>
                  <tr className="border-b border-border bg-muted text-muted-foreground">
                    <th className="text-left font-semibold px-4 py-3 sticky left-0 bg-muted z-10 min-w-[240px]">{modo === "valor" ? "Valor das notas (R$)" : "Quantidade de notas"}</th>
                    {MESES.map((m) => <th key={m} className="text-right font-semibold px-3 py-3">{m}</th>)}
                    <th className="text-right font-semibold px-4 py-3">Total</th>
                  </tr>
                </thead>
                <tbody>
                  <BlocoLinhas bloco="saidas" titulo="Saídas — NF-e emitidas" linhas={rel.saidas} totais={tSai} cor="text-success" />
                  <BlocoLinhas bloco="entradas" titulo="Entradas — NF-e recebidas" linhas={rel.entradas} totais={tEnt} cor="text-danger" />
                  <Resultado rotulo="Saldo (saídas − entradas)" vs={saldo} />
                  <BlocoLinhas bloco="fretes" titulo="Fretes — CT-e tomados" linhas={rel.fretes} totais={tFre} cor="text-warning" />
                  <Resultado rotulo="Saldo após fretes" vs={saldoFrete} forte />
                  {tot(tOut) > 0 && <BlocoLinhas bloco="outrosCte" titulo="Outros CT-e (não tomados — informativo)" linhas={rel.outrosCte} totais={tOut} cor="text-muted-foreground" />}
                  <tr className="text-muted-foreground border-b border-border">
                    <td className="px-4 py-1.5 sticky left-0 bg-card z-10 text-[11px]">Canceladas (fora dos totais) — entradas / saídas</td>
                    {rel.canceladas.entradas.map((v, i) => <td key={i} className="px-3 py-1.5 text-right tabular-nums text-[11px]">{v || rel.canceladas.saidas[i] ? `${v} / ${rel.canceladas.saidas[i]}` : "–"}</td>)}
                    <td className="px-4 py-1.5 text-right tabular-nums text-[11px]">{tot(rel.canceladas.entradas)} / {tot(rel.canceladas.saidas)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="border border-border rounded-xl bg-card shadow-sm p-5">
              <h3 className="text-sm font-semibold mb-4">Entradas × saídas — {ano}</h3>
              <ResponsiveContainer width="100%" height={300}>
                <ComposedChart data={chart} margin={{ top: 5, right: 16, left: 8, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={((v: number) => formatBRL(Number(v))) as never} />
                  <Legend />
                  <Bar dataKey="Saídas" fill="#22c55e" radius={[3, 3, 0, 0]} barSize={14} />
                  <Bar dataKey="Entradas" fill="#ef4444" radius={[3, 3, 0, 0]} barSize={14} />
                  <Bar dataKey="Fretes" fill="#f59e0b" radius={[3, 3, 0, 0]} barSize={10} />
                  <Line dataKey="Saldo" stroke="#0f172a" strokeWidth={2} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-muted-foreground">Por mês de emissão. Entradas = NF-e recebidas autorizadas (exceto as em que a empresa é só transportadora); saídas = NF-e emitidas autorizadas; fretes = CT-e em que a empresa é tomadora. É uma visão do arquivo fiscal (documentos), não do caixa — compare com o Fluxo de Caixa para ver o que foi pago/recebido.</p>
          </>
        )}
      </div>
      <Sheet open={!!drill} onOpenChange={(o) => !o && setDrill(null)}>
        <SheetContent side="right" className="w-full max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{drill?.nome}</SheetTitle>
            <SheetDescription>{drill?.mes ? `${MESES[drill.mes - 1]}/${ano}` : `Ano de ${ano}`} · {notas ? `${notas.length} documento(s) · ${formatBRL(notas.reduce((s, n) => s + n.valor, 0))}` : "carregando…"}</SheetDescription>
          </SheetHeader>
          <div className="p-4 divide-y divide-border">
            {!notas && <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
            {notas?.map((n) => (
              <div key={n.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0"><p className="truncate">{n.parte}</p><p className="text-xs text-muted-foreground">Nº {n.numero} · {new Date(n.data).toLocaleDateString("pt-BR")}{n.detalhe ? ` · ${n.detalhe}` : ""}</p></div>
                <div className="text-right shrink-0"><p className="tabular-nums font-medium">{formatBRL(n.valor)}</p><Link href={n.href} className="text-xs text-info hover:underline">abrir tela</Link></div>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
